// Daily reports in the team's report layout, built from the data the hourly checks save:
//   E-Waste producer report  – data/ewaste/cards-history.json (last figures of each day)
//   Lead report (Battery)    – data/credits/changes/<day>.json (every rise seen during the day)
//   Used Oil recyclers       – data/cards-history.json + data/changes/<day>.json
//   Credit log               – credit-log.js (every credit movement, day or date range)
// A day's report compares the last figures of the previous tracked day with the latest figures of the chosen day.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dmy = (iso) => iso.split('-').reverse().join('-');
const getJson = async (p) => { const r = await fetch(p, { cache: 'no-store' }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };
const fmt = (n, dp) => (n == null || isNaN(n) ? '–' : n.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const signed = (n, dp) => (n == null || isNaN(n) ? '–' : `${n > 0 ? '+' : ''}${fmt(n, dp)}`);
const diffCls = (n) => (n > 0 ? 'rep-up' : n < 0 ? 'rep-down' : '');
const UP = (s) => String(s ?? '').toUpperCase();

function setThemeIcon() { $('#theme').innerHTML = `<i class="ti ${document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'ti-sun' : 'ti-moon'}"></i>`; }
$('#theme').addEventListener('click', () => {
  const t = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-bs-theme', t); localStorage.setItem('theme', t); setThemeIcon();
});
setThemeIcon();

let EW_HIST = {}, UO_HIST = {}, CR_IDX = { days: [] }, UO_IDX = { days: [] };
let TAB = (location.hash || '#ewaste').slice(1);

// ---------- small table builders ----------
const empty = (cols, text) => `<tr><td class="rep-none">${esc(text)}</td>${'<td class="rep-none">#N/A</td>'.repeat(cols - 1)}</tr>`;
function table(title, head, rows, { total, note, numCols = [] } = {}) {
  const th = head.map((h, i) => `<th${numCols.includes(i) ? ' class="text-end"' : ''}>${esc(h)}</th>`).join('');
  return `<div class="rep-block"><h3 class="rep-h">${esc(title)}</h3>
    <div class="table-responsive"><table class="table rep-table mb-0"><thead><tr>${th}</tr></thead><tbody>${rows}${total || ''}</tbody></table></div>
    ${note ? `<div class="small text-secondary mt-1">${note}</div>` : ''}</div>`;
}
const totalRow = (label, span, value, after = 0) => `<tr class="rep-total"><td colspan="${span}">${esc(label)}</td><td class="text-end">${value}</td>${'<td></td>'.repeat(after)}</tr>`;
const head = (title, sub) => `<div class="rep-title"><h2>${esc(title)}</h2>${sub ? `<div class="text-secondary">${sub}</div>` : ''}</div>`;

// previous tracked day (with figures) before `day`
const prevDay = (hist, day) => Object.keys(hist).filter((d) => d < day).sort().pop() || null;

// ---------- E-Waste producer report ----------
function ewaste(day) {
  const prev = prevDay(EW_HIST, day), cur = EW_HIST[day], old = prev ? EW_HIST[prev] : null;
  if (!cur) return head(`E-Waste Producer Report — ${dmy(day)}`) + '<div class="empty"><p class="empty-title">No E-Waste figures saved for this day</p></div>';
  const tbl = Object.keys(cur).map((k) => k.split('|')[0]).find((t) => /^EPR Targets & Credits FY/.test(t)) || '';
  const fy = (tbl.match(/FY (\d{4}-\d{4})/) || [])[1] || '';
  const v = (snap, k) => (snap && snap[k] != null ? snap[k] : null);
  // figures saved before 8 Dec 2026 were rounded to 2 decimals (tonnes): show them that way, never padded with zeros
  const coarse = (snap) => !!snap && ['Iron', 'Copper', 'Aluminium'].every((m) => { const x = snap[`${tbl}|${m}|EPR Target`]; return x == null || Math.abs(x * 100 - Math.round(x * 100)) < 1e-7; });
  const cCur = coarse(cur), cOld = coarse(old);
  const cols = ['', prev ? dmy(prev) : 'Previous', dmy(day), 'Difference'];

  const regs = [['Producers', 'Producer'], ['Recyclers', 'Recycler'], ['Manufacturers', 'Manufacturer'], ['Refurbishers', 'Refurbisher']].map(([label, role]) => {
    const k = `Application Status|${role}|Registration Granted`, a = v(old, k), b = v(cur, k), d = a != null && b != null ? b - a : null;
    return `<tr><td>${label}</td><td class="text-end mono">${fmt(a, 0)}</td><td class="text-end mono">${fmt(b, 0)}</td><td class="text-end mono ${diffCls(d)}">${d == null ? '–' : d === 0 ? '0' : signed(d, 0)}</td></tr>`;
  }).join('');

  const endProduct = (col) => {
    let ta = 0, tb = 0, okA = !!old, okB = true;
    const rows = ['Iron', 'Gold', 'Copper', 'Aluminium'].map((m) => {
      const k = `${tbl}|${m}|${col}`, a = v(old, k), b = v(cur, k);
      if (a == null) okA = false; else ta += a;
      if (b == null) okB = false; else tb += b;
      const gold = m === 'Gold', mul = gold ? 1000 : 1;          // Gold in kg, the rest in tonnes
      const dpA = cOld ? (gold ? 0 : 2) : 6, dpB = cCur ? (gold ? 0 : 2) : 6, dpD = Math.min(dpA, dpB);
      // Gold saved to 2 decimals of a tonne is only known to ±5 kg: no difference is shown for it
      const d = a != null && b != null && !(gold && (cOld || cCur)) ? (b - a) * mul : null;
      const approx = (c) => (c && gold ? '≈' : '');
      return `<tr><td>${m} (${gold ? 'Kg' : 'MT'})</td><td class="text-end mono">${a == null ? '–' : approx(cOld) + fmt(a * mul, dpA)}${cOld ? '*' : ''}</td>
        <td class="text-end mono">${b == null ? '–' : approx(cCur) + fmt(b * mul, dpB)}${cCur ? '*' : ''}</td><td class="text-end mono ${diffCls(d)}">${signed(d, dpD)}</td></tr>`;
    }).join('');
    const dp = cOld || cCur ? 2 : 6;
    const tot = `<tr class="rep-total"><td>Total (MT)</td><td class="text-end mono">${okA ? fmt(ta, cOld ? 2 : 6) : '–'}</td><td class="text-end mono">${okB ? fmt(tb, cCur ? 2 : 6) : '–'}</td>
      <td class="text-end mono ${diffCls(tb - ta)}">${okA && okB ? signed(tb - ta, dp) : '–'}</td></tr>`;
    return { rows, tot };
  };
  const tgt = endProduct('EPR Target'), ach = endProduct('Target Achieved');
  const note = cOld || cCur ? '* Saved to 2 decimals (tonnes) before 8 Dec 2026; exact figures (to the gram) from then on.' : '';
  return head(`E-Waste Producer Report — ${dmy(day)}`, `${fy ? `FY ${fy} · ` : ''}Latest: ${dmy(day)} vs Previous: ${prev ? dmy(prev) : '–'} · Source: CPCB E-Waste EPR portal`)
    + table('Registrations Granted (CPCB dashboard)', ['Registrations', ...cols.slice(1)], regs, { numCols: [1, 2, 3] })
    + table('Producer’s Recycling Target (EPR Obligation end product wise)', ['End product', ...cols.slice(1)], tgt.rows, { total: tgt.tot, numCols: [1, 2, 3], note })
    + table('Target Achieved (End Product wise)', ['End product', ...cols.slice(1)], ach.rows, { total: ach.tot, numCols: [1, 2, 3], note });
}

// ---------- Lead report (Battery credits) ----------
const SEC = {
  bought: 'Battery – credits bought (producers)', used: 'Battery – credits transferred (recyclers)',
  target: 'Battery – EPR targets generated (producers)', gen: 'Battery – credits generated (recyclers)',
};
const REC_FROM = '2026-12-08T06:16:00Z';   // recycler figures saved from this check on (the first one was the starting point)
async function lead(day) {
  const metal = $('#metal').value;
  let data = { runs: [], changes: [] };
  if (CR_IDX.days.some((d) => d.date === day)) data = await getJson(`data/credits/changes/${day}.json`).catch(() => data);
  const all = data.changes.filter((c) => metal === 'all' || c.item === metal);
  const of = (sec) => all.filter((c) => c.section === sec);
  const t3 = (n) => fmt(n, 3);
  const name = metal === 'all' ? 'LEAD REPORT (all metals)' : `LEAD REPORT – ${metal.toUpperCase()}`;
  const metalCol = metal === 'all';
  const mc = (c) => (metalCol ? `<td>${esc(c.item)}</td>` : '');
  const mh = metalCol ? ['Metal'] : [];
  const sum = (list) => list.reduce((a, c) => a + c.delta, 0);
  const lastRun = data.runs.length ? data.runs[data.runs.length - 1].at : null;
  const recTracked = lastRun && lastRun > REC_FROM;
  const recNote = recTracked ? '' : 'Recycler figures are saved from 8 Dec 2026 (after 11:45 am IST) onwards, so recycler-side rows start from then.';

  // 1. credit transfer: recycler rise matched with a producer rise of the same metal and amount
  const pairs = of(SEC.used).filter((c) => c.to);
  const tr = pairs.length ? pairs.map((c) => `<tr><td>${esc(UP(c.name))}</td><td>${esc(UP(c.state))}</td><td>${esc(UP(c.city))}</td>
      <td>${esc(UP(c.to.name))}</td><td>${esc(UP(c.to.state))}</td><td>${esc(UP(c.to.city))}</td>${mc(c)}
      <td class="text-end mono">${c.avail != null ? t3(c.avail) : '–'}</td><td class="text-end mono">${c.to.target != null ? t3(c.to.target) : '–'}</td><td class="text-end mono">${t3(c.delta)}</td></tr>`).join('')
    : empty(9 + mh.length, 'No Credit Transfer');
  // 2. credits generated by recyclers (used + net available went up)
  const gen = of(SEC.gen);
  const gr = gen.length ? gen.map((c) => `<tr><td>${esc(UP(c.name))}</td><td>${esc(UP(c.state))}</td><td>${esc(UP(c.city))}</td>${mc(c)}<td class="text-end mono">${c.avail != null ? t3(c.avail) : '–'}</td><td class="text-end mono">${t3(c.delta)}</td></tr>`).join('')
    : empty(5 + mh.length, 'No Credit Generated');
  // 3. EPR targets generated (a producer's target went up)
  const tg = of(SEC.target);
  const tgr = tg.length ? tg.map((c) => `<tr><td>${esc(UP(c.name))}</td><td>${esc(UP(c.state))}</td><td>${esc(UP(c.city))}</td>${mc(c)}<td class="mono">${t3(c.new)}</td><td class="text-end mono">${t3(c.delta)}</td></tr>`).join('')
    : empty(5 + mh.length, 'No Target Generated');
  // 4/5. untraceable: a rise on one side with no rise of the same amount on the other
  const ur = of(SEC.used).filter((c) => !c.to);
  const urr = ur.length ? ur.map((c) => `<tr><td>${esc(UP(c.name))}</td><td>${esc(UP(c.state))}</td><td>${esc(UP(c.city))}</td>${mc(c)}<td class="mono">${c.avail != null ? t3(c.avail) : '–'}</td><td class="text-end mono">${t3(c.delta)}</td></tr>`).join('')
    : empty(5 + mh.length, 'No Untraceable Transfer');
  const up = of(SEC.bought).filter((c) => !c.from);
  const upr = up.length ? up.map((c) => `<tr><td>${esc(UP(c.name))}</td><td>${esc(UP(c.state))}</td><td>${esc(UP(c.city))}</td>${mc(c)}<td class="mono">${c.target != null ? t3(c.target) : '–'}</td><td class="text-end mono">${t3(c.delta)}</td></tr>`).join('')
    : empty(5 + mh.length, 'No Untraceable Transfer');
  const upNote = up.some((c) => c.at < REC_FROM) ? 'Bought before recycler figures were saved (up to 11:45 am IST on 8 Dec 2026), so the seller cannot be identified.' : '';

  return head(`${name} – ${dmy(day)}`, `Battery EPR credits · rises seen by the hourly checks on ${dmy(day)} · Source: CPCB Battery EPR national dashboard`)
    + table('Credit Transfer', ['Recycler Name', 'State', 'City', 'Producer Name', 'State', 'City', ...mh, 'Recycler Net Available', 'Producer Target', 'Credits Transferred'], tr,
      { total: totalRow('Total Credit Transfer', 8 + mh.length, t3(sum(pairs))), numCols: [6 + mh.length, 7 + mh.length, 8 + mh.length],
        note: (recNote ? recNote + ' ' : '') + 'CPCB does not publish who sold to whom: a pair is shown when a recycler’s credits used and a producer’s credits received rose by exactly the same amount of the same metal on the same day.' })
    + `<div class="row g-3"><div class="col-lg-6">`
    + table('Credit Generated', ['Recycler Name', 'State', 'City', ...mh, 'Net Available Credits', 'Changes'], gr, { total: totalRow('Total Credit Generated', 4 + mh.length, t3(sum(gen))), numCols: [3 + mh.length, 4 + mh.length], note: recNote })
    + `</div><div class="col-lg-6">`
    + table('Target Generated', ['Producers Name', 'State', 'City', ...mh, 'Target', 'Credit (in MT)'], tgr, { total: totalRow('Total Target Generated', 4 + mh.length, t3(sum(tg))), numCols: [4 + mh.length] })
    + `</div><div class="col-lg-6">`
    + table('Untraceable – Transfer (Recyclers)', ['Recycler Name', 'State', 'City', ...mh, 'Net Available Credits', 'Credit (in MT)'], urr, { total: totalRow('Total', 4 + mh.length, t3(sum(ur))), numCols: [4 + mh.length], note: recNote })
    + `</div><div class="col-lg-6">`
    + table('Untraceable – Transfer (Producers)', ['Producer Name', 'State', 'City', ...mh, 'Target', 'Credit (in MT)'], upr, { total: totalRow('Total', 4 + mh.length, t3(sum(up))), numCols: [4 + mh.length], note: upNote })
    + `</div></div>`
    + table('Return Filed', ['Company', 'State', 'City', 'Credit (in MT)'], empty(4, 'Not read — no public source'), { total: totalRow('Total', 3, '–'), numCols: [3] });
}

// ---------- Used Oil recyclers ----------
async function usedoil(day) {
  const prev = prevDay(UO_HIST, day), cur = UO_HIST[day], old = prev ? UO_HIST[prev] : null;
  let data = { changes: [] };
  if (UO_IDX.days.some((d) => d.date === day)) data = await getJson(`data/changes/${day}.json`).catch(() => data);
  const recs = data.changes.filter((c) => c.section === 'Recycler');
  const stage = (w) => String(w || '').split(' | ')[0].replace(/^Status:\s*/, '');
  const certs = ['Certificate Generated', 'Certificate Transferred', 'Certificate Available'].map((k) => {
    const a = old?.[`Recyclers|${k}`], b = cur?.[`Recyclers|${k}`], d = a != null && b != null ? b - a : null;
    return `<tr><td>${k}</td><td class="text-end mono">${fmt(a, 2)}</td><td class="text-end mono">${fmt(b, 2)}</td><td class="text-end mono ${diffCls(d)}">${d == null ? '–' : fmt(d, 2)}</td></tr>`;
  }).join('');
  const d = (c) => dmy(new Date(c.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
  const row = (c, extra) => `<tr><td class="mono">${d(c)}</td><td>${esc(c.name)}</td><td>${esc(c.state)}</td><td>${esc(c.city)}</td>${extra}</tr>`;
  const news = recs.filter((c) => c.type === 'NEW ENTRY');
  const granted = recs.filter((c) => (c.type === 'STATUS CHANGED' || c.type === 'NEW ENTRY') && /^granted/i.test(stage(c.new)));
  const stages = recs.filter((c) => c.type === 'STATUS CHANGED' && !/^granted/i.test(stage(c.new)));
  const removed = recs.filter((c) => c.type === 'REMOVED');
  return head(`RECYCLERS (Used Oil) – ${dmy(day)}`, `Latest: ${dmy(day)} vs Previous: ${prev ? dmy(prev) : '–'} · Source: CPCB Used Oil EPR national dashboard`)
    + table('Oil Recyclers - Changes in Certificate', ['Credit Details', prev ? dmy(prev) : 'Previous', dmy(day), 'Diff'], cur ? certs : empty(4, 'No figures saved for this day'), { numCols: [1, 2, 3] })
    + table('Oil Recyclers - New Registration', ['Date', 'Recycler Names', 'State', 'City', 'Stage'], news.length ? news.map((c) => row(c, `<td>${esc(stage(c.new))}</td>`)).join('') : empty(5, 'No New Registration'))
    + table('Oil Recyclers - New Granted', ['Date', 'Recycler Names', 'State', 'City', 'Stage'], granted.length ? granted.map((c) => row(c, `<td>${esc(stage(c.new))}</td>`)).join('') : empty(5, 'No New Granted'))
    + table('Oil Recyclers - Stage Changes', ['Date', 'Recycler Names', 'State', 'City', 'Previous Stage', 'Current Stage'], stages.length ? stages.map((c) => row(c, `<td>${esc(stage(c.old))}</td><td>${esc(stage(c.new))}</td>`)).join('') : empty(6, 'No Stage Changes'))
    + (removed.length ? table('Oil Recyclers - Removed from the portal list', ['Date', 'Recycler Names', 'State', 'City', 'Last Stage'], removed.map((c) => row(c, `<td>${esc(stage(c.old))}</td>`)).join('')) : '');
}

// ---------- page ----------
async function render() {
  const day = $('#day').value;
  $('#daytitle').textContent = dmy(day);
  document.querySelectorAll('#tabs .nav-link').forEach((a) => a.classList.toggle('active', a.dataset.r === TAB));
  $('#metal').hidden = TAB !== 'lead';
  const log = TAB === 'credits';
  $('#credlog').hidden = !log; $('#dailyhead').hidden = log; $('#report').hidden = log;
  if (log) { window.CreditLog.show(); return; }
  $('#report').innerHTML = '<div class="text-secondary py-4">Loading…</div>';
  try {
    $('#report').innerHTML = TAB === 'lead' ? await lead(day) : TAB === 'usedoil' ? await usedoil(day) : ewaste(day);
  } catch (e) {
    $('#report').innerHTML = `<div class="alert alert-danger">Could not build the report: ${esc(e.message)}</div>`;
  }
}

(async function init() {
  const [ew, uo, cr, ui] = await Promise.all([
    getJson('data/ewaste/cards-history.json').catch(() => ({})), getJson('data/cards-history.json').catch(() => ({})),
    getJson('data/credits/index.json').catch(() => ({ days: [] })), getJson('data/index.json').catch(() => ({ days: [] })),
  ]);
  EW_HIST = ew; UO_HIST = uo; CR_IDX = cr; UO_IDX = ui;
  const days = [...new Set([...Object.keys(ew), ...Object.keys(uo), ...cr.days.map((d) => d.date)])].sort().reverse();
  $('#day').innerHTML = days.map((d) => `<option value="${d}">${dmy(d)}</option>`).join('');
  const metals = new Set();
  try { const l = await getJson('data/credits/latest.json'); for (const r of l.rows) if (/^Battery/.test(r.section) || r.key.startsWith('BAT')) metals.add(r.item); } catch { }
  $('#metal').innerHTML = [...[...metals].sort().map((m) => `<option value="${esc(m)}"${m === 'Lead' ? ' selected' : ''}>${esc(m)}</option>`), '<option value="all">All metals</option>'].join('');
  $('#day').onchange = render; $('#metal').onchange = render;
  document.querySelectorAll('#tabs .nav-link').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); TAB = a.dataset.r; history.replaceState(null, '', '#' + TAB); render(); }));
  window.addEventListener('hashchange', () => { TAB = location.hash.slice(1) || 'ewaste'; render(); });
  render();
})();
