// End-of-Life Vehicles EPR tracker (https://eprelv.cpcb.gov.in/national-dashboard/).
// Public data only, plain GETs (no login / cookie / token):
//   - national dashboard: application-status cards per role (Producer / RVSF / Bulk Consumer)
//   - list fragments /national-dashboard/applications/?type=<status>&role=<role> (all rows in the HTML)
// The portal exposes no ids, so an entity's key is its name + address.
import '../public/gst-match.js';
import { ELV_PRODUCER_GST } from './elv-gst.mjs';
import { clean, num, title, fmtDate, retry, getPage, htmlTables, buildUpdate } from './stream-core.mjs';
export { buildUpdate };

const BASE = 'https://eprelv.cpcb.gov.in/national-dashboard';
const ROLES = [
  { role: 'producer', category: 'Producer', block: 'producer-view' },
  { role: 'rvsf', category: 'RVSF', block: 'rvsf-view' },
  { role: 'bulk_consumer', category: 'Bulk Consumer', block: 'bulk-view' },
];
const STATUSES = [
  { type: 'inprocess', label: 'In Process' },
  { type: 'incomplete', label: 'Incomplete' },
  { type: 'granted', label: 'Granted' },
  { type: 'rejected', label: 'Rejected' },
];
const CARD_COLS = { received: 'Applications Received', inprocess: 'In Process', incomplete: 'Incomplete', granted: 'Granted', rejected: 'Rejected' };

function parseDashboard(html) {
  const metrics = [];
  // split the page into the three role blocks, in page order
  const starts = ROLES.map((r) => ({ r, at: html.indexOf(`class="${r.block}"`) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at);
  starts.forEach((s, i) => {
    const seg = html.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : undefined);
    for (const m of seg.matchAll(/data-type="(\w+)"[\s\S]*?class="kpi-value">\s*([\d,]+)/g)) {
      const col = CARD_COLS[m[1]]; if (!col) continue;
      if (metrics.some((x) => x.row === s.r.category && x.col === col)) continue;
      metrics.push({ table: 'Application Status', row: s.r.category, col, display: m[2], value: num(m[2]) });
    }
  });
  return metrics;
}

async function getList(r, st) {
  const { html } = await getPage(`${BASE}/applications/?type=${st.type}&role=${r.role}`);
  const rows = [];
  for (const row of htmlTables(html)[0] || []) {
    if (row.some((c) => c.th)) continue;
    const td = row.map((c) => c.text);
    if (td.length < 5 || !td[1]) continue;
    const [, name, address, state, date] = td;
    rows.push({
      key: `REG|${r.category}|${name.toUpperCase()}|${clean(address).toUpperCase()}`, category: r.category,
      name, address: clean(address), state: title(state), status: st.label, date: fmtDate(date), dateLabel: 'Submitted',
    });
  }
  return rows;
}

export async function fetchCurrent() {
  const at = new Date().toISOString();
  const errors = [], empty = [], regs = [];
  let metrics = [];
  try { metrics = parseDashboard((await retry(() => getPage(`${BASE}/`), 'ELV dashboard')).html); } catch (e) { errors.push(e.message); }
  for (const r of ROLES) {
    const rows = [];
    let failed = false;
    for (const st of STATUSES) {
      try { rows.push(...await retry(() => getList(r, st), `ELV ${r.category} ${st.label}`)); } catch (e) { errors.push(e.message); failed = true; }
    }
    // keep a role from the previous run when a list failed, or when the dashboard says it has entries but none came back
    const expected = metrics.find((m) => m.row === r.category && m.col === 'Applications Received')?.value;
    if (failed || (!rows.length && expected)) empty.push(r.category); else regs.push(...rows);
  }
  const gstByName = new Map(Object.entries(ELV_PRODUCER_GST).map(([n, g]) => [globalThis.GSTMatch.exactKey(n), g]));
  for (const r of regs) if (r.category === 'Producer') { const g = gstByName.get(globalThis.GSTMatch.exactKey(r.name)); if (g) r.gst = g; }
  if (!metrics.length && !regs.length) throw new Error(`ELV portal returned no data (${errors.join('; ')})`);
  return { at, cur: { updatedAt: at, metrics, regs }, empty, errors };
}
