// Waste Tyre EPR tracker (https://eprtyres.cpcb.gov.in/user/nationalDashboard).
// Public data only, plain GETs (no login / cookie / token):
//   - national dashboard HTML: application status table + EPR certificates table
//   - /user/getObligationData JSON: EPR obligation per year and producer type (P1–P6)
//   - entity lists (all rows in the HTML): producer (domestic P1–P5 / imported P6), recycler, retreader
//     for the statuses In Process / Incomplete / Registration Granted
import { clean, num, title, fmtDate, retry, getPage, htmlTables, buildUpdate } from './stream-core.mjs';
export { buildUpdate };

const BASE = 'https://eprtyres.cpcb.gov.in';
const STATUSES = [
  { key: 'inProcess', label: 'In Process' },
  { key: 'inComplete', label: 'Incomplete' },
  { key: 'Certificate', label: 'Registration Granted' },
];
const LISTS = [
  { category: 'Producer', page: 'producerview', source: 'domestic', info: 'Domestic (P1–P5)' },
  { category: 'Producer', page: 'producerview', source: 'imported', info: 'Imported (P6)' },
  { category: 'Recycler', page: 'recylerview' },
  { category: 'Retreader', page: 'retreaderview' },
];
// dashboard status columns, in page order (labels follow the portal's list links, not its mixed-up headers)
const STATUS_COLS = ['Applications Received', 'In Process', 'Incomplete', 'Registration Granted'];

function parseDashboard(html) {
  const metrics = [];
  const tables = htmlTables(html.replace(/<script[\s\S]*?<\/script>/g, ''));
  // table 0: application status
  for (const row of tables[0] || []) {
    const td = row.filter((c) => !c.th).map((c) => c.text);
    if (!td.length) continue;
    const name = title(td[0]);
    if (name === 'Producer' && td.length >= 13) {
      STATUS_COLS.forEach((col, g) => {
        const [dom, imp, tot] = [td[1 + g * 3], td[2 + g * 3], td[3 + g * 3]];
        metrics.push({ table: 'Application Status', row: 'Producer', col, display: tot, value: num(tot) });
        metrics.push({ table: 'Application Status', row: 'Producer – domestic (P1–P5)', col, display: dom, value: num(dom) });
        metrics.push({ table: 'Application Status', row: 'Producer – imported (P6)', col, display: imp, value: num(imp) });
      });
    } else if ((name === 'Recycler' || name === 'Retreader') && td.length >= 5) {
      STATUS_COLS.forEach((col, g) => metrics.push({ table: 'Application Status', row: name, col, display: td[1 + g], value: num(td[1 + g]) }));
    }
  }
  // table 1: EPR certificates per financial year
  const certCols = ['Generated – domestic', 'Generated – imported', 'Transferred – domestic', 'Transferred – imported', 'Available – domestic', 'Available – imported'];
  for (const row of tables[1] || []) {
    const td = row.filter((c) => !c.th).map((c) => c.text);
    if (td.length < 7 || !/^\d{4}-\d{4}$/.test(td[0])) continue;
    certCols.forEach((col, i) => metrics.push({ table: 'EPR Certificates (MT)', row: `FY ${td[0]}`, col, display: td[1 + i], value: num(td[1 + i]) }));
  }
  return metrics;
}

async function getObligation() {
  const res = await fetch(`${BASE}/user/getObligationData`, { headers: { 'User-Agent': 'Mozilla/5.0', 'X-Requested-With': 'XMLHttpRequest' }, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`obligation HTTP ${res.status}`);
  const j = await res.json();
  const metrics = [];
  for (const r of j.data || []) {
    const y = +r.obligation_year; if (!y) continue;
    for (const col of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'Total']) {
      const v = num(r[col]); if (v == null) continue;
      const rounded = Math.round(v * 1000) / 1000;
      metrics.push({ table: 'EPR Obligation (MT)', row: `FY ${y}-${y + 1}`, col, display: String(rounded), value: rounded });
    }
  }
  return metrics;
}

async function getList(l, st) {
  const q = new URLSearchParams({ totalRecived: st.key, ...(l.source ? { source: l.source } : {}) });
  const { html } = await getPage(`${BASE}/user/${l.page}?${q}`);
  const table = htmlTables(html)[0] || [];
  const granted = st.key === 'Certificate';
  const rows = [];
  for (const row of table) {
    if (row.some((c) => c.th)) continue;
    const td = row.map((c) => c.text);
    if (td.length < (granted ? 6 : 5) || !td[0]) continue;
    const [id, name, address, state] = td;
    rows.push({
      key: `REG|${l.category}|${id}`, category: l.category, name, address: clean(address), state: title(state),
      status: st.label, date: fmtDate(granted ? td[4] : td[td.length - 1]), ...(granted ? {} : { dateLabel: 'Received' }),
      ...(l.info ? { info: l.info } : {}),
    });
  }
  return rows;
}

export async function fetchCurrent() {
  const at = new Date().toISOString();
  const errors = [], empty = new Set(), regs = [];
  let metrics = [];
  try { metrics.push(...parseDashboard((await retry(() => getPage(`${BASE}/user/nationalDashboard`), 'tyre dashboard')).html)); } catch (e) { errors.push(e.message); }
  try { metrics.push(...await retry(getObligation, 'tyre obligation')); } catch (e) { errors.push(e.message); }

  const byCat = new Map();
  for (const l of LISTS) {
    for (const st of STATUSES) {
      try { (byCat.get(l.category) || byCat.set(l.category, []).get(l.category)).push(...await retry(() => getList(l, st), `tyre ${l.category} ${st.label}`)); }
      catch (e) { errors.push(e.message); empty.add(l.category); }
    }
  }
  // a category with any failed list is kept from the previous run as a whole (avoids false "removed")
  for (const [cat, rows] of byCat) { if (empty.has(cat)) continue; if (!rows.length) empty.add(cat); else regs.push(...rows); }
  if (!metrics.length && !regs.length) throw new Error(`tyre portal returned no data (${errors.join('; ')})`);
  return { at, cur: { updatedAt: at, metrics, regs }, empty: [...empty], errors };
}
