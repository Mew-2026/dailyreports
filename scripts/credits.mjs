// Credit Transfer lead report: who bought / sold EPR credits since the last check.
// No CPCB portal publishes recycler -> producer pairs publicly, so this records each side on its own:
//   - Battery: credits procured so far by each producer, per battery metal  (national dashboard drill-down)
//   - Used Oil: certificates transferred by each recycler                    (national dashboard table)
// Every increase since the previous check is a change: { section, name, state, item, old, new, delta }.
// Decreases (e.g. a new financial year resetting the counters) are stored but not reported.
// The person names in the Used Oil table ("User Name") and all emails are never kept.
import { UA, clean, num, title, istDate, retry, getPage, addressOnly } from './stream-core.mjs';
import { producerGstByUser } from './battery.mjs';

export const SECTIONS = {
  battery: 'Battery – credits bought (producers)',
  batteryRecycler: 'Battery – credits transferred (recyclers)',
  batteryTarget: 'Battery – EPR targets generated (producers)',
  batteryGenerated: 'Battery – credits generated (recyclers)',
  usedOil: 'Used Oil – certificates transferred (recyclers)',
  usedOilGenerated: 'Used Oil – certificates generated (recyclers)',
  usedOilTarget: 'Used Oil – EPR targets generated (producers)',
  usedOilBought: 'Used Oil – certificates bought (producers)',
};

// City from a registered address: the last part that is not a PIN code / state / "India"
function cityOf(addr, state) {
  const parts = clean(addr).split(/[,\n]/).map((p) => p.replace(/\d{6}/g, '').replace(/[-.\s]+$/, '').trim()).filter(Boolean);
  const st = clean(state).toLowerCase();
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (/^india$/i.test(p) || p.toLowerCase() === st || /^\d+$/.test(p) || p.length < 3) continue;
    const w = p.replace(/^(dist(rict)?|taluk|tal)\.?\s*[:-]?\s*/i, '').split(/\s+/);
    return title((w.length > 4 ? w.slice(-3) : w).join(' '));      // an address without commas: its last words
  }
  return '';
}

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
  const out = [];
  for (const r of j.data) {
    const name = clean(r.users?.legal_name), state = fixState(r.users?.state_name), city = cityOf(r.reg_address || r.users?.reg_address, r.users?.state_name);
    const credits = num(r.credits_received) || 0, target = num(r.epr_targets) || 0;
    const base = { name, state, city, item: title(metal) };
    const r3 = (v) => Math.round(v * 1e6) / 1e6;   // the portal gives 6 decimals: keep them all
    if (credits > 0) out.push({ key: `BAT|${metal}|${r.user_id}`, section: 'battery', ...base, value: r3(credits), target: r3(target) });
    if (target > 0) out.push({ key: `BATT|${metal}|${r.user_id}`, section: 'batteryTarget', ...base, value: r3(target), credits: r3(credits) });
  }
  return out;
}

// Recyclers' credits used (= transferred to producers) so far, per metal. Emails are never kept.
async function batteryRecMetal(url, metal) {
  const { cookie } = await getPage(url, { timeout: 120_000 });
  const q = new URLSearchParams({ draw: '1', start: '0', length: '-1', 'search[value]': '' });
  const res = await fetch(`${url}?${q}`, {
    headers: { 'User-Agent': UA, Cookie: cookie, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (!Array.isArray(j.data)) throw new Error('no recycler list');
  // two rows per recycler: credits used so far (rises = transferred to producers) and credits generated so far
  // (used + net available; rises = new credits generated). Each carries the recycler's net available credits.
  const r3 = (v) => Math.round(v * 1e6) / 1e6;   // the portal gives 6 decimals: keep them all
  const out = [];
  for (const r of j.data) {
    const u = r.user || r.user_info || {};
    const id = r.user_id ?? r.gen_user_id, used = num(r.used_credits) || 0, avail = num(r.net_available_credits) || 0;
    const base = { name: clean(u.legal_name), state: fixState(u.state_name), city: cityOf(r.reg_address || u.reg_address, u.state_name), item: title(metal), avail: r3(avail) };
    if (!base.name) continue;
    if (used > 0) out.push({ key: `BATR|${metal}|${id}`, section: 'batteryRecycler', ...base, value: r3(used) });
    if (used + avail > 0) out.push({ key: `BATG|${metal}|${id}`, section: 'batteryGenerated', ...base, value: r3(used + avail) });
  }
  return out;
}

async function battery() {
  const { html } = await getPage(`${BAT}/user/nationaldashboard`);
  const metals = [];
  const national = {};                // national "EPR credits procured so far" per metal, same table row as the link
  const recMetals = [];
  for (const chunk of html.split(/<tr\b/)) {
    const cells = [...chunk.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => clean(m[1]));
    const metal = cells.find((t) => /^[a-z ]+$/i.test(t));
    const recLink = (chunk.match(/href="(https:\/\/eprbattery\.cpcb\.gov\.in\/viewrecmetals\/[^"]+)"/) || [])[1];
    if (recLink && metal) recMetals.push({ link: recLink, metal: metal.toLowerCase() });
    const link = (chunk.match(/href="(https:\/\/eprbattery\.cpcb\.gov\.in\/producerTargetCredit\/[^"]+)"/) || [])[1];
    if (!link) continue;
    if (!metal) continue;
    metals.push({ link, metal: metal.toLowerCase() });
    const nums = cells.slice(cells.indexOf(metal) + 1).map(num).filter((v) => v != null);   // [target, procured]
    if (nums.length >= 2) national[title(metal)] = nums[1];
  }
  if (!metals.length) throw new Error('no metal links on the Battery dashboard (layout changed?)');
  // the portal is slow (~30 s per metal): five at a time. GST numbers come from the producer list (optional)
  const gstP = producerGstByUser().catch(() => new Map());
  // recycler lists run alongside the producer lists; if any of them fails, the previous recycler figures are kept
  const recP = (async () => {
    const out = [], bad = [];
    for (let i = 0; i < recMetals.length; i += 5) {
      const res = await Promise.allSettled(recMetals.slice(i, i + 5).map((m) => retry(() => batteryRecMetal(m.link, m.metal), `Battery recyclers ${m.metal}`, 2)));
      res.forEach((r) => (r.status === 'fulfilled' ? out.push(...r.value) : bad.push(r.reason.message)));
    }
    if (!recMetals.length) bad.push('no recycler links on the dashboard');
    return { out, bad };
  })();
  const rows = [], failed = [];
  for (let i = 0; i < metals.length; i += 5) {
    const res = await Promise.allSettled(metals.slice(i, i + 5).map((m) => retry(() => batteryMetal(m.link, m.metal), `Battery ${m.metal}`, 2)));
    res.forEach((r, k) => (r.status === 'fulfilled' ? rows.push(...r.value) : failed.push(r.reason.message)));
  }
  if (failed.length) throw new Error(failed.join('; '));        // partial data would look like a drop: keep the previous run
  const gst = await gstP;
  for (const r of rows) { const g = gst.get(+r.key.split('|')[2]) || gst.get(r.key.split('|')[2]); if (g) r.gst = g; }
  const rec = await recP;
  const empty = [], errors = [];
  if (rec.bad.length) { empty.push('batteryRecycler', 'batteryGenerated'); errors.push(`${SECTIONS.batteryRecycler}: ${rec.bad.join('; ')}`); }
  else rows.push(...rec.out);
  return { rows, national, empty, errors };
}

// ---------- Used Oil: recyclers' certificates transferred ----------
async function usedOil() {
  const URL0 = 'https://eprusedoil.cpcb.gov.in';
  const { html, cookie } = await getPage(`${URL0}/national-dashboard`, { timeout: 120_000 });
  const at = html.indexOf('id="recyclerDetailsTable"');
  if (at < 0) throw new Error('recycler certificate table not found');
  const targets = [];                                                           // the portal's target lists in full, also producers with a target of 0
  const rows = [], empty = [], errors = [], listed = new Set();                 // listed: every company on the portal today, also those with no certificates
  // recyclers: certificates generated / transferred / available so far (the person's "User Name" column is not kept)
  for (const tr of html.slice(at, html.indexOf('</table>', at)).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const td = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => clean(m[1]));
    if (td.length < 9 || !td[1]) continue;
    const [, company, , address, state, district, generated, transferred, available] = td;
    const base = { name: company, state, city: district, item: 'Used oil', avail: num(available) ?? 0 };
    const k = `${company.toUpperCase()}|${address.toUpperCase()}`;
    rows.push({ key: `UO|${k}`, section: 'usedOil', ...base, value: num(transferred) ?? 0 });
    rows.push({ key: `UOG|${k}`, section: 'usedOilGenerated', ...base, value: num(generated) ?? 0 });
  }
  if (!rows.length) throw new Error('recycler certificate table is empty');
  // producers: EPR target per financial year (the "Total EPR Target" tiles; adds up exactly to the portal's totals)
  try {
    const token = (html.match(/_token:\s*["']([^"']+)/) || [])[1];
    const years = [...html.matchAll(/data-id="(\d+)"\s+data-year="(\d{4}-\d{4})"/g)].map((m) => ({ id: m[1], fy: m[2] }));
    if (!token || !years.length) throw new Error('target tiles not found');
    for (const r of rows) if (r.section === 'usedOil') listed.add(r.key);
    const bought = new Map();   // producer -> certificates received so far (total_denomination, kg; the same lifetime figure appears in every year's list)
    for (const y of years) {
      const res = await fetch(`${URL0}/eprdashboardtab`, {
        method: 'POST', body: new URLSearchParams({ _token: token, year: y.id }), signal: AbortSignal.timeout(120_000),
        headers: { 'User-Agent': UA, Cookie: cookie, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: `${URL0}/national-dashboard`, Origin: URL0, Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`targets ${y.fy}: HTTP ${res.status}`);
      const j = await res.json();
      for (const p of j.total_application || []) {
        const t = num(p.metrics?.eprTargetSum) || 0;
        const gst = cleanGstLocal(p.gst_number);
        const kg = num(p.total_denomination) || 0;
        listed.add(gst || clean(p.company_name).toUpperCase());
        const r6 = (v) => (v == null || v === '' || Number.isNaN(+v) ? null : Math.round(+v * 1e6) / 1e6 || 0);
        targets.push({ key: `UOQ|${y.fy}|${gst || clean(p.company_name).toUpperCase()}`, name: clean(p.company_name), gst, state: title(clean(p.state_name)), address: addressOnly(p.registered_address), fy: y.fy,
          target: r6(t), qual: r6(p.metrics?.qualEpr), adj: r6(p.metrics?.Adjusted_Target) });
        if (kg > 0) {
          const bk = gst || clean(p.company_name).toUpperCase(), b = bought.get(bk);
          const v = Math.round(kg * 1000) / 1e6;   // kg -> tonnes, every decimal the portal gives
          if (!b || v > b.value || (v === b.value && t > 0)) bought.set(bk, { key: `UOB|${bk}`, section: 'usedOilBought', name: clean(p.company_name), gst, state: title(clean(p.state_name)),
            city: cityOf(p.registered_address, p.state_name), item: 'Used oil', value: v, ...(t > 0 ? { target: Math.round(t * 1e6) / 1e6 } : b?.target != null ? { target: b.target } : {}) });
        }
        if (t <= 0) continue;
        rows.push({ key: `UOT|${y.fy}|${gst || clean(p.company_name).toUpperCase()}`, section: 'usedOilTarget', name: clean(p.company_name), gst, state: title(clean(p.state_name)),
          city: cityOf(p.registered_address, p.state_name), item: `Used oil FY ${y.fy}`, value: Math.round(t * 1e6) / 1e6 });
      }
    }
    rows.push(...bought.values());
  } catch (e) { empty.push('usedOilTarget', 'usedOilBought'); errors.push(`${SECTIONS.usedOilTarget}: ${e.message}`); }
  return { rows, empty, errors, listed: empty.length ? null : [...listed], targets: empty.length || !targets.length ? null : targets };
}
const cleanGstLocal = (v) => { const g = String(v ?? '').replace(/\s+/g, '').toUpperCase(); return /^\d{2}[A-Z0-9]{10}[A-Z0-9]Z[A-Z0-9]$/.test(g) ? g : ''; };

// Plastic is not included: its per-processor certificate list (catwise_certificates) returns repeated rows and
// copies of other categories, and does not add up to the portal's own totals - not reliable enough for leads.
const SOURCES = { battery, usedOil };

export async function fetchCurrent() {
  const at = new Date().toISOString();
  const errors = [], empty = [], rows = [];
  let national = null, uoListed = null, uoTargets = null;
  const res = await Promise.allSettled(Object.values(SOURCES).map((f) => f()));
  const OWN = { battery: ['battery', 'batteryRecycler', 'batteryTarget', 'batteryGenerated'], usedOil: ['usedOil', 'usedOilGenerated', 'usedOilTarget', 'usedOilBought'] };   // sections each source fills
  Object.keys(SOURCES).forEach((id, i) => {
    if (res[i].status !== 'fulfilled') { errors.push(`${SECTIONS[id]}: ${res[i].reason.message}`); empty.push(...OWN[id]); return; }
    const v = res[i].value;
    rows.push(...(Array.isArray(v) ? v : v.rows));
    if (v.empty) empty.push(...v.empty);
    if (v.errors) errors.push(...v.errors);
    if (v.listed) uoListed = v.listed;
    if (v.targets) uoTargets = v.targets;
    if (v.national && Object.keys(v.national).length) national = v.national;
  });
  if (!rows.length) throw new Error(`no credit data (${errors.join('; ')})`);
  return { at, cur: { updatedAt: at, rows, national, ...(uoListed ? { uoListed } : {}), ...(uoTargets ? { uoTargets } : {}) }, empty, errors };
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

// Battery: match a recycler's "credits used" rise with a producer's "credits received" rise of the same metal and
// the same amount on the same day - that is one credit transfer (recycler -> producer). The portal does not
// publish the pairs, so a match is only made when exactly the same quantity moved on both sides.
const party = (c) => ({ key: c.key, name: c.name, state: c.state, city: c.city, gst: c.gst || '', ...(c.avail != null ? { avail: c.avail } : {}), ...(c.target != null ? { target: c.target } : {}) });
// Used Oil works the same way: a recycler's certificates transferred vs a producer's certificates received (total_denomination).
const PAIRS = [[SECTIONS.batteryRecycler, SECTIONS.battery], [SECTIONS.usedOil, SECTIONS.usedOilBought]];
export function pairTransfers(changes) {
  for (const [rs, ps] of PAIRS) pairOne(changes.filter((c) => c.section === rs && !c.to), changes.filter((c) => c.section === ps && !c.from));
  return changes;
}
function pairOne(recs, prods) {
  for (const r of recs) {
    const fine = (x) => Math.abs(x * 1000 - Math.round(x * 1000)) > 1e-6;   // 6-decimal figures match exactly
    const tol = (p) => (fine(r.delta) || fine(p.delta) ? 0.000002 : 0.0015);
    const cands = prods.filter((p) => !p.from && p.item === r.item && Math.abs(p.delta - r.delta) < tol(p));
    if (!cands.length) continue;
    const t = Date.parse(r.at);
    const p = cands.sort((a, b) => Math.abs(Date.parse(a.at) - t) - Math.abs(Date.parse(b.at) - t))[0];
    r.to = party(p); p.from = party(r);
  }
}

// ---------- transfer record (kept for good, nothing is ever deleted) ----------
//   ledger.json     every rise and fall of a recycler's "transferred" and a producer's "received" figure
//   cancelled.json  every cancelled transfer: who, how much, when it was made and when it was taken back
// A cancelled transfer = a recycler's transferred total went down; the producers are those whose received total fell by
// the same amount in the same check. The portal publishes no transfer dates, so:
//   cancelled  between the previous check (cancelAfter) and the check that saw it (at)
//   made       madeAt: the check that saw the same amount go from this recycler to this producer; when neither side
//              ever rose since tracking began, it was already on the portal by then (madeBy); otherwise not known
const SIDE = { batteryRecycler: ['Battery', 'rec'], battery: ['Battery', 'prod'], usedOil: ['Used Oil', 'rec'], usedOilBought: ['Used Oil', 'prod'] };
const SIDE_OF = Object.fromEntries(Object.entries(SIDE).map(([k, v]) => [SECTIONS[k], v]));
export const TRACKED_FROM = { 'Battery|rec': '2026-12-08T06:15:39.873Z', 'Used Oil|rec': '2026-12-05T07:44:26.241Z' };   // first check that read the recyclers' transferred totals
const near = (a, b) => Math.abs(a - b) < 0.0015;
function sameSum(pool, target) {                                          // the one set of falls that adds up to the recycler's fall
  const one = pool.filter((p) => near(-p.delta, target));
  if (one.length) return [one[0]];
  const xs = pool.slice(0, 14), hits = [];
  for (let m = 1; m < 1 << xs.length && hits.length < 2; m++) { const s = xs.filter((_, i) => m & (1 << i)); if (s.length > 1 && near(s.reduce((n, p) => n - p.delta, 0), target)) hits.push(s); }
  return hits.length === 1 ? hits[0] : [];
}
export function recordTransfers(ledgerBefore, cancelledBefore, changes, drops, prevAt, rowOf) {
  const moves = [...(ledgerBefore?.moves || [])], list = [...(cancelledBefore?.cancelled || [])];
  const fresh = [...changes, ...drops].filter((c) => SIDE_OF[c.section]).map((c) => {
    const [stream, side] = SIDE_OF[c.section], r = rowOf(c.key) || {};
    return { at: c.at, stream, side, key: c.key, name: c.name, state: c.state || r.state || '', city: c.city || r.city || '', gst: c.gst || r.gst || '', item: c.item, old: c.old, new: c.new ?? 0, delta: c.delta };
  });
  let pool = fresh.filter((m) => m.side === 'prod' && m.delta < 0);
  for (const r of fresh.filter((m) => m.side === 'rec' && m.delta < 0)) {
    const ps = sameSum(pool.filter((p) => p.stream === r.stream && p.item === r.item), -r.delta);
    pool = pool.filter((p) => !ps.includes(p));
    for (const p of ps.length ? ps : [null]) {
      const qty = Math.round(-(p || r).delta * 1e6) / 1e6, who = (m) => ({ key: m.key, name: m.name, state: m.state, city: m.city, gst: m.gst });
      const ups = (m) => moves.filter((x) => x.key === m.key && x.item === m.item && x.delta > 0);
      const rUps = ups(r), pUps = p ? ups(p) : [], used = new Set(list.filter((x) => x.recycler.key === r.key && x.item === r.item && x.madeAt).map((x) => x.madeAt));
      const made = rUps.filter((x) => near(x.delta, qty) && !used.has(x.at) && (!p || pUps.some((y) => near(y.delta, qty) && Math.abs(Date.parse(y.at) - Date.parse(x.at)) < 864e5))).pop();
      const start = TRACKED_FROM[`${r.stream}|rec`];
      list.push({ id: `${r.at}|${r.key}|${r.item}|${p ? p.key : ''}`, stream: r.stream, item: r.item, qty, recycler: { ...who(r), before: r.old, after: r.new, balanceBefore: rowOf(r.key, true)?.avail ?? null, balanceAfter: rowOf(r.key)?.avail ?? null }, producer: p && { ...who(p), before: p.old, after: p.new },
        at: r.at, cancelAfter: prevAt || null, madeAt: made ? made.at : null, madeBy: made ? null : !rUps.length ? start : null });
    }
  }
  return { ledger: { moves: [...moves, ...fresh] }, cancelled: { cancelled: list }, moved: fresh.length > 0, cancels: list.length > (cancelledBefore?.cancelled || []).length };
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
  // 6-decimal Battery figures from now on (older files held 3); kept-over rows from a failed run stay as they were
  cur.precision = !empty.some((e) => String(e).startsWith('battery')) ? 6 : prev?.precision;
  const changes = [], drops = [], relisted = [], gone = { ...(state.ledger?.gone || {}) };
  let goneChanged = false;
  let moved = false;                                   // any figure changed at all (rises, falls, rows added / gone)
  if (prev) {
    const pm = new Map(prev.rows.map((r) => [r.key, r]));
    // a section that is new in this file (added later) starts as a baseline, not as a flood of "transfers"
    const known = new Set(prev.rows.map((r) => r.section));
    // Used Oil: the portal drops whole companies from its list and lists them again later. Their old totals come back
    // with them, which is not a transfer: compare with the last total on record, or, for a company never seen before
    // that comes with certificates already received, only keep the figure (relisted).
    if (!cur.uoTargets && prev.uoTargets) cur.uoTargets = prev.uoTargets;     // not read this time: keep the last one
    const flat = (l) => (l || []).map((t) => JSON.stringify(t)).sort().join();
    if (flat(cur.uoTargets) !== flat(prev.uoTargets)) moved = true;
    if (!cur.uoListed && prev.uoListed) cur.uoListed = prev.uoListed;
    if ([...(cur.uoListed || [])].sort().join() !== [...(prev.uoListed || [])].sort().join()) moved = true;   // keep the list itself up to date
    const was = prev.uoListed && new Set(prev.uoListed), now = cur.uoListed && new Set(cur.uoListed);
    const coOf = (r) => (/^UO[BT]\|/.test(r.key) ? r.key.split('|').pop() : r.key.replace(/^UOG\|/, 'UO|'));
    const isUO = (r) => r.key.startsWith('UO');
    for (const r of cur.rows) {
      if (!known.has(r.section)) { moved = true; continue; }   // saved now, compared from the next check on
      let old = pm.get(r.key)?.value ?? 0;
      if (!pm.has(r.key) && isUO(r)) {
        const g = gone[r.key];
        if (g) { old = g.value; delete gone[r.key]; goneChanged = true; }
        else if (r.section === 'usedOilBought' && was && !was.has(coOf(r))) old = r.value;
        if (g || old === r.value) relisted.push({ at, section: SECTIONS[r.section], key: r.key, name: r.name, state: r.state || '', city: r.city || '', value: r.value, last: g ? g.value : null });
      }
      // files saved before 6-decimal figures held 3 decimals: compare like with like once, so rounding is not a transfer
      const cmp = prev.precision === 6 ? r.value : Math.round(r.value * 1000) / 1000;
      const delta = Math.round((cmp - old) * 1e6) / 1e6;
      if (delta !== 0 || !pm.has(r.key)) moved = true;
      if (delta < 0) drops.push({ at, section: SECTIONS[r.section], key: r.key, name: r.name, item: r.item, old, new: r.value, delta });
      if (delta > 0) changes.push({ at, section: SECTIONS[r.section], type: 'CREDITS', key: r.key, name: r.name, gst: r.gst || '', state: r.state || '', city: r.city || '', item: r.item, old, new: r.value, delta,
        ...(r.avail != null ? { avail: r.avail } : {}), ...(r.target != null ? { target: r.target } : {}) });
      else if (r.avail != null && pm.get(r.key)?.avail !== r.avail) moved = true;      // net available changed
    }
    const curKeys = new Set(cur.rows.map((r) => r.key));
    for (const p of prev.rows) if (!curKeys.has(p.key)) { moved = true;
      if (isUO(p) && now && !now.has(coOf(p))) { gone[p.key] = { value: p.value, name: p.name, at }; goneChanged = true; continue; }   // the company left the list: its transfers were not cancelled
      drops.push({ at, section: SECTIONS[p.section], key: p.key, name: p.name, item: p.item, old: p.value, new: null, delta: -p.value, gone: true }); }
  }
  if (!cur.national && prev?.national) cur.national = prev.national;          // Battery failed this time: keep the totals
  const rise = nationalRise(prev?.national, cur.national);
  const firstTotals = cur.national && !prev?.national;                         // start recording national totals
  // every movement is saved (not only rises): otherwise a fall would make the next rise look smaller than it was
  if (!baseline && !moved && !changes.length && !warnings.length && !Object.keys(rise).length && !firstTotals && state.dayData) return { day, changes, warnings, baseline, files: null };

  const dayData = state.dayData || { date: day, runs: [], changes: [] };
  dayData.runs.push({ at, count: changes.length, baseline, warnings, source });
  dayData.changes.push(...changes);
  if (drops.length) dayData.decreases = [...(dayData.decreases || []), ...drops];   // falls / rows gone: kept for the record, not reported as leads
  if (relisted.length) dayData.relisted = [...(dayData.relisted || []), ...relisted];
  pairTransfers(dayData.changes);
  dayData.national = dayData.national || {};                                  // Battery credits procured nationally today, per metal
  for (const [m, d] of Object.entries(rise)) dayData.national[m] = Math.round(((dayData.national[m] || 0) + d) * 1000) / 1000;
  const idx = state.idx || { days: [] };
  const idxBefore = idx.lastRun?.at;                                          // previous saved check
  idx.days = [...idx.days.filter((d) => d.date !== day), { date: day, count: dayData.changes.length }].sort((a, b) => b.date.localeCompare(a.date));
  idx.updatedAt = at;
  idx.lastRun = { at, date: day, count: changes.length, baseline, warnings, source };
  // end-of-day snapshot of every figure (latest check of the day): lets any day's report be rebuilt or checked later
  const snap = { date: day, at, national: cur.national || null, rows: Object.fromEntries(cur.rows.map((r) => [r.key, r.avail != null ? [r.value, r.avail] : r.value])) };
  const rowsNow = new Map([...(prev?.rows || []), ...cur.rows].map((r) => [r.key, r])), rowsPrev = new Map((prev?.rows || []).map((r) => [r.key, r]));
  const T = recordTransfers(state.ledger, state.cancelled, changes, drops, state.checkedAt || idxBefore || prev?.updatedAt, (k, before) => (before ? rowsPrev : rowsNow).get(k));
  return { day, changes, warnings, baseline, files: { [`changes/${day}.json`]: dayData, 'index.json': idx, 'latest.json': cur, [`snapshots/${day}.json`]: snap,
    ...(T.moved || goneChanged ? { 'ledger.json': { ...T.ledger, gone } } : {}), ...(T.cancels ? { 'cancelled.json': T.cancelled } : {}) } };
}
