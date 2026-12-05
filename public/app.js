// CPCB Used Oil EPR – daily changes site. Reads the JSON files written by scripts/update.mjs.
const CATS = [
  { section: 'Producer',          g: 'pro', label: 'Oil Producers',       who: 'Producer' },
  { section: 'Recycler',          g: 're',  label: 'Oil Recyclers',       who: 'Recycler', cert: true },
  { section: 'Collection Agent',  g: 'ca',  label: 'Collection Agents',   who: 'Collection Agent' },
  { section: 'Used Oil Importer', g: 'im',  label: 'Used Oil Importers',  who: 'Importer' },
  { section: 'Collection Agent1', g: 'ca1', label: 'Collection Agent1',   who: 'Collection Agent1' },
];
const CERT_CARDS = ['Certificate Generated', 'Certificate Transferred', 'Certificate Available'];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ddmmyyyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}-${m}-${y}`; };
const istDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts));
const istTime = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));
const inr = (n) => (n == null || isNaN(n) ? '-' : n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const getJson = async (p) => { const r = await fetch(p, { cache: 'no-store' }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };
const dayCache = new Map();
const getDay = async (d) => { if (!dayCache.has(d)) dayCache.set(d, getJson(`data/changes/${d}.json`).catch(() => ({ date: d, runs: [], changes: [] }))); return dayCache.get(d); };

let INDEX, LATEST, HIST;

// ---------- views ----------
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
  for (const v of ['report', 'apps', 'log']) $(`#view-${v}`).hidden = v !== b.dataset.view;
  if (b.dataset.view === 'log') renderLog();
}));

// ---------- daily report ----------
function block(g, title, head, rows, none) {
  const cols = head.length;
  const colgroup = cols === 6 || cols === 5 ? `<colgroup><col class="c-date"><col class="c-name">${'<col>'.repeat(cols - 2)}</colgroup>` : '';
  const body = rows.length
    ? rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')
    : `<tr><td></td><td class="none">${none}</td>${'<td></td>'.repeat(cols - 2)}</tr>`;
  return `<table class="block g-${g}"><caption>${esc(title)}</caption>${colgroup}<thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
}

function certBlock(day) {
  const days = Object.keys(HIST).sort();
  const curDay = days.filter((d) => d <= day).pop();
  const prevDay = days.filter((d) => d < (curDay || day)).pop();
  const v = (d, card) => (d && HIST[d] ? HIST[d][`Recyclers|${card}`] : null);
  const rows = CERT_CARDS.map((card) => {
    const p = v(prevDay, card), c = v(curDay, card);
    const diff = p != null && c != null ? c - p : null;
    const cls = diff > 0 ? 'diffpos' : diff < 0 ? 'diffneg' : '';
    return [`<b>${esc(card)}</b>`, inr(p), inr(c), diff == null ? '-' : `<span class="${cls}">${inr(diff)}</span>`];
  });
  return `<table class="block g-re"><caption>Oil Recyclers - Changes in Certificate</caption><colgroup><col style="width:30%"><col><col><col></colgroup>
    <thead><tr><th>Credit Details</th><th>${prevDay ? ddmmyyyy(prevDay) : 'Previous'}</th><th>${curDay ? ddmmyyyy(curDay) : '-'}</th><th class="diffhead">Diff</th></tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

async function renderReport() {
  const day = $('#day').value;
  if (!day) { $('#report').innerHTML = '<p class="muted">No data yet.</p>'; return; }
  const data = await getDay(day);
  const runs = data.runs || [];
  const base = runs.length && runs.every((r) => r.baseline);
  $('#dayinfo').textContent = runs.length
    ? `${runs.length} refresh${runs.length > 1 ? 'es' : ''} on ${ddmmyyyy(day)} · ${data.changes.length} change(s)` + (base ? ' · first day of tracking: changes are reported from the next day' : '')
    : '';
  const ch = data.changes || [];
  let html = '';
  for (const c of CATS) {
    const mine = ch.filter((x) => x.section === c.section);
    const d = (x) => ddmmyyyy(istDay(x.at));
    const reg = mine.filter((x) => x.type === 'NEW ENTRY').map((x) => [d(x), esc(x.name), esc(x.state), esc(x.city), esc(x.new)]);
    const gr = mine.filter((x) => (x.type === 'NEW ENTRY' || x.type === 'STATUS CHANGED') && x.new === 'Granted').map((x) => [d(x), esc(x.name), esc(x.state), esc(x.city), esc(x.new)]);
    const st = mine.filter((x) => x.type === 'STATUS CHANGED' && x.new !== 'Granted').map((x) => [d(x), esc(x.name), esc(x.state), esc(x.city), esc(x.old), esc(x.new)]);
    if (c.cert) html += certBlock(day);
    html += block(c.g, `${c.label} - New Registration`, ['Date', `${c.who} Names`, 'State', 'City', 'Stage'], reg, 'No New Registration');
    html += block(c.g, `${c.label} - New Granted`, ['Date', `${c.who} Names`, 'State', 'City', 'Stage'], gr, 'No New Granted');
    html += block(c.g, `${c.label} - Stage Changes`, ['Date', `${c.who} Names`, 'State', 'City', 'Previous Stage', 'Current Stage'], st, 'No New Changes');
  }
  $('#report').innerHTML = html;
}

// ---------- applications ----------
let sortKey = 'sno', sortDir = 1;
function renderApps() {
  const cat = $('#cat').value, status = $('#status').value, q = $('#q').value.trim().toLowerCase();
  const tab = { 'Producer': 'Producers', 'Recycler': 'Recyclers', 'Collection Agent': 'Collection Agents', 'Used Oil Importer': 'Used Oil Importer', 'Collection Agent1': 'Collection Agent1' }[cat];
  $('#cards').innerHTML = LATEST.cards.filter((c) => c.tab === tab).map((c) => `<div class="card"><span class="muted">${esc(c.card)}</span><b>${esc(c.display)}</b></div>`).join('');
  let rows = LATEST.apps.filter((a) => a.category === cat && (!status || a.status === status) &&
    (!q || `${a.unit} ${a.address} ${a.state} ${a.district}`.toLowerCase().includes(q)));
  const val = (a) => (sortKey === 'date' ? a.date.split('-').reverse().join('') : a[sortKey] ?? '');
  rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sortDir);
  const cols = [['sno', 'S. No.'], ['unit', 'Unit Name'], ['address', 'Address'], ['state', 'State'], ['district', 'City / District'], ['date', 'Submitted'], ['status', 'Status']];
  $('#apptable').innerHTML = `<thead><tr>${cols.map(([k, h]) => `<th data-k="${k}">${h}${k === sortKey ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>` +
    rows.map((a) => `<tr><td>${a.sno ?? ''}</td><td>${esc(a.unit)}</td><td>${esc(a.address)}</td><td>${esc(a.state)}</td><td>${esc(a.district)}</td><td>${esc(a.date)}</td><td><span class="pill s-${esc(a.status.split(' ')[0])}">${esc(a.status)}</span></td></tr>`).join('') + '</tbody>';
  $('#apptable').querySelectorAll('th').forEach((th) => th.onclick = () => { sortDir = sortKey === th.dataset.k ? -sortDir : 1; sortKey = th.dataset.k; renderApps(); });
  $('#appcount').textContent = `${rows.length} shown`;
}

// ---------- change log ----------
async function renderLog() {
  const n = +$('#logdays').value, sec = $('#logsec').value;
  const days = INDEX.days.slice(0, n).map((d) => d.date);
  const all = (await Promise.all(days.map(getDay))).flatMap((d) => d.changes || []);
  const rows = all.filter((c) => !sec || c.section === sec).sort((a, b) => b.at.localeCompare(a.at));
  $('#logtable').innerHTML = '<thead><tr><th>Detected</th><th>Section</th><th>Change</th><th>Name</th><th>State / Tab</th><th>City</th><th>Old</th><th>New</th></tr></thead><tbody>' +
    (rows.length ? rows.map((c) => `<tr><td>${istTime(c.at)}</td><td>${esc(c.section)}</td><td><span class="pill t-${esc(c.type.split(' ')[0])}">${esc(c.type)}</span></td><td>${esc(c.name)}</td><td>${esc(c.state)}</td><td>${esc(c.city)}</td><td>${esc(c.old)}</td><td>${esc(c.new)}</td></tr>`).join('')
      : '<tr><td colspan="8" class="muted">No changes in this period.</td></tr>') + '</tbody>';
  $('#logcount').textContent = `${rows.length} change(s)`;
}

// ---------- "Check portal now" button ----------
const istClock = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(ts));
function runMsg(text, cls = '') { $('#runmsg').textContent = text; $('#runmsg').className = cls ? `muted ${cls}` : 'muted'; }
async function waitForDeploy(checkedAt) {
  for (let i = 0; i < 40; i++) {                         // up to ~3 minutes
    await new Promise((r) => setTimeout(r, 5000));
    try { const idx = await getJson(`data/index.json?t=${Date.now()}`); if (idx.updatedAt >= checkedAt) return true; } catch { }
  }
  return false;
}
$('#runbtn').addEventListener('click', async () => {
  const btn = $('#runbtn');
  btn.disabled = true;
  runMsg('Checking the CPCB portal… (about 10–30 seconds)');
  try {
    const res = await fetch('api/run', { method: 'POST' });
    const r = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!r.ok) throw new Error(r.error || `HTTP ${res.status}`);
    if (!r.published) { runMsg(`Checked at ${istClock(r.checkedAt)} – no changes since the last update.`, 'ok'); return; }
    runMsg(`${r.changes} change(s) found at ${istClock(r.checkedAt)}. Publishing… the page reloads in about a minute.`, 'ok');
    if (await waitForDeploy(r.checkedAt)) location.reload();
    else runMsg(`${r.changes} change(s) saved. The site is still updating – reload in a minute.`, 'ok');
  } catch (e) {
    runMsg(`Check failed: ${e.message}`, 'err');
  } finally {
    btn.disabled = false;
  }
});

// ---------- start ----------
(async function init() {
  try {
    [INDEX, LATEST, HIST] = await Promise.all([getJson('data/index.json'), getJson('data/latest.json'), getJson('data/cards-history.json')]);
  } catch (e) {
    $('#updated').textContent = 'no data yet';
    $('#report').innerHTML = `<p class="muted">Data not available yet (${esc(e.message)}).</p>`;
    return;
  }
  const lr = INDEX.lastRun || {};
  $('#updated').textContent = `data last changed ${istTime(INDEX.updatedAt)} IST · checked hourly`;
  if (lr.warnings?.length) { $('#warn').hidden = false; $('#warn').textContent = 'Last refresh warning: ' + lr.warnings.join('; '); }

  $('#day').innerHTML = INDEX.days.map((d) => `<option value="${d.date}">${ddmmyyyy(d.date)}${d.count ? ` (${d.count})` : ''}</option>`).join('');
  $('#day').onchange = renderReport;
  renderReport();

  $('#cat').innerHTML = CATS.map((c) => `<option>${c.section}</option>`).join('');
  const statuses = [...new Set(LATEST.apps.map((a) => a.status))].filter(Boolean).sort();
  $('#status').innerHTML = '<option value="">All</option>' + statuses.map((s) => `<option>${esc(s)}</option>`).join('');
  for (const id of ['#cat', '#status']) $(id).onchange = renderApps;
  $('#q').oninput = renderApps;
  renderApps();

  $('#logsec').innerHTML = '<option value="">All</option>' + ['Summary', ...CATS.map((c) => c.section), 'Recycler Certificates'].map((s) => `<option>${s}</option>`).join('');
  $('#logdays').onchange = renderLog; $('#logsec').onchange = renderLog;
})();
