// Plastic: registered processors' (PWP) processing capacity, from the national dashboard's "Processing Capacity" action
// (POST /epr/api/v1.0/pibo/pwp_processing_capacity {company_id}). One request per processor (~3,100), so it is not
// fetched every hour: each scheduled run refreshes the processors checked longest ago, within a time budget, and the
// whole list is renewed about once a day. File: public/data/plastic/capacity.json
//   { updatedAt, rows: { <company_id>: { at, name, state, items: [[category, process, product, capacityTPA]], total } } }
import { UA, clean } from './stream-core.mjs';

export const CAPACITY_PATH = 'public/data/plastic/capacity.json';
const HOST = 'https://eprplastic.cpcb.gov.in';
const STALE_MS = 20 * 3600_000;                     // refresh a processor again after ~20 hours

async function one(id) {
  const res = await fetch(`${HOST}/epr/api/v1.0/pibo/pwp_processing_capacity`, {
    method: 'POST', body: JSON.stringify({ company_id: +id }), signal: AbortSignal.timeout(20_000),
    headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json, text/plain, */*', Origin: HOST, Referer: `${HOST}/` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (j?.status && j.status !== 'success') throw new Error(j.message || j.status);
  const list = j.data?.tableData?.bodyContent || (Array.isArray(j.data) ? j.data : []);
  return list.map((r) => [clean(r.PW_category), clean(r.process_code), clean(r.product), Number(r.processing_capacity) || 0]);
}

// regs: the Plastic company list (latest.json regs); prev: the current capacity.json (or null)
export async function refreshCapacity(regs, prev, { budgetMs = 40_000, concurrency = 8, log = () => {} } = {}) {
  const t0 = Date.now();
  const cap = { updatedAt: prev?.updatedAt || null, rows: { ...(prev?.rows || {}) } };
  const pwps = regs.filter((r) => r.category === 'PWP' && /registered/i.test(r.status || '') && /^PWP\|\d+$/.test(r.key));
  const live = new Set(pwps.map((r) => r.key.split('|')[1]));
  for (const id of Object.keys(cap.rows)) if (!live.has(id)) delete cap.rows[id];          // no longer registered
  const due = pwps.map((r) => ({ id: r.key.split('|')[1], name: r.name, state: r.state, at: cap.rows[r.key.split('|')[1]]?.at || '' }))
    .filter((x) => !x.at || Date.now() - Date.parse(x.at) > STALE_MS).sort((a, b) => (a.at < b.at ? -1 : 1));
  let done = 0, failed = 0, i = 0;
  async function worker() {
    while (i < due.length && Date.now() - t0 < budgetMs) {
      const x = due[i++];
      try {
        const items = await one(x.id);
        cap.rows[x.id] = { at: new Date().toISOString(), name: x.name, state: x.state, items, total: Math.round(items.reduce((a, it) => a + it[3], 0) * 1000) / 1000 };
        done++;
      } catch { failed++; }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  if (done) cap.updatedAt = new Date().toISOString();
  log(`plastic capacity: ${done} refreshed, ${failed} failed, ${Math.max(0, due.length - done - failed)} left`);
  return { cap, done, failed, left: Math.max(0, due.length - done - failed) };
}
