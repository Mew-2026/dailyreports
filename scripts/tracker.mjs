// Shared tracker logic for the CPCB Used Oil EPR national dashboard.
// Used by scripts/update.mjs (office PC, hourly) and api/run.mjs (the website's "Check portal now" button).
// No dependencies; Node 20+.
import '../public/gst-match.js';             // sets globalThis.GSTMatch (name keys)
import { settleReturns, cleanGst, assignIds } from './stream-core.mjs';
const BASE = 'https://eprusedoil.cpcb.gov.in';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

// application lists: the "received" feed holds every application with its current status code
const LISTS = [
  { reqtype: 'pro_received',  category: 'Producer' },
  { reqtype: 're_received',   category: 'Recycler' },
  { reqtype: 'ca_received',   category: 'Collection Agent' },
  { reqtype: 'im_received',   category: 'Used Oil Importer' },
  { reqtype: 'ca_received1',  category: 'Collection Agent1' },
];
const TABS = { menu1: 'Producers', menu2: 'Recyclers', menu3: 'Collection Agents', menu4: 'Used Oil Importer', menu5: 'Collection Agent1' };
const STATUS = { 2: 'Under Process', 3: 'Granted', 4: 'Rejected', 5: 'Under Process', 7: 'Incomplete' };
// ---------- helpers ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
  .replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const num = (s) => { const t = String(s ?? '').replace(/[^0-9.\-]/g, ''); return t === '' || isNaN(+t) ? null : +t; };
const istDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

async function retry(fn, label, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries) throw new Error(`${label}: ${e.message}`);
      console.warn(`${label} failed (${e.message}), retrying...`);
      await sleep(5000 * i);
    }
  }
}

// ---------- portal ----------
async function openSession() {
  const res = await fetch(`${BASE}/national-dashboard`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`dashboard page HTTP ${res.status}`);
  const html = await res.text();
  const token = (html.match(/_token:\s*"([^"]+)"/) || [])[1];
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!token || !cookie) throw new Error('could not read a session from the dashboard page (layout changed?)');
  return { html, token, cookie };
}

async function getList(sess, reqtype) {
  const res = await fetch(`${BASE}/GetDashboardData`, {
    method: 'POST',
    headers: {
      'User-Agent': UA, Cookie: sess.cookie, 'X-Requested-With': 'XMLHttpRequest',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    },
    body: new URLSearchParams({ _token: sess.token, reqtype }),
    signal: AbortSignal.timeout(90_000),
  });
  if (res.status === 419) throw new Error('session rejected (419)');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  return Array.isArray(j?.data) ? j.data : [];
}

function parsePage(htmlRaw) {
  const html = htmlRaw.replace(/<!--[\s\S]*?-->/g, '');          // drop commented-out cards
  const grab = (name) => JSON.parse((html.match(new RegExp(`const ${name} = (\\{[\\s\\S]*?\\});`)) || [])[1] || '{}');
  const states = grab('STATES'), districts = grab('DISTRICTS');

  // number cards per tab
  const cards = [];
  const tabRe = /id="(menu\d)"\s+class="tab-pane[^"]*"[^>]*>/g;
  const starts = [...html.matchAll(tabRe)].map((m) => ({ id: m[1], at: m.index + m[0].length }));
  starts.forEach((t, i) => {
    const seg = html.slice(t.at, i + 1 < starts.length ? starts[i + 1].at : undefined);
    for (const m of seg.matchAll(/class="minidash[^"]*"[^>]*>[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>[\s\S]*?<h6[^>]*>([\s\S]*?)<\/h6>/g)) {
      const display = clean(m[1]), card = clean(m[2]);
      if (card) cards.push({ tab: TABS[t.id] || t.id, card, display, value: num(display) });
    }
  });

  // recycler certificate table
  const certs = [];
  const tStart = html.indexOf('id="recyclerDetailsTable"');
  if (tStart >= 0) {
    const table = html.slice(tStart, html.indexOf('</table>', tStart));
    for (const tr of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const td = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => clean(m[1]));
      if (td.length < 9 || !td[1]) continue;
      // td[2] is the portal's "User Name" (a person): not kept
      certs.push({
        key: certKey(td[1], td[3]),
        company: td[1], address: td[3], state: td[4], district: td[5],
        generated: num(td[6]), transferred: num(td[7]), available: num(td[8]),
      });
    }
  }
  return { states, districts, cards, certs };
}

function toApps(rows, category, states, districts) {
  return rows.map((r) => {
    const unit = clean(r.unit), address = clean(r.unit_address), date = clean(r.date_of_submission);
    return {
      key: `APP|${category}|${unit.toUpperCase()}|${address.toUpperCase()}|${date}`,
      category, sno: r.is_test ? null : r.serial_no ?? null, unit, address,
      state: states[String(r.ref_state_id)] || '', district: districts[String(r.ref_district_id)] || '',
      date, status: STATUS[r.ref_status_id] || (r.ref_status_id == null ? '' : `Code ${r.ref_status_id}`),
      statusCode: r.ref_status_id ?? null,
    };
  });
}

// GST numbers of producers: the dashboard's "EPR Target" year popups (POST /eprdashboardtab) list each
// registered producer with its GSTIN. Year ids come from the page's buttons; the next id is tried too.
async function producerGst(sess) {
  const ids = [...sess.html.matchAll(/showpopup3"\s+data-id="(\d+)"/g)].map((m) => +m[1]);
  if (!ids.length) return new Map();
  ids.push(Math.max(...ids) + 1);
  const byName = new Map();
  const lists = await Promise.all([...new Set(ids)].sort((a, b) => a - b).map(async (year) => {
    try {
      const res = await fetch(`${BASE}/eprdashboardtab`, {
        method: 'POST',
        headers: { 'User-Agent': UA, Cookie: sess.cookie, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: new URLSearchParams({ _token: sess.token, year: String(year) }), signal: AbortSignal.timeout(90_000),
      });
      return res.ok ? (await res.json())?.total_application || [] : [];
    } catch { return []; }
  }));
  for (const rows of lists) for (const r of rows) {                // later years win
    const g = cleanGst(r.gst_number);
    if (g) byName.set(globalThis.GSTMatch.exactKey(clean(r.company_name)), g);
  }
  return byName;
}

// ---------- compare ----------
const certKey = (company, address) => `CERT|${String(company).toUpperCase()}|${String(address).toUpperCase()}`;

// flatten everything into {section, key, name, state, city, watched}
function flatten(snap) {
  const items = [];
  for (const c of snap.cards) items.push({ section: 'Summary', key: `SUMMARY|${c.tab}|${c.card}`, name: c.card, state: c.tab, city: '', watched: c.display });
  for (const a of snap.apps) items.push({ section: a.category, key: a.key, name: a.unit, state: a.state, city: a.district, watched: a.status });
  for (const c of snap.certs) items.push({
    section: 'Recycler Certificates', key: c.key, name: c.company, state: c.state, city: c.district,
    watched: `Generated: ${c.generated ?? ''} | Transferred: ${c.transferred ?? ''} | Available: ${c.available ?? ''}`,
  });
  const seen = new Map();                                       // same unit+address+date twice -> key#2
  // duplicates are numbered in a fixed order (by their details), so the portal listing them in a different order is not a change
  for (const it of items) (seen.get(it.key) || seen.set(it.key, []).get(it.key)).push(it);
  for (const g of seen.values()) if (g.length > 1) g.sort((a, b) => (a.watched < b.watched ? -1 : a.watched > b.watched ? 1 : 0)).forEach((it, i) => { if (i) it.key += `#${i + 1}`; });
  return items;
}

function compare(prevSnap, curSnap, at) {
  const prev = flatten(prevSnap), cur = flatten(curSnap);
  const pm = new Map(prev.map((i) => [i.key, i])), cm = new Map(cur.map((i) => [i.key, i]));
  const changes = [];
  const typeOf = (s) => (s === 'Summary' ? 'COUNT CHANGED' : s === 'Recycler Certificates' ? 'VALUES CHANGED' : 'STATUS CHANGED');
  for (const c of cur) {
    const p = pm.get(c.key);
    if (!p) changes.push({ at, section: c.section, type: c.section === 'Summary' ? 'NEW CARD' : 'NEW ENTRY', name: c.name, state: c.state, city: c.city, old: '', new: c.watched, key: c.key });
    else if (p.watched !== c.watched) changes.push({ at, section: c.section, type: typeOf(c.section), name: c.name, state: c.state, city: c.city, old: p.watched, new: c.watched, key: c.key });
  }
  for (const p of prev) if (!cm.has(p.key)) changes.push({ at, section: p.section, type: 'REMOVED', name: p.name, state: p.state, city: p.city, old: p.watched, new: '', key: p.key });
  return changes;
}

export const istDay = istDate;
export const toJson = (v) => JSON.stringify(v, null, 1) + '\n';

// ---------- fetch everything from the portal ----------
export async function fetchCurrent() {
  const at = new Date().toISOString();
  const sess = await retry(openSession, 'open portal session');
  const page = parsePage(sess.html);
  const apps = [];
  const empty = [];
  const gstP = producerGst(sess).catch(() => new Map());           // runs alongside the lists (~10 s)
  for (const l of LISTS) {
    const rows = await retry(() => getList(sess, l.reqtype), `list ${l.reqtype}`);
    if (!rows.length) empty.push(l.category);
    apps.push(...toApps(rows, l.category, page.states, page.districts));
  }
  const gst = await gstP;
  for (const a of apps) if (a.category === 'Producer') { const g = gst.get(globalThis.GSTMatch.exactKey(a.unit)); if (g) a.gst = g; }
  const cur = { updatedAt: at, cards: page.cards, apps, certs: page.certs };
  if (!cur.cards.length && !apps.length) throw new Error('portal returned no data at all');
  return { at, cur, empty };
}

// ---------- compare with the stored data and work out which files change ----------
// state = { latest, dayData (null if no file yet for today), hist, idx }
// returns { changes, warnings, baseline, files } ; files = null when there is nothing to publish
export function buildUpdate({ at, cur, empty }, state, { source = 'hourly' } = {}) {
  const day = istDate(new Date(at));
  const prev = state.latest || null;
  const baseline = !prev;
  const warnings = [];

  // guard: a section that came back empty but had data before = fetch problem -> keep its previous rows
  // older files keyed recycler certificates by the person's user name: re-key them by address and drop the name
  if (prev?.certs) prev.certs = prev.certs.map(({ user, ...c }) => (user !== undefined ? { ...c, key: certKey(c.company, c.address) } : c));
  if (prev) {
    for (const cat of empty) {
      const old = prev.apps.filter((a) => a.category === cat);
      if (old.length) { cur.apps.push(...old); warnings.push(`no data returned for ${cat} (kept previous)`); }
    }
    // GST call failed or skipped this time -> keep the GST numbers already known
    const prevGst = new Map(prev.apps.filter((a) => a.gst).map((a) => [a.key, a.gst]));
    for (const a of cur.apps) if (!a.gst && prevGst.has(a.key)) a.gst = prevGst.get(a.key);
    if (!cur.cards.length && prev.cards.length) { cur.cards = prev.cards; warnings.push('no dashboard cards returned (kept previous)'); }
    if (!cur.certs.length && prev.certs.length) { cur.certs = prev.certs; warnings.push('no certificate table returned (kept previous)'); }
  }

  const { changes, archive, archiveChanged } = settleReturns(baseline ? [] : compare(prev, cur, at), state.archive, prev?.updatedAt || at, prev?.apps);

  // only publish when something changed, or on the first check of a new day
  // a GST number appearing for the first time is worth saving even when nothing else changed
  const gstKeys = (snap) => new Set(snap.apps.filter((a) => a.gst).map((a) => `${a.key}|${a.gst}`));
  const prevGst = prev ? gstKeys(prev) : new Set();
  const gstNew = [...gstKeys(cur)].some((k) => !prevGst.has(k));
  const idsNew = assignIds(cur.apps, prev?.apps || [], (a) => a.unit);
  if (!baseline && changes.length === 0 && !warnings.length && !gstNew && !idsNew && state.dayData) {
    return { day, changes, warnings, baseline, files: null };
  }

  const dayData = state.dayData || { date: day, runs: [], changes: [] };
  dayData.runs.push({ at, count: changes.length, baseline, warnings, source });
  dayData.changes.push(...changes);

  const hist = state.hist || {};
  hist[day] = Object.fromEntries(cur.cards.map((c) => [`${c.tab}|${c.card}`, c.value]));

  const idx = state.idx || { days: [] };
  const others = idx.days.filter((d) => d.date !== day);
  idx.days = [...others, { date: day, count: dayData.changes.length }].sort((a, b) => b.date.localeCompare(a.date));
  idx.updatedAt = at;
  idx.lastRun = { at, date: day, count: changes.length, baseline, warnings, source };

  return {
    day, changes, warnings, baseline,
    files: {
      [`changes/${day}.json`]: dayData,
      'cards-history.json': hist,
      'index.json': idx,
      'latest.json': cur,
      ...(archiveChanged ? { 'archive.json': archive } : {}),
    },
  };
}
