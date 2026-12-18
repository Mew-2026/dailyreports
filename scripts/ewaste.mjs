// E-Waste EPR tracker (https://eprewaste.cpcb.gov.in/#/epr/dashboard).
// Public JSON GET endpoints under /E-Waste (no login / cookie / token):
//   - dashboard tiles: applications received / granted / pending at applicant / under process per role
//   - EPR targets and credits by end product (Iron / Gold / Copper / Aluminium) for the current financial year
//   - entity lists: Producers (one row per producer with its status) and the Manufacturer / Refurbisher / Recycler
//     application lists (one row per application with its status)
// GST numbers come encrypted; they are decrypted with the key from the portal's public web app (see aes96.mjs).
// Contact fields (email, phone, authorised person) and PAN are never kept.
import crypto from 'node:crypto';
import { UA, clean, num, title, fmtDate, retry, buildUpdate as coreUpdate, cleanGst, addressOnly } from './stream-core.mjs';
import { makeDecryptor } from './aes96.mjs';
// registered address of every company just read: added to the day's changes (17,000 addresses would make latest.json too big)
const ADDRESS = new Map();
export function buildUpdate(fetched, state, opts) {
  const r = coreUpdate(fetched, state, opts);
  for (const c of r.changes || []) { const a = ADDRESS.get(c.key.replace(/#\d+$/, '')); if (a) c.address = a; }
  return r;
}
export const addresses = () => ADDRESS;

const API = 'https://eprewaste.cpcb.gov.in/E-Waste/';

async function get(path, timeout = 180_000) {
  const res = await fetch(API + path, { headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', Referer: 'https://eprewaste.cpcb.gov.in/' }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${path.split('?')[0]} HTTP ${res.status}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

// the portal's ids are AES-256-ECB encrypted with a key shipped in its public web app; decrypt to the short numeric id
const ID_KEY = Buffer.from('AegoeKKML5Iz3ZQ1zypnI2VjoVRz9H9uRv9n73ZYXjs=', 'base64');
function plainId(enc) {
  if (!enc) return '';
  try {
    const d = crypto.createDecipheriv('aes-256-ecb', ID_KEY, null);
    const out = Buffer.concat([d.update(Buffer.from(enc.replace(/_/g, '/').replace(/-/g, '+'), 'base64')), d.final()]).toString('utf8');
    return /^\w+$/.test(out) ? out : enc;
  } catch { return enc; }
}
const decGst = makeDecryptor(Buffer.from('cpcbewastezibals', 'base64'));
const gstOf = (v) => { if (!v) return ''; const s = String(v); return cleanGst(s.length === 24 && s.endsWith('==') ? decGst(s) : s); };

const ROLES = [
  { category: 'Producer', list: 'getProducerSubmittedApplicationList', id: 'producerId', keepAddress: false, gstList: 'getProducerAppRecievedList',
    tiles: { 'Applications Received': 'eprApplicationReceived', 'Registration Granted': 'eprRegistrationGranted', 'Pending at Applicant': 'eprApplicationPendingAtApplicant', 'Under Process': 'eprApplicationUnderProcess' } },
  { category: 'Manufacturer', list: 'getManufacturerRecievedList', id: 'manufacturerId', keepAddress: true,
    tiles: { 'Applications Received': 'applicationrecievedfromtheManufacturers', 'Registration Granted': 'manufacturersRegistrationGranted', 'Pending at Applicant': 'manufacturersApplicationPendingAtApplicant', 'Under Process': 'manufacturersApplicationUnderProcess' } },
  { category: 'Refurbisher', list: 'getRefurbisherRecievedList', id: 'refurbisherId', keepAddress: true, granted: 'getRefurbisherRegistrationGrantList',
    tiles: { 'Applications Received': 'applicationrecievedfromtheRefurbisher', 'Registration Granted': 'refurbisherRegistrationGranted', 'Pending at Applicant': 'refurbisherApplicationPendingAtApplicant', 'Under Process': 'refurbisherApplicationUnderProcess' } },
  { category: 'Recycler', list: 'getrecyclerReceivedList', id: 'recyclerId', keepAddress: true, granted: 'getRecyclerRegistrationGrantedList',
    tiles: { 'Applications Received': 'recycleApplicationReceived', 'Registration Granted': 'recycleApplicationGranted', 'Pending at Applicant': 'recycleApplicationPendingAtApplicant', 'Under Process': 'recycleApplicationUnderProcess' } },
];
const STATUS = { 'authorized': 'Authorized', 'approved by cpcb authority': 'Authorized', 'pending at cpcb': 'Pending at CPCB', 'pending at applicant': 'Pending at Applicant', 'rejected by cpcb authority': 'Rejected', 'discard': 'Discarded' };
const tidyStatus = (s) => STATUS[clean(s).toLowerCase()] || clean(s);
const tidyState = (s) => title(clean(s).replace(/^UT of /i, ''));
const fmt = (v, dp = 2) => (v == null ? '' : v.toLocaleString('en-IN', { maximumFractionDigits: dp }));

async function dashboard() {
  const t = await get('eprApplicationsStatusValues');
  const metrics = [];
  for (const r of ROLES) for (const [col, k] of Object.entries(r.tiles))
    if (t?.[k] != null) metrics.push({ table: 'Application Status', row: r.category, col, display: fmt(t[k], 0), value: num(t[k]) });
  if (t?.registrationRenewalAmendmentIssued != null)
    metrics.push({ table: 'Application Status', row: 'Producer', col: 'Registration / Renewal / Amendment Issued', display: fmt(t.registrationRenewalAmendmentIssued, 0), value: t.registrationRenewalAmendmentIssued });
  return metrics;
}

// EPR targets and credits by end product, current financial year (tonnes; the portal reports kg). Kept exact
// (to the milligram) so day-to-day differences are right; shown with up to 6 decimals.
async function credits() {
  const years = await get('getAllFinanicalYear');
  const fy = (years || []).find((y) => y.isCurrentYear)?.financialYear;
  if (!fy) throw new Error('no current financial year');
  const q = `?finYear=${fy}`;
  const sources = [
    ['EPR Target', `endProductWiseObligation${q}`, 'endProductName', 'quantity'],
    ['Target Achieved', `endProductWiseAchievedObligation${q}`, 'endProductName', 'quantity'],
    ['Credits Generated', `totalCreditGenerated${q}`, 'element', 'totalCreditQuantity'],
    ['Credits Transferred', `getTotalTransferEndProductWise${q}`, 'endProductName', 'totalTransferEndProduct'],
    ['Credits Available', 'getAvailableEPRcreditByElement', 'element', 'available_EPR_credit'],
  ];
  const table = `EPR Targets & Credits FY ${fy} (tonnes)`;
  const out = await Promise.all(sources.map(async ([col, path, nameKey, valKey]) => {
    const rows = await get(path);
    return (rows || []).map((r) => {
      const kg = num(r[valKey]);
      const t = kg == null ? null : Math.round(kg * 1e6) / 1e9;   // kg -> tonnes, exact to the milligram
      return { table, row: clean(r[nameKey]), col, display: fmt(t, 6), value: t };
    });
  }));
  return out.flat();
}

async function roleList(r) {
  const [list, granted, gstSrc] = await Promise.all([
    get(`${r.list}?page=1&size=100000`),
    r.granted ? get(`${r.granted}?page=1&size=100000`) : null,
    r.gstList ? get(`${r.gstList}?page=1&size=100000`).catch(() => null) : null,   // GST only; optional
  ]);
  // producers: the submitted list has no GST, so take it from the received-applications list (latest application wins)
  const gstById = new Map(), recvById = new Map();
  for (const g of (gstSrc?.content || []).slice().sort((a, b) => String(a.lastReceived || '').localeCompare(String(b.lastReceived || '')))) {
    const v = gstOf(g.gstNo); if (v) gstById.set(g[r.id], v);
    if (g.lastReceived) recvById.set(g[r.id], fmtDate(g.lastReceived));          // latest application received
  }
  const capacity = new Map((granted?.content || []).filter((g) => g.ctoUnderCapacity != null).map((g) => [g[r.id], g.ctoUnderCapacity]));
  const rows = (list?.content || []).map((x) => {
    const reg = {
      key: `REG|${r.category}|${plainId(x[r.id]) || clean(x.companyName).toUpperCase()}`, category: r.category,
      name: clean(x.companyName), state: tidyState(x.state || x.addressCity), district: clean(x.district), status: tidyStatus(x.status),
    };
    const gst = gstOf(x.gstNo) || gstById.get(x[r.id]);
    if (gst) reg.gst = gst;
    if (clean(x.address)) ADDRESS.set(reg.key, addressOnly(x.address));
    if (r.keepAddress) reg.address = clean(x.address);
    if (x.lastReceived) { reg.date = fmtDate(x.lastReceived); reg.dateLabel = 'Received'; }
    else if (recvById.has(x[r.id])) reg.received = recvById.get(x[r.id]);   // producers: for the monthly report (not watched)
    const info = [clean(x.type), capacity.has(x[r.id]) && `Capacity ${fmt(capacity.get(x[r.id]))} MTA`].filter(Boolean).join(' | ');
    if (info) reg.info = info;
    return reg;
  });
  return { rows, total: list?.totalElements };
}

export async function fetchCurrent() {
  const at = new Date().toISOString();
  const errors = [], empty = [], regs = [];
  const metrics = [];
  const [d, c, ...lists] = await Promise.allSettled([
    retry(dashboard, 'E-Waste dashboard'), retry(credits, 'E-Waste credits'),
    ...ROLES.map((r) => retry(() => roleList(r), `E-Waste ${r.category} list`)),
  ]);
  if (d.status === 'fulfilled') metrics.push(...d.value); else errors.push(d.reason.message);
  if (c.status === 'fulfilled') metrics.push(...c.value); else errors.push(c.reason.message);
  ROLES.forEach((r, i) => {
    const x = lists[i];
    if (x.status === 'rejected') { errors.push(x.reason.message); empty.push(r.category); return; }
    // a short list (fewer rows than the portal says it has) means the download broke off: keep the previous rows
    if (!x.value.rows.length || (x.value.total && x.value.rows.length < x.value.total)) { empty.push(r.category); return; }
    regs.push(...x.value.rows);
  });
  if (!metrics.length && !regs.length) throw new Error(`E-Waste portal returned no data (${errors.join('; ')})`);
  return { at, cur: { updatedAt: at, metrics, regs }, empty, errors };
}
