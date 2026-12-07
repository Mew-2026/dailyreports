// Battery EPR tracker (https://eprbattery.cpcb.gov.in/user/nationaldashboard).
// Tracks the three national-dashboard tables and the public "Registration Issued" lists
// (Producer / Recycler / Refurbisher). Only public business fields are kept - no contact names, emails or phones.
// Used by scripts/update.mjs (office PC, hourly) and api/run.mjs (the website button). Node 20+, no dependencies.

const BASE = 'https://eprbattery.cpcb.gov.in';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

// registration lists: page path + the DataTables columns that page asks for
const LISTS = [
  { category: 'Producer',    path: 'producerview',    cols: ['DT_RowIndex', 'producer_name', 'reg_producer_address', 'users.state_name', 'latest_active_certificate.certificate_date', 'labelling_requirement'] },
  { category: 'Recycler',    path: 'recyclerview',    cols: ['DT_RowIndex', 'recycler_name', 'recycler_address', 'statelists.name', 'certificate_date'] },
  { category: 'Refurbisher', path: 'refurbisherView', cols: ['DT_RowIndex', 'users.legal_name', 'users.reg_address', 'users.state_name', 'certificate_issue_date'] },
];
// dashboard tables, in page order
const TABLES = [
  { name: 'EPR Targets',        cols: ['EPR Target (t)', 'Credits Procured (t)'], skip: 1 },               // SNo, metal, target, procured
  { name: 'Application Status', cols: ['Total Received', 'In-Process', 'Rejected', 'Incomplete', 'Registration Issued'], skip: 0 },
  { name: 'Recycler Credits',   cols: ['Credits Generated (t)', 'Credits Transferred (t)', 'Credits Available (t)'], skip: 1 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
  .replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const num = (s) => { const t = String(s ?? '').replace(/[^0-9.\-]/g, ''); return t === '' || isNaN(+t) ? null : +t; };
const istDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const pick = (o, dotted) => dotted.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
const title = (s) => String(s || '').replace(/\b\w/g, (c) => c.toUpperCase());
const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const fmtDate = (v) => {                                        // "Mar 18, 2024" / "2024-03-18…" -> "18-03-2024"
  const s = clean(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[2].padStart(2, '0')}-${MONTHS[m[1].toLowerCase()]}-${m[3]}`;
  return s;
};

async function retry(fn, label, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries) throw new Error(`${label}: ${e.message}`);
      await sleep(4000 * i);
    }
  }
}

async function getPage(pathPart) {
  const res = await fetch(`${BASE}/${pathPart}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${pathPart} HTTP ${res.status}`);
  return { html: await res.text(), cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
}

async function getList(l) {
  const { cookie } = await getPage(`user/${l.path}`);
  const q = new URLSearchParams({ draw: '1', start: '0', length: '-1', 'search[value]': '', 'search[regex]': 'false', 'order[0][column]': '1', 'order[0][dir]': 'desc' });
  l.cols.forEach((c, i) => {
    q.set(`columns[${i}][data]`, c); q.set(`columns[${i}][name]`, ''); q.set(`columns[${i}][searchable]`, 'true');
    q.set(`columns[${i}][orderable]`, i ? 'true' : 'false'); q.set(`columns[${i}][search][value]`, ''); q.set(`columns[${i}][search][regex]`, 'false');
  });
  q.set('_', String(Date.now()));
  const res = await fetch(`${BASE}/user/${l.path}?${q}`, {
    headers: { 'User-Agent': UA, Cookie: cookie, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01', Referer: `${BASE}/user/${l.path}` },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = JSON.parse(await res.text());
  if (!Array.isArray(j.data)) throw new Error('no data array');
  const [, nameCol, addrCol, stateCol, dateCol, labelCol] = l.cols;
  return j.data.map((r) => {
    const name = clean(pick(r, nameCol)), address = clean(pick(r, addrCol));
    return {
      key: `REG|${l.category}|${r.id ?? `${name.toUpperCase()}|${address.toUpperCase()}`}`,
      category: l.category, name, address,
      state: title(clean(pick(r, stateCol)).toLowerCase()),
      date: fmtDate(pick(r, dateCol)),
      labelling: labelCol ? clean(pick(r, labelCol)) : '',
    };
  });
}

function parseDashboard(htmlRaw) {
  const html = htmlRaw.replace(/<!--[\s\S]*?-->/g, '');
  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((m) => m[0]);
  const metrics = [];
  TABLES.forEach((t, ti) => {
    const tb = tables[ti]; if (!tb) return;
    // rows: <tr>…</tr>, but the status table puts its cells straight into <tbody> - so split on both
    for (const chunk of tb.split(/<tr\b|<tbody\b/)) {
      const td = [...chunk.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => clean(m[1]));
      if (td.length < t.skip + 1 + t.cols.length) continue;
      if (t.cols.every((_, ci) => num(td[t.skip + 1 + ci]) == null)) continue;      // header-like row
      const row = title(td[t.skip].toLowerCase());
      t.cols.forEach((col, ci) => {
        const display = td[t.skip + 1 + ci];
        metrics.push({ table: t.name, row, col, display, value: num(display) });
      });
    }
  });
  return metrics;
}

// ---------- fetch everything ----------
export async function fetchCurrent() {
  const at = new Date().toISOString();
  const dash = await retry(() => getPage('user/nationaldashboard'), 'battery dashboard');
  const metrics = parseDashboard(dash.html);
  const regs = [], empty = [], errors = [];
  for (const l of LISTS) {
    try {
      const rows = await retry(() => getList(l), `battery list ${l.category}`);
      if (!rows.length) empty.push(l.category);
      regs.push(...rows);
    } catch (e) { empty.push(l.category); errors.push(e.message); }
  }
  if (!metrics.length && !regs.length) throw new Error(`battery portal returned no data${errors.length ? ` (${errors.join('; ')})` : ''}`);
  return { at, cur: { updatedAt: at, metrics, regs }, empty, errors };
}

// ---------- compare ----------
function flatten(snap) {
  const items = [];
  for (const m of snap.metrics) items.push({ section: 'Dashboard', key: `METRIC|${m.table}|${m.row}|${m.col}`, name: `${m.row} – ${m.col}`, state: m.table, city: '', watched: m.display });
  for (const r of snap.regs) items.push({ section: r.category, key: r.key, name: r.name, state: r.state, city: '', watched: `Issued ${r.date}${r.labelling ? ` | Labelling: ${r.labelling}` : ''}` });
  const seen = new Map();
  for (const it of items) { const n = (seen.get(it.key) || 0) + 1; seen.set(it.key, n); if (n > 1) it.key += `#${n}`; }
  return items;
}

function compare(prevSnap, curSnap, at) {
  const prev = flatten(prevSnap), cur = flatten(curSnap);
  const pm = new Map(prev.map((i) => [i.key, i])), cm = new Map(cur.map((i) => [i.key, i]));
  const changes = [];
  for (const c of cur) {
    const p = pm.get(c.key);
    if (!p) changes.push({ at, section: c.section, type: c.section === 'Dashboard' ? 'NEW FIGURE' : 'NEW REGISTRATION', name: c.name, state: c.state, city: '', old: '', new: c.watched, key: c.key });
    else if (p.watched !== c.watched) changes.push({ at, section: c.section, type: c.section === 'Dashboard' ? 'VALUE CHANGED' : 'DETAILS CHANGED', name: c.name, state: c.state, city: '', old: p.watched, new: c.watched, key: c.key });
  }
  for (const p of prev) if (!cm.has(p.key)) changes.push({ at, section: p.section, type: 'REMOVED', name: p.name, state: p.state, city: '', old: p.watched, new: '', key: p.key });
  return changes;
}

// ---------- which files change (paths are relative to public/data/battery) ----------
export function buildUpdate({ at, cur, empty, errors = [] }, state, { source = 'hourly' } = {}) {
  const day = istDate(new Date(at));
  const prev = state.latest || null;
  const baseline = !prev;
  const warnings = [...errors];

  if (prev) {
    for (const cat of empty) {
      const old = prev.regs.filter((r) => r.category === cat);
      if (old.length) { cur.regs.push(...old); warnings.push(`no ${cat} list returned (kept previous)`); }
    }
    if (!cur.metrics.length && prev.metrics.length) { cur.metrics = prev.metrics; warnings.push('no dashboard tables returned (kept previous)'); }
  }

  const changes = baseline ? [] : compare(prev, cur, at);
  if (!baseline && changes.length === 0 && !warnings.length && state.dayData) return { day, changes, warnings, baseline, files: null };

  const dayData = state.dayData || { date: day, runs: [], changes: [] };
  dayData.runs.push({ at, count: changes.length, baseline, warnings, source });
  dayData.changes.push(...changes);

  const hist = state.hist || {};
  hist[day] = Object.fromEntries(cur.metrics.map((m) => [`${m.table}|${m.row}|${m.col}`, m.value]));

  const idx = state.idx || { days: [] };
  idx.days = [...idx.days.filter((d) => d.date !== day), { date: day, count: dayData.changes.length }].sort((a, b) => b.date.localeCompare(a.date));
  idx.updatedAt = at;
  idx.lastRun = { at, date: day, count: changes.length, baseline, warnings, source };

  return {
    day, changes, warnings, baseline,
    files: { [`changes/${day}.json`]: dayData, 'cards-history.json': hist, 'index.json': idx, 'latest.json': cur },
  };
}
