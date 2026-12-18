// CPCB EPR tracker – page for one waste stream (stream.html?s=<id>), driven by streams-config.js.
// Reads data/<stream>/*.json written by scripts/stream-core.mjs. UI built with Tabler (https://github.com/tabler/tabler).
const SID = new URLSearchParams(location.search).get('s') || 'battery';
const CFG = window.STREAMS[SID] || window.STREAMS.battery;
const D = CFG.dir;
const GROUPS = ['pro', 're', 'ca', 'im', 'ca1'];
const ICONS = ['ti-building-factory', 'ti-recycle', 'ti-truck', 'ti-ship', 'ti-tool', 'ti-building-store'];
const STATUS_BADGE = (s) => (/grant|issued|approved|registered|active|valid/i.test(s) ? 'bg-green-lt' : /reject|cancel|revok|suspend|expired/i.test(s) ? 'bg-red-lt'
  : /incomplete|pending at applicant|clarif|deficien|return/i.test(s) ? 'bg-orange-lt' : 'bg-blue-lt');
const TYPE_BADGE = (t) => (t.startsWith('NEW') ? 'bg-green-lt' : t === 'REMOVED' ? 'bg-red-lt' : 'bg-yellow-lt');

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ddmmyyyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}-${m}-${y}`; };
const istTime = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));
const istClock = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(ts));
const fmt = (n, dec = 3) => (n == null || isNaN(n) ? '–' : n.toLocaleString('en-IN', { maximumFractionDigits: dec }));
const badge = (text, cls) => `<span class="badge ${cls}">${esc(text)}</span>`;
const statusBadge = (s) => (s ? badge(s, STATUS_BADGE(s)) : '');
const diffCell = (p, c, dec) => {
  if (p == null || c == null) return '';
  const d = Math.round((c - p) * 1000) / 1000;
  return d ? `<span class="${d > 0 ? 'diffpos' : 'diffneg'}">${d > 0 ? '+' : ''}${fmt(d, dec)}</span>` : '';
};
const ymd = (dmy) => (dmy || '').split('-').reverse().join('');
const getJson = async (p) => { const r = await fetch(p, { cache: 'no-store' }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };
const dayCache = new Map();
const getDay = async (d) => { if (!dayCache.has(d)) dayCache.set(d, getJson(`${D}changes/${d}.json`).catch(() => ({ date: d, runs: [], changes: [] }))); return dayCache.get(d); };

let INDEX, LATEST, HIST, CATS, TABLES, HAS;

// ---------- page chrome ----------
document.title = `CPCB EPR Tracker – ${CFG.label}`;
document.querySelectorAll('.stream-name').forEach((e) => { e.textContent = CFG.label; });
$('#brand-icon').className = `ti ${CFG.icon}`;
if (CFG.portal) { $('#portal-link').href = CFG.portal; $('#portal-link').textContent = CFG.portalName || `CPCB ${CFG.label} EPR portal`; }

function show(view) {
  if (!['report', 'apps', 'log'].includes(view)) view = 'report';
  document.querySelectorAll('[data-view]').forEach((li) => li.classList.toggle('active', li.dataset.view === view));
  for (const v of ['report', 'apps', 'log']) $(`#view-${v}`).hidden = v !== view;
  if (view === 'log' && INDEX) renderLog();
  scrollTo(0, 0);
}
window.addEventListener('hashchange', () => show(location.hash.slice(1)));

function setThemeIcon() { $('#theme').innerHTML = `<i class="ti ${document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'ti-sun' : 'ti-moon'}"></i>`; }
$('#theme').addEventListener('click', () => {
  const t = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-bs-theme', t); localStorage.setItem('theme', t); setThemeIcon();
});
setThemeIcon();

// ---------- helpers on the data ----------
function histDays(day) {
  const days = Object.keys(HIST).sort();
  const curDay = days.filter((d) => d <= day).pop();
  const prevDay = days.filter((d) => d < (curDay || day)).pop();
  return { curDay, prevDay, v: (d, k) => (d && HIST[d] ? HIST[d][k] ?? null : null) };
}
function deriveCategories() {
  const seen = [...new Set(LATEST.regs.map((r) => r.category))];
  const conf = CFG.categories || [];
  const list = conf.filter((c) => seen.includes(c.section) || !seen.length);
  seen.filter((s) => !list.some((c) => c.section === s)).forEach((s) => list.push({ section: s, label: s }));
  return list.map((c, i) => ({ icon: ICONS[i % ICONS.length], g: GROUPS[i % GROUPS.length], ...c }));
}
function deriveTables() {                                  // [{name, rows:[...], cols:[...]}] in snapshot order
  const map = new Map();
  for (const m of LATEST.metrics) {
    if (!map.has(m.table)) map.set(m.table, { name: m.table, rows: [], cols: [] });
    const t = map.get(m.table);
    if (!t.rows.includes(m.row)) t.rows.push(m.row);
    if (!t.cols.includes(m.col)) t.cols.push(m.col);
  }
  return [...map.values()];
}

// ---------- daily report ----------
function subTable(icon, title, head, rows, none, extraClass = '', showCount = true) {
  const body = rows.length
    ? rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${head.length}" class="none">${none}</td></tr>`;
  return `<div class="mb-3">
    <div class="sub-title"><i class="ti ${icon}"></i>${esc(title)} ${showCount && rows.length ? badge(rows.length, 'bg-primary text-white') : ''}</div>
    <div class="table-responsive"><table class="table table-sm table-bordered rep ${extraClass}">
      <thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></div>`;
}

function tableCard(t, day, i) {
  const { curDay, prevDay, v } = histDays(day);
  const intOnly = t.rows.every((r) => t.cols.every((c) => { const x = v(curDay, `${t.name}|${r}|${c}`); return x == null || Number.isInteger(x); }));
  const dec = intOnly ? 0 : 3;
  const rows = t.rows.map((r) => [`<span class="fw-semibold">${esc(r)}</span>`, ...t.cols.map((c) => {
    const k = `${t.name}|${r}|${c}`, cur = v(curDay, k);
    const disp = cur == null ? esc((LATEST.metrics.find((m) => m.table === t.name && m.row === r && m.col === c) || {}).display ?? '–') : fmt(cur, dec);
    const dc = prevDay ? diffCell(v(prevDay, k), cur, dec) : '';
    return `${disp}${dc ? (t.cols.length > 3 ? `<br><small>${dc}</small>` : ` <small class="ms-1">${dc}</small>`) : ''}`;
  })]);
  return `<div class="card cat-card g-${GROUPS[(i + 1) % GROUPS.length]} mb-3">
    <div class="card-header"><h3 class="card-title d-flex align-items-center gap-2"><i class="ti ti-table cat-icon fs-2"></i>${esc(t.name)}</h3>
      <div class="card-actions small text-secondary">${curDay ? ddmmyyyy(curDay) : ''}${prevDay ? ` vs ${ddmmyyyy(prevDay)}` : ''}</div></div>
    <div class="card-body pb-0">${subTable('ti-list-numbers', prevDay ? 'Current value (change vs previous day)' : 'Current value', ['', ...t.cols], rows, '', 'num-right', false)}</div></div>`;
}

let STAT = {};
function renderStats(ch, day, tag = 'today') {
  STAT = { ch, day, tag };
  const { curDay, v } = histDays(day);
  const sm = CFG.summary;
  $('#stats').innerHTML = CATS.map((c, i) => {
    const n = ch.filter((x) => x.section === c.section).length;
    const regs = LATEST.regs.filter((r) => r.category === c.section);
    let main, mainLabel, sub;
    const sv = (col) => (sm ? v(curDay, `${sm.table}|${c.section}|${col}`) : null);
    if (sm && sv(sm.main) != null) {
      main = sv(sm.main); mainLabel = sm.mainLabel || sm.main.toLowerCase();
      sub = sm.sub.map((col) => `${fmt(sv(col), 0)} ${col.toLowerCase()}`).join(' · ');
    } else {
      main = regs.length; mainLabel = HAS.status ? 'listed' : 'registered';
      if (HAS.status) {
        const by = {}; regs.forEach((r) => { by[r.status || '–'] = (by[r.status || '–'] || 0) + 1; });
        sub = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, k]) => `${fmt(k, 0)} ${s.toLowerCase()}`).join(' · ');
      } else sub = '';
    }
    return `<div class="col-12 col-sm-6 col-lg">
      <div class="card card-sm g-${c.g} cat-card h-100" data-i="${i}"><div class="card-body">
        <div class="d-flex align-items-center mb-1"><i class="ti ${c.icon} cat-icon fs-2 me-2"></i><span class="text-secondary small">${esc(c.label)} – ${esc(mainLabel)}</span>
          <span class="ms-auto">${n ? badge(`${n} ${tag}`, 'bg-red text-white') : badge('no change', 'bg-secondary-lt')}</span></div>
        <div class="h1 mb-0">${fmt(main, 0)}</div>
        <div class="small text-secondary">${sub}</div>
      </div></div></div>`;
  }).join('');
  Popup.bind($('#stats'), '.cat-card', (el) => catPopup(CATS[+el.dataset.i]));
}

// pop-up for a category card: figures, the day's changes, status and state breakdown
function catPopup(c) {
  const { ch, day, tag } = STAT;
  const { curDay, prevDay, v } = histDays(day);
  const regs = LATEST.regs.filter((r) => r.category === c.section);
  const mine = ch.filter((x) => x.section === c.section);
  const sm = CFG.summary;
  let html = '';
  if (sm) {
    const cols = (TABLES.find((t) => t.name === sm.table) || {}).cols || [sm.main, ...sm.sub];
    const kp = cols.map((col) => {
      const cur = v(curDay, `${sm.table}|${c.section}|${col}`), prev = v(prevDay, `${sm.table}|${c.section}|${col}`);
      if (cur == null) return '';
      const d = prev == null ? null : Math.round((cur - prev) * 1000) / 1000;
      return `<div class="pop-kpi"><div class="v">${fmt(cur, 0)}${d ? ` <span class="small ${d > 0 ? 'text-green' : 'text-red'}">${d > 0 ? '+' : ''}${fmt(d, 0)}</span>` : ''}</div><div class="l">${esc(col)}</div></div>`;
    }).join('');
    if (kp) html += `<div class="pop-sec">Portal figures ${curDay ? `on ${ddmmyyyy(curDay)}` : ''}${prevDay ? ` (change vs ${ddmmyyyy(prevDay)})` : ''}</div><div class="pop-kpis">${kp}</div>`;
  }
  html += `<div class="pop-kpis"><div class="pop-kpi"><div class="v">${fmt(regs.length, 0)}</div><div class="l">companies listed</div></div>
    <div class="pop-kpi"><div class="v">${fmt(regs.filter((r) => r.gst).length, 0)}</div><div class="l">with GST number</div></div>
    <div class="pop-kpi"><div class="v">${fmt(mine.length, 0)}</div><div class="l">change(s) ${esc(tag)}</div></div></div>`;
  html += `<div class="pop-sec">Changes on ${ddmmyyyy(day)}</div>`;
  html += mine.length
    ? `<div class="table-responsive mb-3"><table class="table table-sm pop-table"><thead><tr><th>Change</th><th>Name</th><th>State</th><th>Details</th></tr></thead><tbody>${mine.slice(0, 100).map((x) =>
      `<tr><td>${badge(x.type, TYPE_BADGE(x.type))}</td><td>${esc(x.name)}</td><td>${esc(x.state)}</td><td class="small">${x.type === 'STATUS CHANGED' ? `${statusBadge(x.oldStatus)} → ${statusBadge(x.status)}` : x.status ? statusBadge(x.status) : esc(x.new || x.old || '')}</td></tr>`).join('')}</tbody></table></div>`
      + (mine.length > 100 ? `<div class="small text-secondary mb-3">First 100 of ${mine.length}; the full list is in the daily report below.</div>` : '')
    : '<div class="text-secondary small mb-3">No changes in this list on this day.</div>';
  if (HAS.status) html += Popup.breakdown('By status', Popup.countBy(regs, (r) => r.status).map(([k, n]) => [statusBadge(k), n]), regs.length);
  html += Popup.breakdown('By state', Popup.countBy(regs, (r) => r.state).map(([k, n]) => [esc(k), n]), regs.length, 10);
  return {
    title: `<i class="ti ${c.icon} me-2"></i>${esc(CFG.label)} – ${esc(c.label)}`, html,
    actions: [{ label: 'See all in Registrations', icon: 'ti-list-search', onClick: () => { $('#cat').value = c.section; fillStates(); $('#state').value = ''; $('#q').value = ''; renderApps(); location.hash = 'apps'; } }],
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
    + (base ? ' · first day of tracking: changes are reported from the next update' : '');
  renderStats(ch, day, R.single ? (day === DayPick.today() ? 'today' : 'that day') : 'in period');

  const summaryTable = CFG.summary && TABLES.find((t) => t.name === CFG.summary.table);
  let html = summaryTable ? tableCard(summaryTable, day, 0) : '';
  const dateOf = (x) => esc((x.new.match(/(?:Issued|Submitted|Received) ([^|]+)/) || [])[1]?.trim() || '');
  for (const c of CATS) {
    const mine = ch.filter((x) => x.section === c.section);
    const added = mine.filter((x) => x.type === 'NEW REGISTRATION' || x.type === 'NEW ENTRY');
    const st = mine.filter((x) => x.type === 'STATUS CHANGED');
    const other = mine.filter((x) => !added.includes(x) && !st.includes(x));
    const addHead = ['Name', 'State', ...(HAS.district ? ['District'] : []), ...(HAS.status ? ['Status'] : []), 'Date'];
    const addRows = added.map((x) => [esc(x.name), esc(x.state), ...(HAS.district ? [esc(x.city)] : []), ...(HAS.status ? [statusBadge(x.status)] : []), dateOf(x)]);
    html += `<div class="card cat-card g-${c.g} mb-3">
      <div class="card-header"><h3 class="card-title d-flex align-items-center gap-2"><i class="ti ${c.icon} cat-icon fs-2"></i>${esc(c.label)}</h3>
        <div class="card-actions">${mine.length ? badge(`${mine.length} change(s)`, 'bg-red-lt') : badge('No changes', 'bg-secondary-lt')}</div></div>
      <div class="card-body pb-0">
        ${subTable('ti-circle-plus', HAS.status ? 'New entries' : 'New registration issued', addHead, addRows, HAS.status ? 'No new entries' : 'No new registration issued')}
        ${HAS.status ? subTable('ti-arrows-exchange', 'Status changes', ['Name', 'State', 'Previous status', 'Current status'], st.map((x) => [esc(x.name), esc(x.state), statusBadge(x.oldStatus), statusBadge(x.status)]), 'No status changes') : ''}
        ${other.length ? subTable('ti-alert-triangle', 'Removed / details changed', ['Change', 'Name', 'State', 'Before', 'Now'], other.map((x) => [badge(x.type, TYPE_BADGE(x.type)), esc(x.name), esc(x.state), esc(x.old), esc(x.new)]), '') : ''}
      </div></div>`;
  }
  TABLES.filter((t) => t !== summaryTable).forEach((t, i) => { html += tableCard(t, day, i + 1); });
  $('#report').innerHTML = html;
}

// ---------- registrations ----------
let sortKey = 'date', sortDir = -1;
const TS = TT.state();                         // column filters + page size of the Registrations table
const valOf = (r, k) => r[k];
// rows of the chosen category that match the state select and the search box
function baseApps() {
  const cat = $('#cat').value, st = $('#state').value, q = $('#q').value.trim().toLowerCase();
  return LATEST.regs.filter((a) => a.category === cat && (!st || a.state === st) &&
    (!q || `${a.name} ${a.address || ''} ${a.state} ${a.district || ''} ${a.status || ''} ${a.gst || ''} ${a.cid || ''}`.toLowerCase().includes(q)));
}
const filteredApps = () => TT.filterRows(baseApps(), TS, valOf);   // + Excel-style column filters
// filtered rows in the table's current order (S. No. is the position in this list)
function sortedApps() {
  const rows = filteredApps();
  const val = (a) => (sortKey === 'date' ? ymd(a.date) : String(a[sortKey] ?? '').toLowerCase());
  return rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sortDir);
}
function renderApps() {
  TT.sync(TS, $('#cat').value, `${$('#state').value}|${$('#q').value}|${sortKey}|${sortDir}`);
  const base = baseApps(), rows = sortedApps();
  const has = (k) => base.some((r) => r[k]);
  const cols = [...(has('cid') ? [['cid', 'Company ID']] : []), ['name', 'Name'], ...(has('gst') ? [['gst', 'GST No']] : []), ...(has('address') ? [['address', 'Address']] : []), ['state', 'State'], ...(has('district') ? [['district', 'District']] : []),
    ...(has('date') ? [['date', 'Date']] : []), ...(has('status') ? [['status', 'Status']] : []), ...(has('info') ? [['info', 'Details']] : [])];
  const arrow = (k) => (k === sortKey ? `<i class="ti ${sortDir > 0 ? 'ti-chevron-up' : 'ti-chevron-down'} ms-1"></i>` : '');
  const cell = (a, k) => (k === 'status' ? statusBadge(a.status) : k === 'name' ? `<span class="fw-semibold">${esc(a.name)}</span>`
    : k === 'gst' ? GSTMatch.cell(a, esc) : k === 'cid' ? `<span class="font-monospace small text-nowrap">${esc(a.cid)}</span>` : k === 'address' ? `<span class="small text-secondary">${esc(a.address)}</span>` : k === 'date' ? `<span class="text-nowrap">${esc(a.date)}</span>` : esc(a[k]));
  const t = $('#apptable');
  t.innerHTML = `<thead><tr><th>S. No.</th>${cols.map(([k, h]) => TT.th(k, h, TS, arrow(k))).join('')}</tr></thead><tbody></tbody>`;
  const nf = Object.keys(TS.filters).length;
  TT.render(t.tBodies[0], rows, (a, i) => `<tr><td class="text-secondary">${i + 1}</td>${cols.map(([k]) => `<td>${cell(a, k)}</td>`).join('')}</tr>`, TS, {
    empty: `<tr><td colspan="${cols.length + 1}" class="text-center text-secondary py-4">Nothing matches.</td></tr>`,
    onProgress: (done, total) => { $('#appcount').textContent = (done < total ? `loading ${fmt(done, 0)} of ${fmt(total, 0)}…` : `${fmt(rows.length, 0)} shown`) + (nf ? ` · ${nf} column filter${nf > 1 ? 's' : ''}` : ''); },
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
// Excel download of everything the filters match (not just the first 1,000 shown)
$('#appcsv')?.addEventListener('click', () => {
  const rows = sortedApps();
  const keys = [['cid', 'Company ID'], ['name', 'Name'], ['gst', 'GST No'], ['address', 'Address'], ['state', 'State'], ['district', 'District'], ['date', 'Date'], ['status', 'Status'], ['info', 'Details']]
    .filter(([k]) => rows.some((r) => r[k]));
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const src = keys.some(([k]) => k === 'gst');
  const lines = [['S. No.', 'Category', ...keys.map(([, h]) => h), ...(src ? ['GST source'] : [])].map(q).join(','),
    ...rows.map((r, i) => [i + 1, r.category, ...keys.map(([k]) => r[k]), ...(src ? [GSTMatch.srcLabel(r)] : [])].map(q).join(','))];
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `${CFG.label}-${$('#cat').value}-registrations.csv`.replace(/\s+/g, '-') }).click();
  URL.revokeObjectURL(url);
});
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
      : '<tr><td colspan="7"><div class="empty py-4"><div class="empty-icon"><i class="ti ti-mood-empty fs-1"></i></div><p class="empty-title">No changes in this period</p><p class="empty-subtitle text-secondary">Changes appear from the update after tracking started.</p></div></td></tr>') + '</tbody>';
  $('#logcount').textContent = `${rows.length} change(s)`;
}

// ---------- "Check portal now" button (checks every portal) ----------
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
  runMsg('Checking every CPCB EPR portal… (up to a minute)');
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

// ---------- start ----------
(async function init() {
  try {
    [INDEX, LATEST, HIST] = await Promise.all([getJson(`${D}index.json`), getJson(`${D}latest.json`), getJson(`${D}cards-history.json`)]);
  } catch (e) {
    $('#updated').textContent = 'no data yet';
    $('#report').innerHTML = `<div class="empty"><p class="empty-title">Data not available yet</p><p class="empty-subtitle text-secondary">The first check of this portal has not been published yet (${esc(e.message)}).</p></div>`;
    return;
  }
  CATS = deriveCategories();
  TABLES = deriveTables();
  HAS = { status: LATEST.regs.some((r) => r.status), district: LATEST.regs.some((r) => r.district) };
  const lr = INDEX.lastRun || {};
  $('#updated').textContent = `Data last changed ${istTime(INDEX.updatedAt)} IST · checked every 30 minutes, 10:00 to 19:00, and at 23:30`;
  if (lr.warnings?.length) { $('#warn').hidden = false; $('#warn').textContent = 'Last refresh warning: ' + lr.warnings.join('; '); }

  $('#day').innerHTML = DayPick.options(INDEX.days);
  $('#day').onchange = renderReport;
  renderReport();

  $('#cat').innerHTML = CATS.map((c) => `<option value="${esc(c.section)}">${esc(c.label)}</option>`).join('');
  $('#cat').onchange = () => { fillStates(); renderApps(); };
  $('#state').onchange = renderApps;
  $('#q').oninput = renderApps;
  const P = new URLSearchParams(location.search);            // link from the home page search: &cat=…&q=…#apps
  if (P.get('cat') && CATS.some((c) => c.section === P.get('cat'))) $('#cat').value = P.get('cat');
  if (P.get('q')) $('#q').value = P.get('q');
  fillStates(); renderApps();
  GSTMatch.fill(LATEST.regs).then((n) => { if (n) renderApps(); });   // GST by name for rows the portal gives none

  $('#logsec').innerHTML = '<option value="">All sections</option>' + ['Dashboard', ...CATS.map((c) => c.section)].map((s) => `<option>${esc(s)}</option>`).join('');
  $('#logdays').onchange = renderLog; $('#logsec').onchange = renderLog;
  show(location.hash.slice(1));
})();
