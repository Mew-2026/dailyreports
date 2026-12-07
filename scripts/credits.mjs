// Credit Transfer lead report: who bought / sold EPR credits since the last check.
// No CPCB portal publishes recycler -> producer pairs publicly, so this records each side on its own:
//   - Battery: credits procured so far by each producer, per battery metal  (national dashboard drill-down)
//   - Used Oil: certificates transferred by each recycler                    (national dashboard table)
// Every increase since the previous check is a change: { section, name, state, item, old, new, delta }.
// Decreases (e.g. a new financial year resetting the counters) are stored but not reported.
// The person names in the Used Oil table ("User Name") and all emails are never kept.
import { UA, clean, num, title, istDate, retry, getPage } from './stream-core.mjs';
import { producerGstByUser } from './battery.mjs';

export const SECTIONS = {
  battery: 'Battery – credits bought (producers)',
  usedOil: 'Used Oil – certificates transferred (recyclers)',
};

// ---------- Battery: producers' credits procured, per metal ----------
const BAT = 'https://eprbattery.cpcb.gov.in';
const BAT_COLS = ['DT_RowIndex', 'users.legal_name', 'reg_address', 'email', 'epr_targets', 'credits_received'];
const fixState = (s) => title(clean(s).replace(/^GUJRAT$/i, 'Gujarat'));

async function batteryMetal(url, metal) {
  const { cookie } = await getPage(url, { timeout: 120_000 });
  const q = new URLSearchParams({ draw: '1', start: '0', length: '-1', 'search[value]': '', 'order[0][column]': '1', 'order[0][dir]': 'desc' });
  BAT_COLS.forEach((c, i) => { q.set(`columns[${i}][data]`, c); q.set(`columns[${i}][name]`, c); });
  const res = await fetch(`${url}?${q}`, {
    headers: { 'User-Agent': UA, Cookie: cookie, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (!Array.isArray(j.data) || !j.data.length) throw new Error('empty list');
  return j.data.map((r) => ({ id: r.user_id, name: clean(r.users?.legal_name), state: fixState(r.users?.state_name), value: num(r.credits_received) }))
    .filter((r) => r.value > 0)
    .map((r) => ({ key: `BAT|${metal}|${r.id}`, section: 'battery', name: r.name, state: r.state, item: title(metal), value: Math.round(r.value * 1000) / 1000 }));
}

async function battery() {
  const { html } = await getPage(`${BAT}/user/nationaldashboard`);
  const metals = [];
  const national = {};                // national "EPR credits procured so far" per metal, same table row as the link
  for (const chunk of html.split(/<tr\b/)) {
    const link = (chunk.match(/href="(https:\/\/eprbattery\.cpcb\.gov\.in\/producerTargetCredit\/[^"]+)"/) || [])[1];
    if (!link) continue;
    const cells = [...chunk.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => clean(m[1]));
    const metal = cells.find((t) => /^[a-z ]+$/i.test(t));
    if (!metal) continue;
    metals.push({ link, metal: metal.toLowerCase() });
    const nums = cells.slice(cells.indexOf(metal) + 1).map(num).filter((v) => v != null);   // [target, procured]
    if (nums.length >= 2) national[title(metal)] = nums[1];
  }
  if (!metals.length) throw new Error('no metal links on the Battery dashboard (layout changed?)');
  // the portal is slow (~30 s per metal): five at a time. GST numbers come from the producer list (optional)
  const gstP = producerGstByUser().catch(() => new Map());
  const rows = [], failed = [];
  for (let i = 0; i < metals.length; i += 5) {
    const res = await Promise.allSettled(metals.slice(i, i + 5).map((m) => retry(() => batteryMetal(m.link, m.metal), `Battery ${m.metal}`, 2)));
    res.forEach((r, k) => (r.status === 'fulfilled' ? rows.push(...r.value) : failed.push(r.reason.message)));
  }
  if (failed.length) throw new Error(failed.join('; '));        // partial data would look like a drop: keep the previous run
  const gst = await gstP;
  for (const r of rows) { const g = gst.get(+r.key.split('|')[2]) || gst.get(r.key.split('|')[2]); if (g) r.gst = g; }
  return { rows, national };
}

// ---------- Used Oil: recyclers' certificates transferred ----------
async function usedOil() {
  const { html } = await getPage('https://eprusedoil.cpcb.gov.in/national-dashboard', { timeout: 120_000 });
  const at = html.indexOf('id="recyclerDetailsTable"');
  if (at < 0) throw new Error('recycler certificate table not found');
  const rows = [];
  for (const tr of html.slice(at, html.indexOf('</table>', at)).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const td = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => clean(m[1]));
    if (td.length < 9 || !td[1]) continue;
    const [, company, , address, state, district, , transferred] = td;
    rows.push({ key: `UO|${company.toUpperCase()}|${address.toUpperCase()}`, section: 'usedOil', name: company, state, city: district, item: 'Used oil', value: num(transferred) ?? 0 });
  }
  if (!rows.length) throw new Error('recycler certificate table is empty');
  return rows;
}

// Plastic is not included: its per-processor certificate list (catwise_certificates) returns repeated rows and
// copies of other categories, and does not add up to the portal's own totals - not reliable enough for leads.
const SOURCES = { battery, usedOil };

export async function fetchCurrent() {
  const at = new Date().toISOString();
  const errors = [], empty = [], rows = [];
  let national = null;
  const res = await Promise.allSettled(Object.values(SOURCES).map((f) => f()));
  Object.keys(SOURCES).forEach((id, i) => {
    if (res[i].status !== 'fulfilled') { errors.push(`${SECTIONS[id]}: ${res[i].reason.message}`); empty.push(id); return; }
    const v = res[i].value;
    rows.push(...(Array.isArray(v) ? v : v.rows));
    if (v.national && Object.keys(v.national).length) national = v.national;
  });
  if (!rows.length) throw new Error(`no credit data (${errors.join('; ')})`);
  return { at, cur: { updatedAt: at, rows, national }, empty, errors };
}

// Battery coverage: how much the national "credits procured" total rose between two checks, per metal.
// The per-producer list covers only part of it (CPCB's per-producer figure counts less than the national one),
// so the page shows found vs national for each day.
function nationalRise(prevN, curN) {
  const out = {};
  if (!prevN || !curN) return out;
  for (const [m, v] of Object.entries(curN)) {
    const d = Math.round((v - (prevN[m] ?? v)) * 1000) / 1000;
    if (d > 0) out[m] = d;
  }
  return out;
}

// ---------- compare + which files change ----------
export function buildUpdate({ at, cur, empty = [], errors = [] }, state, { source = 'hourly' } = {}) {
  const day = istDate(new Date(at));
  const prev = state.latest || null;
  const baseline = !prev;
  const warnings = [...errors];
  if (prev) for (const sec of empty) {
    const old = prev.rows.filter((r) => r.section === sec);
    if (old.length) { cur.rows.push(...old); warnings.push(`${SECTIONS[sec]}: kept previous figures`); }
  }
  const changes = [];
  if (prev) {
    const pm = new Map(prev.rows.map((r) => [r.key, r]));
    // a section that is new in this file (added later) starts as a baseline, not as a flood of "transfers"
    const known = new Set(prev.rows.map((r) => r.section));
    for (const r of cur.rows) {
      if (!known.has(r.section)) continue;
      const old = pm.get(r.key)?.value ?? 0;
      const delta = Math.round((r.value - old) * 1000) / 1000;
      if (delta > 0) changes.push({ at, section: SECTIONS[r.section], type: 'CREDITS', key: r.key, name: r.name, gst: r.gst || '', state: r.state || '', city: r.city || '', item: r.item, old, new: r.value, delta });
    }
  }
  if (!cur.national && prev?.national) cur.national = prev.national;          // Battery failed this time: keep the totals
  const rise = nationalRise(prev?.national, cur.national);
  const firstTotals = cur.national && !prev?.national;                         // start recording national totals
  if (!baseline && !changes.length && !warnings.length && !Object.keys(rise).length && !firstTotals && state.dayData) return { day, changes, warnings, baseline, files: null };

  const dayData = state.dayData || { date: day, runs: [], changes: [] };
  dayData.runs.push({ at, count: changes.length, baseline, warnings, source });
  dayData.changes.push(...changes);
  dayData.national = dayData.national || {};                                  // Battery credits procured nationally today, per metal
  for (const [m, d] of Object.entries(rise)) dayData.national[m] = Math.round(((dayData.national[m] || 0) + d) * 1000) / 1000;
  const idx = state.idx || { days: [] };
  idx.days = [...idx.days.filter((d) => d.date !== day), { date: day, count: dayData.changes.length }].sort((a, b) => b.date.localeCompare(a.date));
  idx.updatedAt = at;
  idx.lastRun = { at, date: day, count: changes.length, baseline, warnings, source };
  return { day, changes, warnings, baseline, files: { [`changes/${day}.json`]: dayData, 'index.json': idx, 'latest.json': cur } };
}
