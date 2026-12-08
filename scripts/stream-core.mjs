import { createHash } from 'node:crypto';
import '../public/gst-match.js';
// Shared core for every CPCB EPR waste-stream tracker except Used Oil (which has its own older format).
// A stream module only fetches; it returns a snapshot in this shape:
//   { at, cur: { updatedAt, metrics: [...], regs: [...] }, empty: [category...], errors: [message...] }
//   metric = { table, row, col, display, value }            -> one dashboard figure
//   reg    = { key, category, name, address, state, district?, date?, dateLabel? ('Issued' default), status?, info? }
//            key must be stable (portal id where possible); no personal contact data.
// This file compares two snapshots and works out which data files change.

export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clean = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
  .replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
export const num = (s) => { const t = String(s ?? '').replace(/[^0-9.\-]/g, ''); return t === '' || isNaN(+t) ? null : +t; };
export const istDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
export const pick = (o, dotted) => dotted.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
export const title = (s) => String(s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
// "Mar 18, 2024" / "2024-03-18…" / "18/03/2024" / "18-03-2024" -> "18-03-2024"
export const fmtDate = (v) => {
  const s = clean(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) return `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}-${m[3]}`;
  m = s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[2].padStart(2, '0')}-${MONTHS[m[1].toLowerCase()]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ ,-]+(\d{4})/);             // "31-Jul-2023", "28 Apr, 2026"
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[1].padStart(2, '0')}-${MONTHS[m[2].toLowerCase()]}-${m[3]}`;
  return s;
};

export async function retry(fn, label, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries) throw new Error(`${label}: ${e.message}`);
      await sleep(4000 * i);
    }
  }
}

// GET a page; returns html + the cookies it set (Laravel session etc.)
export async function getPage(url, { timeout = 90_000, headers = {} } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  return { html: await res.text(), cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
}

// all <table>s of a page as arrays of row cells (rows may sit directly in <tbody> without <tr>)
export function htmlTables(htmlRaw) {
  const html = htmlRaw.replace(/<!--[\s\S]*?-->/g, '');
  return [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((m) => {
    const rows = [];
    for (const chunk of m[0].split(/<tr\b|<tbody\b/)) {
      const cells = [...chunk.matchAll(/<t([dh])[^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => ({ th: c[1] === 'h', text: clean(c[2]) }));
      if (cells.length) rows.push(cells);
    }
    return rows;
  });
}

// ---------- compare ----------
const regWatched = (r) => [r.status && `Status: ${r.status}`, r.date && `${r.dateLabel || 'Issued'} ${r.date}`, r.info].filter(Boolean).join(' | ');

function flatten(snap) {
  const items = [];
  for (const m of snap.metrics) items.push({ section: 'Dashboard', key: `METRIC|${m.table}|${m.row}|${m.col}`, name: `${m.row} – ${m.col}`, state: m.table, city: '', watched: m.display, status: '' });
  for (const r of snap.regs) items.push({ section: r.category, key: r.key, name: r.name, state: r.state || '', city: r.district || '', watched: regWatched(r), status: r.status || '' });
  const seen = new Map();
  // duplicates are numbered in a fixed order (by their details), so the portal listing them in a different order is not a change
  for (const it of items) (seen.get(it.key) || seen.set(it.key, []).get(it.key)).push(it);
  for (const g of seen.values()) if (g.length > 1) g.sort((a, b) => (a.watched < b.watched ? -1 : a.watched > b.watched ? 1 : 0)).forEach((it, i) => { if (i) it.key += `#${i + 1}`; });
  return items;
}

export function compare(prevSnap, curSnap, at) {
  const prev = flatten(prevSnap), cur = flatten(curSnap);
  const pm = new Map(prev.map((i) => [i.key, i])), cm = new Map(cur.map((i) => [i.key, i]));
  const changes = [];
  const base = (c) => ({ at, section: c.section, name: c.name, state: c.state, city: c.city, key: c.key });
  for (const c of cur) {
    const p = pm.get(c.key);
    if (!p) {
      const type = c.section === 'Dashboard' ? 'NEW FIGURE' : c.status ? 'NEW ENTRY' : 'NEW REGISTRATION';
      changes.push({ ...base(c), type, old: '', new: c.watched, status: c.status });
    } else if (p.watched !== c.watched) {
      const type = c.section === 'Dashboard' ? 'VALUE CHANGED' : p.status !== c.status ? 'STATUS CHANGED' : 'DETAILS CHANGED';
      changes.push({ ...base(c), type, old: p.watched, new: c.watched, ...(type === 'STATUS CHANGED' ? { oldStatus: p.status, status: c.status } : {}) });
    }
  }
  for (const p of prev) if (!cm.has(p.key)) changes.push({ ...base(p), type: 'REMOVED', old: p.watched, new: '' });
  return changes;
}

// ---------- which files change (paths relative to the stream's data folder) ----------
export function buildUpdate({ at, cur, empty = [], errors = [] }, state, { source = 'hourly' } = {}) {
  const day = istDate(new Date(at));
  const prev = state.latest || null;
  const baseline = !prev;
  const warnings = [...errors];

  // guard: a list/table that came back empty but had data before = fetch problem -> keep the previous rows
  if (prev) {
    for (const cat of empty) {
      const old = prev.regs.filter((r) => r.category === cat);
      if (old.length) { cur.regs.push(...old); warnings.push(`no ${cat} list returned (kept previous)`); }
    }
    const tablesNow = new Set(cur.metrics.map((m) => m.table));
    const lostTables = [...new Set(prev.metrics.map((m) => m.table))].filter((t) => !tablesNow.has(t));
    for (const t of lostTables) { cur.metrics.push(...prev.metrics.filter((m) => m.table === t)); warnings.push(`no "${t}" figures returned (kept previous)`); }
  }

  const changes = baseline ? [] : compare(prev, cur, at);
  // a GST number appearing for the first time is worth saving even when nothing else changed
  const gstKeys = (snap) => new Set(snap.regs.filter((r) => r.gst).map((r) => `${r.key}|${r.gst}`));
  const prevGst = prev ? gstKeys(prev) : new Set();
  const gstNew = [...gstKeys(cur)].some((k) => !prevGst.has(k));
  const idsNew = assignIds(cur.regs, prev?.regs || []);
  if (!baseline && changes.length === 0 && !warnings.length && !gstNew && !idsNew && state.dayData) return { day, changes, warnings, baseline, files: null };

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

// ---------- file format ----------
// Top-level arrays of objects are written one object per line: much smaller than fully indented JSON, still
// line-based so git stores each hourly change as a small diff.
export function toJson(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return JSON.stringify(v, null, 1) + '\n';
  const parts = Object.entries(v).map(([k, x]) => {
    const rows = Array.isArray(x) && x.length && x.every((e) => e && typeof e === 'object' && !Array.isArray(e));
    return rows ? ` ${JSON.stringify(k)}: [\n${x.map((e) => '  ' + JSON.stringify(e)).join(',\n')}\n ]` : ` ${JSON.stringify(k)}: ${JSON.stringify(x)}`;
  });
  return `{\n${parts.join(',\n')}\n}\n`;
}

// GSTIN: 15 chars, upper case; anything that doesn't look like one is dropped
export const cleanGst = (v) => { const g = String(v ?? '').replace(/\s+/g, '').toUpperCase(); return /^\d{2}[A-Z0-9]{10}[A-Z0-9]Z[A-Z0-9]$/.test(g) ? g : ''; };

// ---------- company IDs ----------
// Every company row gets a short ID (e.g. C4X9K2M7Q) that never changes once given: computed from the company's portal
// GST number, else its name + state, so the same company has the same ID on every page and on every computer that
// runs the checks; kept from the previous snapshot by row key, so a GST number found later does not change it.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function companyId(name, state, gst) {
  const G = globalThis.GSTMatch;
  const basis = gst ? `GST|${gst}` : `NAME|${G ? G.exactKey(name) : String(name).toUpperCase()}|${G ? G.stateCode(state).join('/') : state}`;
  const h = createHash('sha1').update(basis).digest();
  let n = 0n; for (let i = 0; i < 6; i++) n = (n << 8n) | BigInt(h[i]);
  let out = ''; for (let i = 0; i < 8; i++) { out = B32[Number(n & 31n)] + out; n >>= 5n; }
  return 'C' + out;
}
// rows: current rows; prevRows: previous snapshot's rows; nameOf: row -> company name. Returns true when an ID was new.
export function assignIds(rows, prevRows = [], nameOf = (r) => r.name) {
  const prev = new Map(prevRows.filter((r) => r.cid).map((r) => [r.key, r.cid]));
  let fresh = false;
  for (const r of rows) {
    r.cid = prev.get(r.key) || companyId(nameOf(r), r.state, r.gstSrc && r.gstSrc !== 'portal' ? '' : r.gst);
    if (!prev.has(r.key)) fresh = true;
  }
  return fresh;
}
