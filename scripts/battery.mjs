// Battery EPR tracker (https://eprbattery.cpcb.gov.in/user/nationaldashboard).
// Tracks the three national-dashboard tables and the public "Registration Issued" lists
// (Producer / Recycler / Refurbisher). Only public business fields (incl. GST number) are kept - no contact names, emails or phones.
// Used by scripts/update.mjs (office PC, hourly) and api/run.mjs (the website button). Node 20+, no dependencies.

import '../public/gst-match.js';
import { UA, clean, num, pick, title, fmtDate, retry, getPage as fetchPage, htmlTables, buildUpdate, cleanGst } from './stream-core.mjs';
export { buildUpdate };

const BASE = 'https://eprbattery.cpcb.gov.in';
const getPage = (p) => fetchPage(`${BASE}/${p}`);

// registration lists: page path + the DataTables columns that page asks for
const LISTS = [
  { category: 'Producer',    path: 'producerview',    cols: ['DT_RowIndex', 'producer_name', 'reg_producer_address', 'users.state_name', 'latest_active_certificate.certificate_date', 'labelling_requirement'], gst: ['users.gst_no', 'Gst_No'] },
  { category: 'Recycler',    path: 'recyclerview',    cols: ['DT_RowIndex', 'recycler_name', 'recycler_address', 'statelists.name', 'certificate_date'], gst: ['recycler_gst_no'] },
  { category: 'Refurbisher', path: 'refurbisherView', cols: ['DT_RowIndex', 'users.legal_name', 'users.reg_address', 'users.state_name', 'certificate_issue_date'], gst: ['users.gst_no'] },
];
// dashboard tables, in page order
const TABLES = [
  { name: 'EPR Targets',        cols: ['EPR Target (t)', 'Credits Procured (t)'], skip: 1 },               // SNo, metal, target, procured
  { name: 'Application Status', cols: ['Total Received', 'In-Process', 'Rejected', 'Incomplete', 'Registration Issued'], skip: 0 },
  { name: 'Recycler Credits',   cols: ['Credits Generated (t)', 'Credits Transferred (t)', 'Credits Available (t)'], skip: 1 },
];

async function rawList(l) {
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
  return j.data;
}
// the company's legal / trade name when it differs from the listed name (helps match it on other portals)
const akaOf = (name, r) => {
  const key = (x) => globalThis.GSTMatch.coreKey(x);
  const aka = [...new Set([pick(r, 'users.legal_name'), pick(r, 'users.trade_name')].map((x) => clean(x)).filter((x) => x && key(x) !== key(name)))];
  return aka.length ? { aka } : {};
};
const gstOf = (l, r) => l.gst.map((k) => cleanGst(pick(r, k))).find(Boolean) || '';

// producer GST numbers by portal user id (the credit-transfer report links its producers through this)
export async function producerGstByUser() {
  const rows = await retry(() => rawList(LISTS[0]), 'Battery producer list');
  return new Map(rows.map((r) => [r.users?.id ?? r.user_id, gstOf(LISTS[0], r)]).filter(([id, g]) => id != null && g));
}

async function getList(l) {
  const data = await rawList(l);
  const [, nameCol, addrCol, stateCol, dateCol, labelCol] = l.cols;
  return data.map((r) => {
    const name = clean(pick(r, nameCol)), address = clean(pick(r, addrCol));
    return {
      key: `REG|${l.category}|${r.id ?? `${name.toUpperCase()}|${address.toUpperCase()}`}`,
      category: l.category, name, address,
      state: title(clean(pick(r, stateCol))),
      date: fmtDate(pick(r, dateCol)),
      ...(gstOf(l, r) ? { gst: gstOf(l, r) } : {}),
      ...akaOf(name, r),
      ...(labelCol && clean(pick(r, labelCol)) ? { labelling: clean(pick(r, labelCol)), info: `Labelling: ${clean(pick(r, labelCol))}` } : {}),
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
      const row = title(td[t.skip]);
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
