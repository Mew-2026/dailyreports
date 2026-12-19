// Plastic Packaging EPR tracker (https://eprplastic.cpcb.gov.in/#/plastic/home/main_dashboard).
// The site is an Angular app; its public data comes from same-origin JSON POST endpoints that need no
// login, cookie or token. Emails come back masked ("***") and are dropped anyway.
//   - national dashboard tables: PIBO + PWP application status, EPR targets
//   - EPR certificate availability (PWP certificates by category)
//   - entity lists by status: PIBO (Brand Owner / Producer / Importer) and PWP (plastic waste processors)
// Keys use the portal's company_id, so an entity moving from "In Progress" to "Registered" shows as a status change.
import { UA, clean, num, retry, buildUpdate } from './stream-core.mjs';
export { buildUpdate };

const HOST = 'https://eprplastic.cpcb.gov.in';
const E = '/epr/api/v1.0/pibo/';
const M3 = '/epr/m3/api/v1.0/pibo/';

async function post(path, body, timeout = 180_000) {
  const res = await fetch(HOST + path, {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json, text/plain, */*', Origin: HOST, Referer: `${HOST}/` },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}`);
  const j = await res.json();
  if (j?.status && j.status !== 'success') throw new Error(`${path}: ${j.message || j.status}`);
  return j;
}

const PIBO_TYPES = ['Brand Owner', 'Producer', 'Importer'];
const PIBO_STATUSES = [
  { s: 'registered', label: 'Registered' },
  { s: 'InProgress', label: 'In Progress' },
  { s: 'notApproved', label: 'Not Approved' },
];
const PWP_STATUSES = [
  { s: 'registered', label: 'Registered' },
  { s: 'inProgress', label: 'In Progress' },
  { s: 'notApproved', label: 'Not Approved' },
];
const STATUS_COLS = { received: 'Received', inProgress: 'In Progress', notApproved: 'Not Approved', registrationIssued: 'Registration Issued', totalReceived: 'Total Received' };
const CAT_COLS = { cat1: 'Cat I', cat2: 'Cat II', cat3: 'Cat III', cat4: 'Cat IV', subTotal: 'Total' };

const STATES = ['Andaman and Nicobar', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli', 'Daman and Diu',
  'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];
const STATE_RE = STATES.map((s) => [s, new RegExp(`\\b${s.replace(/ and /, ' (and|&) ')}\\b`, 'i')]);
const ALIASES = [['Odisha', /\bOrissa\b/i], ['Uttarakhand', /\bUttaranchal\b/i], ['Puducherry', /\bPondicherry\b/i], ['Delhi', /\bNew Delhi\b/i],
  ['Telangana', /\bHyderabad\b|\bSecunderabad\b/i], ['Tamil Nadu', /\bTamilnadu\b|\bChennai\b|\bCoimbatore\b/i],
  ['Uttar Pradesh', /\bU\.\s?P\.?(?![a-z])|\bNoida\b|\bGhaziabad\b|\bLucknow\b|\bKanpur\b/i],
  ['Maharashtra', /\bMumbai\b|\bPune\b|\bThane\b|\bNagpur\b|\bBhiwandi\b/i], ['Haryana', /\bGurgaon\b|\bGurugram\b|\bFaridabad\b|\bManesar\b/i],
  ['Karnataka', /\bBangalore\b|\bBengaluru\b/i], ['West Bengal', /\bKolkata\b|\bCalcutta\b|\bHowrah\b/i], ['Gujarat', /\bAhmedabad\b|\bSurat\b|\bVadodara\b|\bRajkot\b/i],
  ['Rajasthan', /\bJaipur\b|\bJodhpur\b/i], ['Madhya Pradesh', /\bIndore\b|\bBhopal\b/i]];
// last resort: the 6-digit PIN code's first digits (postal circles; close enough for a state filter)
const PIN = {
  11: 'Delhi', 12: 'Haryana', 13: 'Haryana', 14: 'Punjab', 15: 'Punjab', 16: 'Punjab', 160: 'Chandigarh', 17: 'Himachal Pradesh', 18: 'Jammu and Kashmir', 19: 'Jammu and Kashmir',
  20: 'Uttar Pradesh', 21: 'Uttar Pradesh', 22: 'Uttar Pradesh', 23: 'Uttar Pradesh', 24: 'Uttar Pradesh', 25: 'Uttar Pradesh', 26: 'Uttar Pradesh', 27: 'Uttar Pradesh', 28: 'Uttar Pradesh',
  244: 'Uttarakhand', 246: 'Uttarakhand', 247: 'Uttarakhand', 248: 'Uttarakhand', 249: 'Uttarakhand', 262: 'Uttarakhand', 263: 'Uttarakhand',
  30: 'Rajasthan', 31: 'Rajasthan', 32: 'Rajasthan', 33: 'Rajasthan', 34: 'Rajasthan', 36: 'Gujarat', 37: 'Gujarat', 38: 'Gujarat', 39: 'Gujarat', 396: 'Gujarat',
  40: 'Maharashtra', 403: 'Goa', 41: 'Maharashtra', 42: 'Maharashtra', 43: 'Maharashtra', 44: 'Maharashtra', 45: 'Madhya Pradesh', 46: 'Madhya Pradesh', 47: 'Madhya Pradesh', 48: 'Madhya Pradesh',
  49: 'Chhattisgarh', 50: 'Telangana', 51: 'Andhra Pradesh', 52: 'Andhra Pradesh', 53: 'Andhra Pradesh', 56: 'Karnataka', 57: 'Karnataka', 58: 'Karnataka', 59: 'Karnataka',
  60: 'Tamil Nadu', 605: 'Puducherry', 61: 'Tamil Nadu', 62: 'Tamil Nadu', 63: 'Tamil Nadu', 64: 'Tamil Nadu', 67: 'Kerala', 68: 'Kerala', 69: 'Kerala',
  70: 'West Bengal', 71: 'West Bengal', 72: 'West Bengal', 73: 'West Bengal', 737: 'Sikkim', 74: 'West Bengal', 75: 'Odisha', 76: 'Odisha', 77: 'Odisha', 78: 'Assam',
  790: 'Arunachal Pradesh', 791: 'Arunachal Pradesh', 792: 'Arunachal Pradesh', 793: 'Meghalaya', 794: 'Meghalaya', 795: 'Manipur', 796: 'Mizoram', 797: 'Nagaland', 798: 'Nagaland', 799: 'Tripura',
  80: 'Bihar', 81: 'Jharkhand', 82: 'Jharkhand', 83: 'Jharkhand', 84: 'Bihar', 85: 'Bihar',
};
function pinState(address) {
  const m = [...address.matchAll(/(?<!\d)([1-8]\d{2})\s?(\d{3})(?!\d)/g)].pop();
  if (!m) return '';
  return PIN[+m[1]] || PIN[Math.floor(+m[1] / 10)] || '';
}
// the PIBO lists have no state column: take the last state name mentioned in the free-text address
function stateOf(address) {
  let best = null, at = -1;
  for (const [s, re] of [...STATE_RE, ...ALIASES]) {
    const g = new RegExp(re.source, 'gi');
    for (const m of address.matchAll(g)) if (m.index > at) { at = m.index; best = s; }
  }
  return best || pinState(address);
}
const tidyState = (s) => { const t = clean(s); const hit = [...STATE_RE, ...ALIASES].find(([, re]) => re.test(t)); return hit ? hit[0] : t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()); };

async function dashboard() {
  const metrics = [];
  const j = await post(E + 'dashboard/national_dashboard_table', { year: '2024' });
  for (const t of j.data || []) {
    const rows = t.tableData?.bodyContent || [];
    const h = clean(t.heading).toLowerCase();
    if (h.includes('pibo') && h.includes('status')) {
      for (const r of rows) for (const [k, col] of Object.entries(STATUS_COLS))
        if (r[k] != null) metrics.push({ table: 'Application Status', row: r.category, col, display: Number(r[k]).toLocaleString('en-IN'), value: num(r[k]) });
    } else if (h.includes('pwp') && h.includes('status')) {
      for (const r of rows) for (const [k, col] of Object.entries(STATUS_COLS))
        if (r[k] != null) metrics.push({ table: 'Application Status', row: 'PWP', col, display: Number(r[k]).toLocaleString('en-IN'), value: num(r[k]) });
    } else if (h.includes('target')) {
      for (const r of rows) for (const [k, col] of Object.entries(CAT_COLS))
        if (r[k] != null) metrics.push({ table: 'EPR Target of registered PIBOs (TPA)', row: r.category, col, display: (+r[k]).toLocaleString('en-IN', { maximumFractionDigits: 2 }), value: Math.round(+r[k] * 100) / 100 });
    }
  }
  return metrics;
}

async function certificates() {
  const j = await post(M3 + 'list_certificates', { type: 'pwp' });
  const rows = (j.data || j).tableData?.bodyContent || [];
  const cols = { 'col-3': 'Generated', 'col-2': 'Transferred', 'col-1': 'Available' };
  return rows.flatMap((r) => Object.entries(cols).map(([k, col]) => ({ table: 'EPR Certificates (tonnes)', row: clean(r.processing_type), col, display: num(r[k])?.toLocaleString('en-IN') ?? clean(r[k]), value: num(r[k]) })));
}

async function piboList(type, st) {
  const j = await post(E + 'fetch_pibo_application_details_by_status', { status: st.s, applicantType: type });
  const seen = new Set(), out = [];
  for (const r of j.data?.tableData?.bodyContent || []) {
    const name = clean(r.company), address = clean(r.address);
    const sig = `${r.company_id}|${name}|${address}`;
    if (seen.has(sig)) continue;                      // the portal repeats some rows exactly
    seen.add(sig);
    // the address is only used to find the state: 64,000 PIBO addresses would make the data file too big to load
    out.push({ key: `PIBO|${type}|${r.company_id ?? name.toUpperCase()}`, category: type, name, state: stateOf(address), status: st.label });
  }
  return { rows: out, total: j.data?.total_no };
}

async function pwpList(st) {
  const j = await post(E + 'fetch_pwp_application_details_by_status', { status: st.s });
  return (j.data?.tableData?.bodyContent || []).map((r) => ({
    key: `PWP|${r.company_id ?? clean(r.company).toUpperCase()}`, category: 'PWP', name: clean(r.company), address: clean(r.address),
    state: tidyState(r.state), status: st.label, info: [clean(r.class), clean(r.category)].filter(Boolean).join(' – '),
  }));
}

export async function fetchCurrent() {
  const at = new Date().toISOString();
  const errors = [], empty = [], regs = [];
  let metrics = [];
  const [d, c] = await Promise.allSettled([retry(dashboard, 'Plastic dashboard'), retry(certificates, 'Plastic certificates')]);
  if (d.status === 'fulfilled') metrics.push(...d.value); else errors.push(d.reason.message);
  if (c.status === 'fulfilled') metrics.push(...c.value); else errors.push(c.reason.message);

  const jobs = [
    ...PIBO_TYPES.map((type) => ({ category: type, run: () => PIBO_STATUSES.map((st) => retry(() => piboList(type, st), `Plastic ${type} ${st.label}`).then((x) => x.rows)) })),
    { category: 'PWP', run: () => PWP_STATUSES.map((st) => retry(() => pwpList(st), `Plastic PWP ${st.label}`)) },
  ];
  await Promise.all(jobs.map(async (job) => {
    const res = await Promise.allSettled(job.run());
    const failed = res.filter((r) => r.status === 'rejected');
    failed.forEach((r) => errors.push(r.reason.message));
    const rows = res.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value);
    if (failed.length || !rows.length) empty.push(job.category); else regs.push(...rows);
  }));
  // stable order: category, then status order, then portal order
  const catOrder = [...PIBO_TYPES, 'PWP'], stOrder = ['Registered', 'In Progress', 'Not Approved'];
  regs.sort((a, b) => catOrder.indexOf(a.category) - catOrder.indexOf(b.category) || stOrder.indexOf(a.status) - stOrder.indexOf(b.status));
  if (!metrics.length && !regs.length) throw new Error(`Plastic portal returned no data (${errors.join('; ')})`);
  return { at, cur: { updatedAt: at, metrics, regs }, empty, errors };
}
