// Lead report: credit transfers per day (data/credits/*, written by scripts/credits.mjs).
const D = 'data/credits/';
const SECTIONS = [
  { name: 'Battery – credits bought (producers)', title: 'Battery – Credits bought', who: 'Producer', item: 'Metal', icon: 'ti-battery-charging', g: 'pro', partial: true, gst: true, pair: 'Bought from' },
  { name: 'Battery – credits transferred (recyclers)', title: 'Battery – Credits transferred', who: 'Recycler', item: 'Metal', icon: 'ti-recycle', g: 're', pair: 'Sold to' },
  { name: 'Battery – EPR targets generated (producers)', title: 'Battery – Target generated', who: 'Producer', item: 'Metal', icon: 'ti-target-arrow', g: 'ca', gst: true, unit: 'MT' },
  { name: 'Battery – credits generated (recyclers)', title: 'Battery – Credits generated', who: 'Recycler', item: 'Metal', icon: 'ti-plus', g: 're' },
  { name: 'Used Oil – certificates generated (recyclers)', title: 'Used Oil – Certificates generated', who: 'Recycler', item: 'Type', icon: 'ti-plus', g: 're' },
  { name: 'Used Oil – EPR targets generated (producers)', title: 'Used Oil – Target generated', who: 'Producer', item: 'Year', icon: 'ti-target-arrow', g: 'ca', gst: true, unit: 'MT' },
  { name: 'Used Oil – certificates transferred (recyclers)', title: 'Used Oil – Certificates transferred', who: 'Recycler', item: 'Type', icon: 'ti-droplet', g: 're', gst: true },
];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ddmmyyyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}-${m}-${y}`; };
const istTime = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));
const istClock = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(ts));
const t3 = (n) => (n == null || isNaN(n) ? '–' : n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }));
const getJson = async (p) => { const r = await fetch(p, { cache: 'no-store' }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };

let INDEX, DAY, ROWS = [];

function setThemeIcon() { $('#theme').innerHTML = `<i class="ti ${document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'ti-sun' : 'ti-moon'}"></i>`; }
$('#theme').addEventListener('click', () => {
  const t = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-bs-theme', t); localStorage.setItem('theme', t); setThemeIcon();
});
setThemeIcon();

// one row per entity + item for the day: total increase, first/last value, last time seen
function aggregate(changes) {
  const m = new Map();
  for (const c of changes) {
    const r = m.get(c.key) || { section: c.section, name: c.name, gst: c.gst || '', state: c.state, city: c.city, item: c.item, from: c.old, to: c.new, delta: 0, at: c.at, pairs: [] };
    const p = c.to || c.from; if (p && !r.pairs.includes(p.name)) r.pairs.push(p.name);
    r.delta = Math.round((r.delta + c.delta) * 1000) / 1000; r.to = c.new; r.at = c.at;
    m.set(c.key, r);
  }
  return [...m.values()].sort((a, b) => b.delta - a.delta);
}

// the chosen day, or every tracked day in "Last 30 days", merged into one { runs, changes, national }
async function loadRange(R) {
  const days = INDEX.days.map((d) => d.date).filter((d) => d >= R.from && d <= R.to);
  const all = await Promise.all(days.map((d) => getJson(`${D}changes/${d}.json`).catch(() => ({ runs: [], changes: [] }))));
  const national = {}; let hasNat = false;
  for (const x of all) if (x.national) { hasNat = true; for (const [k, v] of Object.entries(x.national)) national[k] = Math.round(((national[k] || 0) + v) * 1000) / 1000; }
  return { runs: all.flatMap((x) => x.runs || []), changes: all.flatMap((x) => x.changes || []).sort((a, b) => (a.at < b.at ? -1 : 1)), national: hasNat ? national : null };
}
let R;
async function renderDay() {
  R = DayPick.range($('#day').value);
  $('#daytitle').textContent = R.single ? R.label : R.label.replace(/^l/, 'L');
  DAY = await loadRange(R);
  ROWS = aggregate(DAY.changes);
  const first = INDEX.days.map((d) => d.date).sort()[0] || '';
  const untracked = !DAY.runs.length && (!first || R.to < first);
  await GSTMatch.fill(ROWS);                                 // Used Oil recyclers: GST by name (marked)
  const baseline = DAY.runs.length && DAY.runs.every((r) => r.baseline);
  const NAT = DAY.national || {};
  const natTotal = Object.values(NAT).reduce((a, v) => a + v, 0);
  const pct = (found, all) => (all > 0 ? `${Math.min(100, Math.round((found / all) * 100))}%` : '–');

  $('#stats').innerHTML = SECTIONS.map((s, i) => {
    const rows = ROWS.filter((r) => r.section === s.name);
    const total = rows.reduce((a, r) => a + r.delta, 0);
    const cov = s.partial ? `<div class="small text-secondary">Bought nationally ${R.single ? (R.to === DayPick.today() ? 'today' : 'that day') : 'in period'}: ${t3(natTotal)} t · found here ${pct(total, natTotal)}</div>` : '';
    return `<div class="col-sm-6 col-xl-3"><div class="card card-sm stat-${s.g}" data-i="${i}"><div class="card-body d-flex align-items-center gap-3">
      <span class="avatar stat-icon"><i class="ti ${s.icon}"></i></span>
      <div><div class="text-secondary">${esc(s.title)}${s.partial ? ' <span class="badge bg-orange-lt">Partial</span>' : ''}</div><div class="h2 mb-0">${t3(total)} t</div>
      <div class="small text-secondary">${rows.length} ${s.who.toLowerCase()}${rows.length === 1 ? '' : 's'}</div>${cov}</div></div></div></div>`;
  }).join('');

  Popup.bind($('#stats'), '.card', (el) => secPopup(SECTIONS[+el.dataset.i]));

  // Battery coverage per metal: what the producer list showed vs what CPCB's national total moved
  const coverage = () => {
    const metals = [...new Set([...Object.keys(NAT), ...ROWS.filter((r) => r.section === SECTIONS[0].name).map((r) => r.item)])].sort();
    const note = `<div class="small text-secondary mb-2"><i class="ti ti-alert-triangle me-1 text-orange"></i><b>Partial list.</b> CPCB's per-producer
      figures add up to only part of its national "credits procured" total, so many purchases never show against a producer.
      The table compares what was found here with what moved nationally${DAY.national ? '' : ' (national figures are recorded from the next check onwards)'}.</div>`;
    if (!metals.length) return `<div class="card-body py-2">${note}</div>`;
    const found = (m) => ROWS.filter((r) => r.section === SECTIONS[0].name && r.item === m).reduce((a, r) => a + r.delta, 0);
    return `<div class="card-body py-2">${note}<div class="table-responsive"><table class="table table-sm mb-0">
      <thead><tr><th>Metal</th><th class="text-end">Found here (t)</th><th class="text-end">Bought nationally (t)</th><th class="text-end">Coverage</th></tr></thead><tbody>
      ${metals.map((m) => `<tr><td>${esc(m)}</td><td class="text-end">${t3(found(m))}</td><td class="text-end">${NAT[m] != null ? t3(NAT[m]) : '–'}</td><td class="text-end">${pct(found(m), NAT[m])}</td></tr>`).join('')}
      </tbody></table></div></div>`;
  };

  $('#report').innerHTML = transfersCard(baseline, untracked) + SECTIONS.map((s) => {
    const rows = ROWS.filter((r) => r.section === s.name);
    const total = rows.reduce((a, r) => a + r.delta, 0);
    const body = rows.length
      ? rows.map((r) => `<tr><td class="fw-semibold">${esc(r.name)}${s.pair && r.pairs.length ? `<div class="small text-secondary fw-normal">${s.pair}: ${r.pairs.map(esc).join(', ')}</div>` : ''}</td>${s.gst ? `<td>${GSTMatch.cell(r, esc)}</td>` : ''}<td>${esc(r.state)}</td><td>${esc(r.city)}</td><td>${esc(r.item)}</td>
          <td class="text-end text-secondary">${t3(r.from)} → ${t3(r.to)}</td><td class="text-end fw-bold">${t3(r.delta)}</td><td class="text-secondary text-nowrap small">${R.single ? istClock(r.at) : istTime(r.at)}</td></tr>`).join('')
        + `<tr class="total-row"><td colspan="${s.gst ? 6 : 5}" class="text-center fw-bold">Total</td><td class="text-end fw-bold">${t3(total)}</td><td></td></tr>`
      : `<tr><td colspan="${s.gst ? 8 : 7}"><div class="empty py-4"><p class="empty-title">${untracked ? 'Not tracked yet' : baseline ? 'First day of tracking' : 'No transfers recorded'}</p>
          <p class="empty-subtitle text-secondary">${untracked ? `Credit tracking began on ${DayPick.dmy(first)}. The portal shows only running totals, with no transfer dates, so earlier days cannot be rebuilt.` : baseline ? 'Transfers are reported from the next check onwards.' : `Nothing changed ${R.single ? 'on this day' : 'in this period'}.`}</p></div></td></tr>`;
    return `<div class="card mb-3 cat-${s.g}"><div class="card-header"><h3 class="card-title"><i class="ti ${s.icon} me-2"></i>${esc(s.title)}
      ${s.partial ? '<span class="badge bg-orange-lt ms-2">Partial</span>' : ''}</h3>
      <span class="badge bg-secondary-lt ms-auto">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</span></div>
      ${s.partial ? coverage() : ''}
      <div class="table-responsive"><table class="table table-vcenter card-table">
      <thead><tr><th>${s.who} name</th>${s.gst ? '<th>GST No</th>' : ''}<th>State</th><th>City</th><th>${s.item}</th><th class="text-end">Before → after</th><th class="text-end">${s.unit ? 'Credit in ' + s.unit : 'Credits (t)'}</th><th>Detected</th></tr></thead>
      <tbody>${body}</tbody></table></div></div>`;
  }).join('');
}

// Battery credit transfers: a recycler's rise matched to a producer's rise of the same metal and amount
function transfersCard(baseline, untracked) {
  const recSec = SECTIONS[1].name;
  const list = DAY.changes.filter((c) => c.section === recSec);
  const paired = list.filter((c) => c.to), open = list.filter((c) => !c.to);
  const total = paired.reduce((a, c) => a + c.delta, 0);
  const row = (c) => `<tr><td class="fw-semibold">${esc(c.name)}</td><td>${esc(c.state)}</td><td>${esc(c.city)}</td>
      <td class="text-center text-secondary"><i class="ti ti-arrow-right"></i></td>
      ${c.to ? `<td class="fw-semibold">${esc(c.to.name)}</td><td>${esc(c.to.state)}</td><td>${esc(c.to.city)}</td>` : '<td colspan="3" class="text-secondary small">Producer not identified (no producer rise of the same amount)</td>'}
      <td>${esc(c.item)}</td><td class="text-end fw-bold">${t3(c.delta)}</td><td class="text-secondary text-nowrap small">${R.single ? istClock(c.at) : istTime(c.at)}</td></tr>`;
  const body = list.length
    ? paired.map(row).join('') + (paired.length ? `<tr class="total-row"><td colspan="8" class="text-center fw-bold">Total</td><td class="text-end fw-bold">${t3(total)}</td><td></td></tr>` : '') + open.map(row).join('')
    : `<tr><td colspan="10"><div class="empty py-4"><p class="empty-title">${untracked ? 'Not tracked yet' : 'No transfers recorded'}</p>
        <p class="empty-subtitle text-secondary">${untracked ? 'The portal shows only running totals, so earlier days cannot be rebuilt.' : DAY.runs.some((r) => r.at >= '2026-12-08T07:00') || !R.single ? `Nothing matched ${R.single ? 'on this day' : 'in this period'}.` : 'Recycler transfers are tracked from 8 Dec 2026, midday onwards.'}</p></div></td></tr>`;
  return `<div class="card mb-3"><div class="card-header"><h3 class="card-title"><i class="ti ti-arrows-exchange me-2"></i>Battery – Credit Transfer (recycler → producer)</h3>
    <span class="badge bg-secondary-lt ms-auto">${paired.length} matched${open.length ? ` · ${open.length} unmatched` : ''}</span></div>
    <div class="card-body py-2 small text-secondary"><i class="ti ti-info-circle me-1"></i>CPCB does not publish who sold to whom. A transfer is shown when a recycler's
      "credits used" and a producer's "credits received" rose by exactly the same amount of the same metal on the same day.</div>
    <div class="table-responsive"><table class="table table-vcenter card-table">
    <thead><tr><th>Recycler name</th><th>State</th><th>City</th><th></th><th>Producer name</th><th>State</th><th>City</th><th>Metal</th><th class="text-end">Credits transferred (t)</th><th>Detected</th></tr></thead>
    <tbody>${body}</tbody></table></div></div>`;
}

// pop-up for a section card: totals, per item / state, biggest movers
function secPopup(s) {
  const rows = ROWS.filter((r) => r.section === s.name);
  const total = rows.reduce((a, r) => a + r.delta, 0);
  const sumBy = (f) => { const m = new Map(); for (const r of rows) m.set(f(r) || '–', (m.get(f(r) || '–') || 0) + r.delta); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const tbl = (title, list) => (list.length ? `<div class="pop-sec">${esc(title)}</div><table class="table table-sm pop-table mb-3"><tbody>${list.map(([k, n]) =>
    `<tr><td>${esc(k)}</td><td class="text-end fw-semibold">${t3(n)} t</td><td class="pop-barcell"><div class="pop-bar"><span style="width:${total ? Math.round((n / total) * 100) : 0}%"></span></div></td></tr>`).join('')}</tbody></table>` : '');
  let html = `<div class="pop-kpis"><div class="pop-kpi"><div class="v">${t3(total)} t</div><div class="l">credits ${R.single ? 'on ' + R.label : 'in period'}</div></div>
    <div class="pop-kpi"><div class="v">${rows.length}</div><div class="l">${esc(s.who.toLowerCase())}${rows.length === 1 ? '' : 's'}</div></div>`
    + (s.partial && DAY.national ? `<div class="pop-kpi"><div class="v">${t3(Object.values(DAY.national).reduce((a, v) => a + v, 0))} t</div><div class="l">bought nationally</div></div>` : '') + '</div>';
  if (!rows.length) html += '<div class="text-secondary small mb-3">No transfers recorded on this day.</div>';
  html += tbl(`By ${s.item.toLowerCase()}`, sumBy((r) => r.item)) + tbl('By state', sumBy((r) => r.state).slice(0, 10));
  if (rows.length) html += `<div class="pop-sec">Largest</div><table class="table table-sm pop-table mb-0"><thead><tr><th>Name</th><th>${esc(s.item)}</th><th class="text-end">Credits (t)</th></tr></thead><tbody>${rows.slice(0, 15).map((r) =>
    `<tr><td>${esc(r.name)}</td><td>${esc(r.item)}</td><td class="text-end fw-semibold">${t3(r.delta)}</td></tr>`).join('')}</tbody></table>`;
  return {
    title: `<i class="ti ${s.icon} me-2"></i>${esc(s.title)}`, html,
    actions: [{ label: 'Go to full list', icon: 'ti-arrow-down', onClick: () => document.querySelectorAll('#report .card')[SECTIONS.indexOf(s) + 1]?.scrollIntoView({ behavior: 'smooth' }) }],
  };
}

// Excel-friendly CSV (UTF-8 with BOM)
$('#csv').addEventListener('click', () => {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Section', 'Name', 'GST No', 'GST source', 'State', 'City', 'Item', 'Before', 'After', 'Credits', 'Transferred from / to', 'Detected (IST)'].map(q).join(',')];
  for (const r of ROWS) lines.push([r.section, r.name, r.gst, GSTMatch.srcLabel(r), r.state, r.city, r.item, r.from, r.to, r.delta, (r.pairs || []).join('; '), istTime(r.at)].map(q).join(','));
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `credit-transfers-${R.single ? ddmmyyyy(R.to) : `${DayPick.dmy(R.from)}-to-${DayPick.dmy(R.to)}`}.csv` });
  a.click(); URL.revokeObjectURL(url);
});

// ---------- "Check portal now" button (same as the other pages) ----------
const nameOf = (k) => (window.STREAMS[k] || {}).label || k;
const portalSummary = (r) => Object.entries(r.portals || {}).filter(([, v]) => v.changes).map(([k, v]) => `${nameOf(k)} ${v.changes}`).join(', ');
const portalErrors = (r) => Object.entries(r.portals || {}).filter(([, v]) => !v.ok).map(([k, v]) => ` ${nameOf(k)} failed: ${v.error}`).join('');
function runMsg(text, cls = '') {
  for (const id of ['#runmsg', '#runmsg-sm']) { $(id).textContent = text; $(id).classList.remove('ok', 'err'); if (cls) $(id).classList.add(cls); }
}
async function waitForDeploy(publishedAt) {
  const idxFiles = Object.values(window.STREAMS).map((s) => (s.dir || 'data/') + 'index.json');
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    for (const p of idxFiles) {
      try { const idx = await getJson(`${p}?t=${Date.now()}`); if (idx.updatedAt >= publishedAt) return true; } catch { }
    }
  }
  return false;
}
$('#runbtn').addEventListener('click', async () => {
  const btn = $('#runbtn');
  btn.disabled = true; btn.classList.add('btn-loading');
  runMsg('Checking every CPCB EPR portal… (up to two minutes)');
  try {
    const res = await fetch('api/run', { method: 'POST' });
    const r = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!r.ok) throw new Error(r.error || `HTTP ${res.status}`);
    if (!r.published) { runMsg(`Checked all portals ${istClock(r.checkedAt)} – no changes.${portalErrors(r)}`, 'ok'); return; }
    runMsg(`${r.changes} change(s) found (${portalSummary(r)}) – publishing, page reloads in ~1 min…${portalErrors(r)}`, 'ok');
    if (await waitForDeploy(r.publishedAt || r.checkedAt)) location.reload();
    else runMsg(`${r.changes} change(s) saved – reload in a minute.`, 'ok');
  } catch (e) {
    runMsg(`Check failed: ${e.message}`, 'err');
  } finally {
    btn.disabled = false; btn.classList.remove('btn-loading');
  }
});

(async function init() {
  try { INDEX = await getJson(`${D}index.json`); } catch (e) {
    $('#report').innerHTML = `<div class="empty"><p class="empty-title">No data yet</p><p class="empty-subtitle text-secondary">${esc(e.message)}</p></div>`;
    return;
  }
  $('#updated').textContent = `Last change ${istTime(INDEX.updatedAt)} IST`;
  const w = INDEX.lastRun?.warnings;
  if (w?.length) { $('#warn').hidden = false; $('#warn').textContent = 'Last check warning: ' + w.join('; '); }
  $('#day').innerHTML = DayPick.options(INDEX.days);
  $('#day').onchange = renderDay;
  renderDay();
})();
