// CPCB Used Oil EPR – daily changes site. Reads the JSON files written by scripts/update.mjs / api/run.mjs.
// UI built with Tabler (https://github.com/tabler/tabler).
const CATS = [
  { section: 'Producer',          g: 'pro', label: 'Oil Producers',      who: 'Producer',          tab: 'Producers',         icon: 'ti-building-factory' },
  { section: 'Recycler',          g: 're',  label: 'Oil Recyclers',      who: 'Recycler',          tab: 'Recyclers',         icon: 'ti-recycle', cert: true },
  { section: 'Collection Agent',  g: 'ca',  label: 'Collection Agents',  who: 'Collection Agent',  tab: 'Collection Agents', icon: 'ti-truck' },
  { section: 'Used Oil Importer', g: 'im',  label: 'Used Oil Importers', who: 'Importer',          tab: 'Used Oil Importer', icon: 'ti-ship' },
  { section: 'Collection Agent1', g: 'ca1', label: 'Collection Agent1',  who: 'Collection Agent1', tab: 'Collection Agent1', icon: 'ti-truck-delivery' },
];
const CERT_CARDS = ['Certificate Generated', 'Certificate Transferred', 'Certificate Available'];
const STATUS_BADGE = { 'Granted': 'bg-green-lt', 'Incomplete': 'bg-orange-lt', 'Under Process': 'bg-blue-lt', 'Rejected': 'bg-red-lt' };
const TYPE_BADGE = (t) => (t.startsWith('NEW') ? 'bg-green-lt' : t === 'REMOVED' ? 'bg-red-lt' : 'bg-yellow-lt');

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ddmmyyyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}-${m}-${y}`; };
const istDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts));
const istTime = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));
const istClock = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(ts));
const inr = (n) => (n == null || isNaN(n) ? '–' : n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const badge = (text, cls) => `<span class="badge ${cls}">${esc(text)}</span>`;
const statusBadge = (s) => (s ? badge(s, STATUS_BADGE[s] || 'bg-secondary-lt') : '');
const getJson = async (p) => { const r = await fetch(p, { cache: 'no-store' }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };
const dayCache = new Map();
const getDay = async (d) => { if (!dayCache.has(d)) dayCache.set(d, getJson(`data/changes/${d}.json`).catch(() => ({ date: d, runs: [], changes: [] }))); return dayCache.get(d); };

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
function subTable(icon, title, head, rows, none) {
  const cols = head.length;
  const colgroup = `<colgroup><col class="c-date"><col class="c-name">${'<col>'.repeat(cols - 2)}</colgroup>`;
  const body = rows.length
    ? rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${cols}" class="none">${none}</td></tr>`;
  return `<div class="mb-3">
    <div class="sub-title"><i class="ti ${icon}"></i>${esc(title)} ${rows.length ? badge(rows.length, 'bg-primary text-white') : ''}</div>
    <div class="table-responsive"><table class="table table-sm table-bordered rep">${colgroup}
      <thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></div>`;
}

function certTable(day) {
  const days = Object.keys(HIST).sort();
  const curDay = days.filter((d) => d <= day).pop();
  const prevDay = days.filter((d) => d < (curDay || day)).pop();
  const v = (d, card) => (d && HIST[d] ? HIST[d][`Recyclers|${card}`] : null);
  const rows = CERT_CARDS.map((card) => {
    const p = v(prevDay, card), c = v(curDay, card);
    const diff = p != null && c != null ? c - p : null;
    const cls = diff > 0 ? 'diffpos' : diff < 0 ? 'diffneg' : '';
    return `<tr><td class="fw-semibold">${esc(card)}</td><td class="text-end">${inr(p)}</td><td class="text-end">${inr(c)}</td>
      <td class="text-end">${diff == null ? '–' : `<span class="${cls}">${diff > 0 ? '+' : ''}${inr(diff)}</span>`}</td></tr>`;
  }).join('');
  return `<div class="mb-3">
    <div class="sub-title"><i class="ti ti-certificate"></i>Changes in certificate (MT)</div>
    <div class="table-responsive"><table class="table table-sm table-bordered rep">
      <thead><tr><th>Credit details</th><th class="text-end">${prevDay ? ddmmyyyy(prevDay) : 'Previous'}</th><th class="text-end">${curDay ? ddmmyyyy(curDay) : '–'}</th><th class="text-end">Diff</th></tr></thead>
      <tbody>${rows}</tbody></table></div></div>`;
}

let STAT = {};
function renderStats(ch, tag = 'today', day = '') {
  STAT = { ch, tag, day };
  $('#stats').innerHTML = CATS.map((c, i) => {
    const apps = LATEST.apps.filter((a) => a.category === c.section);
    const granted = apps.filter((a) => a.status === 'Granted').length;
    const n = ch.filter((x) => x.section === c.section).length;
    return `<div class="col-6 col-lg">
      <div class="card card-sm g-${c.g} cat-card h-100" data-i="${i}"><div class="card-body">
        <div class="d-flex align-items-center mb-1"><i class="ti ${c.icon} cat-icon fs-2 me-2"></i><span class="text-secondary small">${esc(c.label)}</span>
          <span class="ms-auto">${n ? badge(`${n} ${tag}`, 'bg-red text-white') : badge('no change', 'bg-secondary-lt')}</span></div>
        <div class="h1 mb-0">${apps.length}</div>
        <div class="small text-secondary">${granted} granted</div>
      </div></div></div>`;
  }).join('');
  Popup.bind($('#stats'), '.cat-card', (el) => catPopup(CATS[+el.dataset.i]));
}

// pop-up for a category card: totals, the day's changes, stage and state breakdown
function catPopup(c) {
  const { ch, tag, day } = STAT;
  const apps = LATEST.apps.filter((a) => a.category === c.section);
  const mine = ch.filter((x) => x.section === c.section);
  let html = `<div class="pop-kpis"><div class="pop-kpi"><div class="v">${apps.length.toLocaleString('en-IN')}</div><div class="l">applications listed</div></div>
    <div class="pop-kpi"><div class="v">${apps.filter((a) => a.status === 'Granted').length.toLocaleString('en-IN')}</div><div class="l">granted</div></div>
    <div class="pop-kpi"><div class="v">${apps.filter((a) => a.gst).length.toLocaleString('en-IN')}</div><div class="l">with GST number</div></div>
    <div class="pop-kpi"><div class="v">${mine.length}</div><div class="l">change(s) ${esc(tag)}</div></div></div>`;
  html += `<div class="pop-sec">Changes on ${day ? ddmmyyyy(day) : ''}</div>`;
  html += mine.length
    ? `<div class="table-responsive mb-3"><table class="table table-sm pop-table"><thead><tr><th>Time</th><th>${esc(c.who)} name</th><th>State</th><th>City</th><th>Stage</th></tr></thead><tbody>${mine.slice(0, 100).map((x) =>
      `<tr><td class="text-nowrap small">${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(x.at))}</td><td>${esc(x.name)}</td><td>${esc(x.state)}</td><td>${esc(x.city)}</td>
        <td class="small">${x.type === 'STATUS CHANGED' ? `${statusBadge(x.old)} → ${statusBadge(x.new)}` : x.type === 'NEW ENTRY' ? `<span class="badge bg-green-lt">new</span> ${statusBadge(x.new)}` : x.type === 'BACK ON LIST' ? `<span class="badge bg-secondary-lt">back on the list</span> ${statusBadge(x.new)}` : esc(x.type)}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="text-secondary small mb-3">No changes in this list on this day.</div>';
  html += Popup.breakdown('By stage', Popup.countBy(apps, (a) => a.status).map(([k, n]) => [statusBadge(k), n]), apps.length);
  html += Popup.breakdown('By state', Popup.countBy(apps, (a) => a.state).map(([k, n]) => [esc(k), n]), apps.length, 10);
  return {
    title: `<i class="ti ${c.icon} me-2"></i>Used Oil – ${esc(c.label)}`, html,
    actions: [{ label: 'See all in Applications', icon: 'ti-list-search', onClick: () => { $('#cat').value = c.section; $('#status').value = ''; $('#q').value = ''; $('#cat').dispatchEvent(new Event('change')); location.hash = 'apps'; } }],
  };
}

async function renderReport() {
  const v = $('#day').value;
  if (!v) { $('#report').innerHTML = '<div class="empty"><p class="empty-title">No data yet</p></div>'; return; }
  const R = DayPick.range(v), day = R.to;
  const tracked = INDEX.days.map((d) => d.date).filter((d) => d >= R.from && d <= R.to);
  const datas = await Promise.all(tracked.map(getDay));
  const runs = datas.flatMap((d) => d.runs || []), ch = datas.flatMap((d) => d.changes || []);
  const base = runs.length && runs.every((r) => r.baseline);
  $('#dayinfo').innerHTML = (R.single ? '' : `${esc(R.label)} · `)
    + (runs.length ? `${runs.length} update${runs.length > 1 ? 's' : ''} recorded · ${badge(`${ch.length} change(s)`, ch.length ? 'bg-red-lt' : 'bg-secondary-lt')}` : 'no tracked updates')
    + (base ? ' · first day of tracking' : '');
  renderStats(ch, R.single ? (day === DayPick.today() ? 'today' : 'that day') : 'in period', day);

  let html = '';
  for (const c of CATS) {
    const mine = ch.filter((x) => x.section === c.section);
    const d = (x) => ddmmyyyy(istDay(x.at));
    const reg = mine.filter((x) => x.type === 'NEW ENTRY').map((x) => [d(x), esc(x.name), esc(x.state), esc(x.city), statusBadge(x.new)]);
    const gr = mine.filter((x) => (x.type === 'NEW ENTRY' || x.type === 'STATUS CHANGED') && x.new === 'Granted').map((x) => [d(x), esc(x.name), esc(x.state), esc(x.city), statusBadge(x.new)]);
    const st = mine.filter((x) => (x.type === 'STATUS CHANGED' && x.new !== 'Granted') || x.type === 'BACK ON LIST').map((x) => [d(x), esc(x.name), esc(x.state), esc(x.city), x.type === 'BACK ON LIST' ? '<span class="badge bg-secondary-lt">Not listed</span>' : statusBadge(x.old), statusBadge(x.new)]);
    html += `<div class="card cat-card g-${c.g} mb-3">
      <div class="card-header"><h3 class="card-title d-flex align-items-center gap-2"><i class="ti ${c.icon} cat-icon fs-2"></i>${esc(c.label)}</h3>
        <div class="card-actions">${mine.length ? badge(`${mine.length} change(s)`, 'bg-red-lt') : badge('No changes', 'bg-secondary-lt')}</div></div>
      <div class="card-body pb-0">
        ${c.cert ? certTable(day) : ''}
        ${subTable('ti-user-plus', 'New registration', ['Date', `${c.who} name`, 'State', 'City', 'Stage'], reg, 'No new registration')}
        ${subTable('ti-circle-check', 'New granted', ['Date', `${c.who} name`, 'State', 'City', 'Stage'], gr, 'No new granted')}
        ${subTable('ti-arrows-exchange', 'Stage changes', ['Date', `${c.who} name`, 'State', 'City', 'Previous stage', 'Current stage'], st, 'No stage changes')}
      </div></div>`;
  }
  $('#report').innerHTML = html;
}

// ---------- applications ----------
let sortKey = 'sno', sortDir = 1;
const TS = TT.state();                         // column filters + page size of the Applications table
const valOf = (r, k) => r[k];
// rows of the chosen category that match the status select and the search box
function baseApps() {
  const cat = $('#cat').value, status = $('#status').value, q = $('#q').value.trim().toLowerCase();
  return LATEST.apps.filter((a) => a.category === cat && (!status || a.status === status) &&
    (!q || `${a.unit} ${a.address} ${a.state} ${a.district} ${a.gst || ''} ${a.cid || ''}`.toLowerCase().includes(q)));
}
const filteredApps = () => TT.filterRows(baseApps(), TS, valOf);   // + Excel-style column filters
// filtered rows in the table's current order (S. No. is the position in this list)
function sortedApps() {
  const rows = filteredApps();
  const val = (a) => (sortKey === 'date' ? a.date.split('-').reverse().join('') : typeof a[sortKey] === 'number' ? a[sortKey] : String(a[sortKey] ?? '').toLowerCase());
  return rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sortDir);
}
// Excel download of everything the filters match
$('#appcsv')?.addEventListener('click', () => {
  const head = ['Category', 'S. No.', 'Company ID', 'Unit name', 'GST No', 'GST source', 'Address', 'State', 'City / District', 'Submitted', 'Status'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [head.map(q).join(','), ...sortedApps().map((a, i) => [a.category, i + 1, a.cid, a.unit, a.gst, GSTMatch.srcLabel(a), a.address, a.state, a.district, a.date, a.status].map(q).join(','))];
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `Used-Oil-${$('#cat').value}-applications.csv`.replace(/\s+/g, '-') }).click();
  URL.revokeObjectURL(url);
});
function renderApps() {
  const cat = $('#cat').value;
  const meta = CATS.find((c) => c.section === cat);
  // portal figure cards, one line; status cards filter the table ("…Received (Total)" = all statuses)
  const statuses = [...new Set(LATEST.apps.filter((a) => a.category === cat).map((a) => a.status))];
  const filterOf = (label) => {
    const base = label.replace(/\(.*?\)/g, '').trim().toLowerCase();
    if (/^applications received/.test(base)) return '';
    return statuses.find((st) => st.toLowerCase() === base) ?? (/^(granted|rejected|under process|incomplete)$/.test(base) ? label.replace(/\(.*?\)/g, '').trim() : null);
  };
  const cur = $('#status').value;
  $('#cards').innerHTML = LATEST.cards.filter((c) => c.tab === meta.tab).map((c) => {
    const f = filterOf(c.card), on = f !== null && f === cur;
    return `<div class="col">
      <div class="card card-sm cat-card g-${meta.g} h-100${f !== null ? ' filter-card' : ''}${on ? ' active' : ''}"${f !== null ? ` data-filter="${esc(f)}" role="button" tabindex="0" title="${f ? `Show only ${esc(f)}` : 'Show all statuses'}"` : ''}><div class="card-body">
        <div class="text-secondary small lh-sm mb-1">${esc(c.card)}</div><div class="h2 mb-0 text-nowrap">${esc(c.display)}</div></div></div></div>`;
  }).join('');
  $('#cards').querySelectorAll('.filter-card').forEach((el) => {
    const go = () => {
      const f = el.dataset.filter;
      const sel = $('#status');
      if (f && ![...sel.options].some((o) => o.value === f)) sel.insertAdjacentHTML('beforeend', `<option>${esc(f)}</option>`);
      sel.value = sel.value === f ? '' : f;          // clicking the active card again clears the filter
      renderApps();
    };
    el.onclick = go;
    el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  });
  TT.sync(TS, cat, `${$('#status').value}|${$('#q').value}|${sortKey}|${sortDir}`);
  const base = baseApps(), rows = sortedApps();
  const cols = [['sno', 'S. No.'], ['cid', 'Company ID'], ['unit', 'Unit name'], ['gst', 'GST No'], ['address', 'Address'], ['state', 'State'], ['district', 'City / District'], ['date', 'Submitted'], ['status', 'Status']];
  const arrow = (k) => (k === sortKey ? `<i class="ti ${sortDir > 0 ? 'ti-chevron-up' : 'ti-chevron-down'} ms-1"></i>` : '');
  const t = $('#apptable');
  t.innerHTML = `<thead><tr>${cols.map(([k, h]) => TT.th(k, h, TS, arrow(k), k !== 'sno')).join('')}</tr></thead><tbody></tbody>`;
  const nf = Object.keys(TS.filters).length;
  TT.render(t.tBodies[0], rows, (a, i) => `<tr><td class="text-secondary">${i + 1}</td><td class="font-monospace small text-nowrap">${esc(a.cid || '')}</td><td class="fw-semibold">${esc(a.unit)}</td><td>${GSTMatch.cell(a, esc)}</td><td class="small text-secondary">${esc(a.address)}</td>
      <td>${esc(a.state)}</td><td>${esc(a.district)}</td><td class="text-nowrap">${esc(a.date)}</td><td>${statusBadge(a.status)}</td></tr>`, TS, {
    empty: '<tr><td colspan="9" class="text-center text-secondary py-4">Nothing matches.</td></tr>',
    onProgress: (done, total) => { $('#appcount').textContent = (done < total ? `loading ${done} of ${total}…` : `${rows.length} shown`) + (nf ? ` · ${nf} column filter${nf > 1 ? 's' : ''}` : ''); },
  });
  TT.pager($('#apppager'), rows.length, TS, renderApps);
  t.querySelectorAll('th[data-k] .th-sort').forEach((el) => el.onclick = () => { const k = el.closest('th').dataset.k; sortDir = sortKey === k ? -sortDir : 1; sortKey = k; renderApps(); });
  t.querySelectorAll('.th-filter').forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const k = b.dataset.fk, label = (cols.find(([c]) => c === k) || [])[1] || k;
    TT.openMenu(b, { key: k, label, st: TS, values: TT.values(TT.filterRows(base, TS, valOf, k), k, valOf),
      onApply: renderApps, onSort: (d) => { sortKey = k; sortDir = d; renderApps(); } });
  });
}

// ---------- change log ----------
async function renderLog() {
  const n = +$('#logdays').value, sec = $('#logsec').value;
  const days = INDEX.days.slice(0, n).map((d) => d.date);
  const all = (await Promise.all(days.map(getDay))).flatMap((d) => d.changes || []);
  const rows = all.filter((c) => !sec || c.section === sec).sort((a, b) => b.at.localeCompare(a.at));
  const val = (s) => (STATUS_BADGE[s] ? statusBadge(s) : esc(s));
  $('#logtable').innerHTML = '<thead><tr><th>Detected</th><th>Section</th><th>Change</th><th>Name</th><th>State / Tab</th><th>City</th><th>Old</th><th>New</th></tr></thead><tbody>' +
    (rows.length ? rows.map((c) => `<tr><td class="text-nowrap text-secondary">${istTime(c.at)}</td><td>${esc(c.section)}</td><td>${badge(c.type, TYPE_BADGE(c.type))}</td>
      <td class="fw-semibold">${esc(c.name)}</td><td>${esc(c.state)}</td><td>${esc(c.city)}</td><td class="small">${val(c.old)}</td><td class="small">${val(c.new)}</td></tr>`).join('')
      : '<tr><td colspan="8"><div class="empty py-4"><div class="empty-icon"><i class="ti ti-mood-empty fs-1"></i></div><p class="empty-title">No changes in this period</p></div></td></tr>') + '</tbody>';
  $('#logcount').textContent = `${rows.length} change(s)`;
}

// ---------- "Check portal now" button ----------
const nameOf = (k) => (window.STREAMS?.[k] || {}).label || k;
const portalSummary = (r) => Object.entries(r.portals || {}).filter(([, v]) => v.changes).map(([k, v]) => `${nameOf(k)} ${v.changes}`).join(', ');
const portalErrors = (r) => Object.entries(r.portals || {}).filter(([, v]) => !v.ok).map(([k, v]) => ` ${nameOf(k)} failed: ${v.error}`).join('');
function runMsg(text, cls = '') {
  for (const id of ['#runmsg', '#runmsg-sm']) { $(id).textContent = text; $(id).classList.remove('ok', 'err'); if (cls) $(id).classList.add(cls); }
}
async function waitForDeploy(publishedAt) {               // any stream's index shows the new publish time
  for (let i = 0; i < 40; i++) {                         // up to ~3 minutes
    await new Promise((r) => setTimeout(r, 5000));
    for (const p of Object.values(window.STREAMS || {}).map((s) => (s.dir || 'data/') + 'index.json')) {
      try { const idx = await getJson(`${p}?t=${Date.now()}`); if (idx.updatedAt >= publishedAt) return true; } catch { }
    }
  }
  return false;
}
$('#runbtn').addEventListener('click', async () => {
  const btn = $('#runbtn');
  btn.disabled = true; btn.classList.add('btn-loading');
  runMsg('Checking the CPCB portal… (10–30 s)');
  try {
    const res = await fetch('api/run', { method: 'POST' });
    const r = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!r.ok) throw new Error(r.error || `HTTP ${res.status}`);
    if (!r.published) { runMsg(`Checked all portals ${istClock(r.checkedAt)} – no changes.${portalErrors(r)}`, 'ok'); return; }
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
    [INDEX, LATEST, HIST] = await Promise.all([getJson('data/index.json'), getJson('data/latest.json'), getJson('data/cards-history.json')]);
  } catch (e) {
    $('#updated').textContent = 'no data yet';
    $('#report').innerHTML = `<div class="empty"><p class="empty-title">Data not available yet</p><p class="empty-subtitle text-secondary">${esc(e.message)}</p></div>`;
    return;
  }
  const lr = INDEX.lastRun || {};
  $('#updated').textContent = `Data last changed ${istTime(INDEX.updatedAt)} IST · checked every 30 minutes, 10:00 to 19:00, and at 23:30`;
  if (lr.warnings?.length) { $('#warn').hidden = false; $('#warn').textContent = 'Last refresh warning: ' + lr.warnings.join('; '); }

  $('#day').innerHTML = DayPick.options(INDEX.days);
  $('#day').onchange = renderReport;
  renderReport();

  $('#cat').innerHTML = CATS.map((c) => `<option value="${c.section}">${c.label}</option>`).join('');
  const statuses = [...new Set(LATEST.apps.map((a) => a.status))].filter(Boolean).sort();
  $('#status').innerHTML = '<option value="">All statuses</option>' + statuses.map((s) => `<option>${esc(s)}</option>`).join('');
  for (const id of ['#cat', '#status']) $(id).onchange = renderApps;
  $('#q').oninput = renderApps;
  const P = new URLSearchParams(location.search);            // link from the home page search: ?cat=…&q=…#apps
  if (P.get('cat') && CATS.some((c) => c.section === P.get('cat'))) $('#cat').value = P.get('cat');
  if (P.get('q')) $('#q').value = P.get('q');
  renderApps();
  GSTMatch.fill(LATEST.apps, (a) => a.unit).then((n) => { if (n) renderApps(); });   // GST by name where the portal gives none

  $('#logsec').innerHTML = '<option value="">All sections</option>' + ['Summary', ...CATS.map((c) => c.section), 'Recycler Certificates'].map((s) => `<option>${s}</option>`).join('');
  $('#logdays').onchange = renderLog; $('#logsec').onchange = renderLog;
  show(location.hash.slice(1));
})();
