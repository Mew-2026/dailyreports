// CPCB Battery EPR – daily changes page. Reads data/battery/*.json written by scripts/battery.mjs.
// UI built with Tabler (https://github.com/tabler/tabler).
const D = 'data/battery/';
const CATS = [
  { section: 'Producer',    g: 'pro', label: 'Producers',    icon: 'ti-building-factory' },
  { section: 'Recycler',    g: 're',  label: 'Recyclers',    icon: 'ti-recycle' },
  { section: 'Refurbisher', g: 'ca',  label: 'Refurbishers', icon: 'ti-tool' },
];
const STATUS_COLS = ['Total Received', 'In-Process', 'Rejected', 'Incomplete', 'Registration Issued'];
const METALS = ['Lead', 'Lithium', 'Nickel', 'Cadmium', 'Cobalt', 'Manganese', 'Iron', 'Aluminium', 'Copper', 'Zinc'];
const METAL_COLS = [
  ['EPR Targets', 'EPR Target (t)', 'EPR target'], ['EPR Targets', 'Credits Procured (t)', 'Credits procured'],
  ['Recycler Credits', 'Credits Generated (t)', 'Credits generated'], ['Recycler Credits', 'Credits Transferred (t)', 'Credits transferred'],
  ['Recycler Credits', 'Credits Available (t)', 'Credits available'],
];
const TYPE_BADGE = (t) => (t.startsWith('NEW') ? 'bg-green-lt' : t === 'REMOVED' ? 'bg-red-lt' : 'bg-yellow-lt');

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ddmmyyyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}-${m}-${y}`; };
const istTime = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));
const istClock = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(ts));
const fmt = (n, dec = 3) => (n == null || isNaN(n) ? '–' : n.toLocaleString('en-IN', { maximumFractionDigits: dec }));
const badge = (text, cls) => `<span class="badge ${cls}">${esc(text)}</span>`;
const diffCell = (p, c, dec) => {
  if (p == null || c == null) return '';
  const d = Math.round((c - p) * 1000) / 1000;
  if (!d) return '';
  return `<span class="${d > 0 ? 'diffpos' : 'diffneg'}">${d > 0 ? '+' : ''}${fmt(d, dec)}</span>`;
};
const ymd = (dmy) => (dmy || '').split('-').reverse().join('');
const getJson = async (p) => { const r = await fetch(p, { cache: 'no-store' }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };
const dayCache = new Map();
const getDay = async (d) => { if (!dayCache.has(d)) dayCache.set(d, getJson(`${D}changes/${d}.json`).catch(() => ({ date: d, runs: [], changes: [] }))); return dayCache.get(d); };

let INDEX, LATEST, HIST;

// ---------- views (tabs) ----------
function show(view) {
  if (!['report', 'apps', 'log'].includes(view)) view = 'report';
  document.querySelectorAll('[data-view]').forEach((li) => li.classList.toggle('active', li.dataset.view === view));
  for (const v of ['report', 'apps', 'log']) $(`#view-${v}`).hidden = v !== view;
  if (view === 'log' && INDEX) renderLog();
  scrollTo(0, 0);
}
window.addEventListener('hashchange', () => show(location.hash.slice(1)));

// ---------- theme ----------
function setThemeIcon() { $('#theme').innerHTML = `<i class="ti ${document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'ti-sun' : 'ti-moon'}"></i>`; }
$('#theme').addEventListener('click', () => {
  const t = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-bs-theme', t); localStorage.setItem('theme', t); setThemeIcon();
});
setThemeIcon();

// ---------- daily report ----------
function histDays(day) {
  const days = Object.keys(HIST).sort();
  const curDay = days.filter((d) => d <= day).pop();
  const prevDay = days.filter((d) => d < (curDay || day)).pop();
  return { curDay, prevDay, v: (d, k) => (d && HIST[d] ? HIST[d][k] ?? null : null) };
}

function subTable(icon, title, head, rows, none, extraClass = '', showCount = true) {
  const body = rows.length
    ? rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${head.length}" class="none">${none}</td></tr>`;
  return `<div class="mb-3">
    <div class="sub-title"><i class="ti ${icon}"></i>${esc(title)} ${showCount && rows.length ? badge(rows.length, 'bg-primary text-white') : ''}</div>
    <div class="table-responsive"><table class="table table-sm table-bordered rep ${extraClass}">
      <thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></div>`;
}

function statusCard(day) {
  const { curDay, prevDay, v } = histDays(day);
  const rows = CATS.map((c) => [`<span class="fw-semibold">${c.label}</span>`, ...STATUS_COLS.map((col) => {
    const k = `Application Status|${c.section}|${col}`, cur = v(curDay, k), prev = v(prevDay, k);
    const dc = prevDay ? diffCell(prev, cur, 0) : '';
    return `${fmt(cur, 0)}${dc ? ` <small class="ms-1">${dc}</small>` : ''}`;
  })]);
  return `<div class="card cat-card g-re mb-3">
    <div class="card-header"><h3 class="card-title d-flex align-items-center gap-2"><i class="ti ti-clipboard-list cat-icon fs-2"></i>Application status</h3>
      <div class="card-actions small text-secondary">${curDay ? ddmmyyyy(curDay) : ''}${prevDay ? ` vs ${ddmmyyyy(prevDay)}` : ''}</div></div>
    <div class="card-body pb-0">${subTable('ti-list-numbers', 'Counts (change vs previous day)', ['Category', ...STATUS_COLS], rows, '', 'num-right', false)}</div></div>`;
}

function metalCard(day) {
  const { curDay, prevDay, v } = histDays(day);
  const rows = METALS.map((m) => [`<span class="fw-semibold">${m}</span>`, ...METAL_COLS.map(([t, col]) => {
    const k = `${t}|${m}|${col}`, cur = v(curDay, k), prev = v(prevDay, k);
    const dc = prevDay ? diffCell(prev, cur, 3) : '';
    return `${fmt(cur)}${dc ? `<br><small>${dc}</small>` : ''}`;
  })]);
  return `<div class="card cat-card g-im mb-3">
    <div class="card-header"><h3 class="card-title d-flex align-items-center gap-2"><i class="ti ti-atom cat-icon fs-2"></i>Metal-wise EPR targets &amp; credits (tonnes)</h3>
      <div class="card-actions small text-secondary">${curDay ? ddmmyyyy(curDay) : ''}${prevDay ? ` vs ${ddmmyyyy(prevDay)}` : ''}</div></div>
    <div class="card-body pb-0">${subTable('ti-scale', 'Targets (producers) and credits (recyclers)', ['Metal', ...METAL_COLS.map((x) => x[2])], rows, '', 'num-right', false)}</div></div>`;
}

function renderStats(ch, day) {
  const { curDay, v } = histDays(day);
  $('#stats').innerHTML = CATS.map((c) => {
    const n = ch.filter((x) => x.section === c.section).length;
    const issued = v(curDay, `Application Status|${c.section}|Registration Issued`) ?? LATEST.regs.filter((r) => r.category === c.section).length;
    const inproc = v(curDay, `Application Status|${c.section}|In-Process`), inc = v(curDay, `Application Status|${c.section}|Incomplete`);
    return `<div class="col-12 col-sm-4">
      <div class="card card-sm g-${c.g} cat-card h-100"><div class="card-body">
        <div class="d-flex align-items-center mb-1"><i class="ti ${c.icon} cat-icon fs-2 me-2"></i><span class="text-secondary small">${c.label} – registration issued</span>
          <span class="ms-auto">${n ? badge(`${n} today`, 'bg-red text-white') : badge('no change', 'bg-secondary-lt')}</span></div>
        <div class="h1 mb-0">${fmt(issued, 0)}</div>
        <div class="small text-secondary">${fmt(inproc, 0)} in process · ${fmt(inc, 0)} incomplete</div>
      </div></div></div>`;
  }).join('');
}

async function renderReport() {
  const day = $('#day').value;
  if (!day) { $('#report').innerHTML = '<div class="empty"><p class="empty-title">No data yet</p></div>'; return; }
  const data = await getDay(day);
  const runs = data.runs || [], ch = data.changes || [];
  const base = runs.length && runs.every((r) => r.baseline);
  $('#dayinfo').innerHTML = runs.length
    ? `${runs.length} update${runs.length > 1 ? 's' : ''} recorded · ${badge(`${ch.length} change(s)`, ch.length ? 'bg-red-lt' : 'bg-secondary-lt')}` + (base ? ' · first day of tracking: changes are reported from the next update' : '')
    : '';
  renderStats(ch, day);

  let html = statusCard(day);
  for (const c of CATS) {
    const mine = ch.filter((x) => x.section === c.section);
    const issued = (x) => esc((x.new.match(/Issued ([\d-]+)/) || [])[1] || '');
    const reg = mine.filter((x) => x.type === 'NEW REGISTRATION').map((x) => [esc(x.name), esc(x.state), issued(x)]);
    const other = mine.filter((x) => x.type !== 'NEW REGISTRATION').map((x) => [badge(x.type, TYPE_BADGE(x.type)), esc(x.name), esc(x.state), esc(x.old), esc(x.new)]);
    html += `<div class="card cat-card g-${c.g} mb-3">
      <div class="card-header"><h3 class="card-title d-flex align-items-center gap-2"><i class="ti ${c.icon} cat-icon fs-2"></i>${c.label}</h3>
        <div class="card-actions">${mine.length ? badge(`${mine.length} change(s)`, 'bg-red-lt') : badge('No changes', 'bg-secondary-lt')}</div></div>
      <div class="card-body pb-0">
        ${subTable('ti-circle-check', 'New registration issued', ['Unit name', 'State', 'Certificate issue date'], reg, 'No new registration issued', 'rep-reg')}
        ${other.length ? subTable('ti-arrows-exchange', 'Removed / details changed', ['Change', 'Unit name', 'State', 'Before', 'Now'], other, '') : ''}
      </div></div>`;
  }
  html += metalCard(day);
  const dash = ch.filter((x) => x.section === 'Dashboard');
  if (dash.length) {
    html += `<div class="card mb-3"><div class="card-header"><h3 class="card-title">Dashboard figures that changed</h3></div><div class="card-body pb-0">
      ${subTable('ti-chart-bar', 'Old → new', ['Table', 'Figure', 'Old', 'New'], dash.map((x) => [esc(x.state), esc(x.name), esc(x.old), `<b>${esc(x.new)}</b>`]), '')}</div></div>`;
  }
  $('#report').innerHTML = html;
}

// ---------- registrations ----------
let sortKey = 'date', sortDir = -1;
function renderApps() {
  const cat = $('#cat').value, st = $('#state').value, q = $('#q').value.trim().toLowerCase();
  const rows = LATEST.regs.filter((a) => a.category === cat && (!st || a.state === st) &&
    (!q || `${a.name} ${a.address} ${a.state}`.toLowerCase().includes(q)));
  const val = (a) => (sortKey === 'date' ? ymd(a.date) : a[sortKey] ?? '');
  rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sortDir);
  const cols = [['name', 'Unit name'], ['address', 'Address'], ['state', 'State'], ['date', 'Certificate issued'], ...(cat === 'Producer' ? [['labelling', 'Labelling (Sch. I)']] : [])];
  const arrow = (k) => (k === sortKey ? `<i class="ti ${sortDir > 0 ? 'ti-chevron-up' : 'ti-chevron-down'} ms-1"></i>` : '');
  const shown = rows.slice(0, 1000);
  $('#apptable').innerHTML = `<thead><tr><th>#</th>${cols.map(([k, h]) => `<th data-k="${k}">${h}${arrow(k)}</th>`).join('')}</tr></thead><tbody>` +
    (shown.length ? shown.map((a, i) => `<tr><td class="text-secondary">${i + 1}</td><td class="fw-semibold">${esc(a.name)}</td><td class="small text-secondary">${esc(a.address)}</td>
      <td>${esc(a.state)}</td><td class="text-nowrap">${esc(a.date)}</td>${cat === 'Producer' ? `<td>${a.labelling ? badge(a.labelling, a.labelling === 'Yes' ? 'bg-green-lt' : 'bg-secondary-lt') : ''}</td>` : ''}</tr>`).join('')
      : `<tr><td colspan="${cols.length + 1}" class="text-center text-secondary py-4">Nothing matches.</td></tr>`) + '</tbody>';
  $('#apptable').querySelectorAll('th[data-k]').forEach((th) => th.onclick = () => { sortDir = sortKey === th.dataset.k ? -sortDir : 1; sortKey = th.dataset.k; renderApps(); });
  $('#appcount').textContent = rows.length > shown.length ? `${rows.length} found · first ${shown.length} shown, search to narrow` : `${rows.length} shown`;
}
function fillStates() {
  const cat = $('#cat').value, cur = $('#state').value;
  const states = [...new Set(LATEST.regs.filter((r) => r.category === cat).map((r) => r.state))].filter(Boolean).sort();
  $('#state').innerHTML = '<option value="">All states</option>' + states.map((s) => `<option${s === cur ? ' selected' : ''}>${esc(s)}</option>`).join('');
}

// ---------- change log ----------
async function renderLog() {
  const n = +$('#logdays').value, sec = $('#logsec').value;
  const days = INDEX.days.slice(0, n).map((d) => d.date);
  const all = (await Promise.all(days.map(getDay))).flatMap((d) => d.changes || []);
  const rows = all.filter((c) => !sec || c.section === sec).sort((a, b) => b.at.localeCompare(a.at));
  $('#logtable').innerHTML = '<thead><tr><th>Detected</th><th>Section</th><th>Change</th><th>Name / figure</th><th>State / table</th><th>Old</th><th>New</th></tr></thead><tbody>' +
    (rows.length ? rows.map((c) => `<tr><td class="text-nowrap text-secondary">${istTime(c.at)}</td><td>${esc(c.section)}</td><td>${badge(c.type, TYPE_BADGE(c.type))}</td>
      <td class="fw-semibold">${esc(c.name)}</td><td>${esc(c.state)}</td><td class="small">${esc(c.old)}</td><td class="small">${esc(c.new)}</td></tr>`).join('')
      : '<tr><td colspan="7"><div class="empty py-4"><div class="empty-icon"><i class="ti ti-mood-empty fs-1"></i></div><p class="empty-title">No changes in this period</p><p class="empty-subtitle text-secondary">Tracking started on the first day in the list; changes appear from the next update.</p></div></td></tr>') + '</tbody>';
  $('#logcount').textContent = `${rows.length} change(s)`;
}

// ---------- "Check portal now" button (checks both portals) ----------
const portalSummary = (r) => Object.entries(r.portals || {}).filter(([, v]) => v.changes).map(([k, v]) => `${k === 'battery' ? 'Battery' : 'Used Oil'} ${v.changes}`).join(', ');
const portalErrors = (r) => Object.entries(r.portals || {}).filter(([, v]) => !v.ok).map(([k, v]) => ` ${k === 'battery' ? 'Battery' : 'Used Oil'} failed: ${v.error}`).join('');
function runMsg(text, cls = '') {
  for (const id of ['#runmsg', '#runmsg-sm']) { $(id).textContent = text; $(id).classList.remove('ok', 'err'); if (cls) $(id).classList.add(cls); }
}
async function waitForDeploy(publishedAt) {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    for (const p of ['data/battery/index.json', 'data/index.json']) {
      try { const idx = await getJson(`${p}?t=${Date.now()}`); if (idx.updatedAt >= publishedAt) return true; } catch { }
    }
  }
  return false;
}
$('#runbtn').addEventListener('click', async () => {
  const btn = $('#runbtn');
  btn.disabled = true; btn.classList.add('btn-loading');
  runMsg('Checking both CPCB portals… (20–40 s)');
  try {
    const res = await fetch('api/run', { method: 'POST' });
    const r = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!r.ok) throw new Error(r.error || `HTTP ${res.status}`);
    if (!r.published) { runMsg(`Checked both portals ${istClock(r.checkedAt)} – no changes.${portalErrors(r)}`, 'ok'); return; }
    runMsg(`${r.changes} change(s) found (${portalSummary(r)}) – publishing, page reloads in ~1 min…`, 'ok');
    if (await waitForDeploy(r.publishedAt || r.checkedAt)) location.reload();
    else runMsg(`${r.changes} change(s) saved – reload in a minute.`, 'ok');
  } catch (e) {
    runMsg(`Check failed: ${e.message}`, 'err');
  } finally {
    btn.disabled = false; btn.classList.remove('btn-loading');
  }
});

// ---------- start ----------
(async function init() {
  try {
    [INDEX, LATEST, HIST] = await Promise.all([getJson(`${D}index.json`), getJson(`${D}latest.json`), getJson(`${D}cards-history.json`)]);
  } catch (e) {
    $('#updated').textContent = 'no data yet';
    $('#report').innerHTML = `<div class="empty"><p class="empty-title">Data not available yet</p><p class="empty-subtitle text-secondary">${esc(e.message)}</p></div>`;
    return;
  }
  const lr = INDEX.lastRun || {};
  $('#updated').textContent = `Data last changed ${istTime(INDEX.updatedAt)} IST · checked hourly`;
  if (lr.warnings?.length) { $('#warn').hidden = false; $('#warn').textContent = 'Last refresh warning: ' + lr.warnings.join('; '); }

  $('#day').innerHTML = INDEX.days.map((d) => `<option value="${d.date}">${ddmmyyyy(d.date)}${d.count ? ` (${d.count})` : ''}</option>`).join('');
  $('#day').onchange = renderReport;
  renderReport();

  $('#cat').innerHTML = CATS.map((c) => `<option value="${c.section}">${c.label}</option>`).join('');
  $('#cat').onchange = () => { fillStates(); renderApps(); };
  $('#state').onchange = renderApps;
  $('#q').oninput = renderApps;
  fillStates(); renderApps();

  $('#logsec').innerHTML = '<option value="">All sections</option>' + ['Dashboard', ...CATS.map((c) => c.section)].map((s) => `<option>${s}</option>`).join('');
  $('#logdays').onchange = renderLog; $('#logsec').onchange = renderLog;
  show(location.hash.slice(1));
})();
