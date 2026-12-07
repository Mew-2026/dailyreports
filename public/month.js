// Monthly report: applications received and certificates issued in a period (from the dates the portals publish),
// plus the changes this site recorded in that period. Reads each stream's latest.json and changes/<day>.json.
const S = window.STREAMS;
const DATED = ['usedOil', 'battery', 'tyre', 'elv', 'ewaste'];    // Plastic lists carry no dates
const CERT_DEFAULT = { battery: true, tyre: true };               // rows without a date label: certificate date
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dirOf = (id) => S[id].dir || 'data/';
const getJson = async (p) => { const r = await fetch(p, { cache: 'no-store' }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };
const ymd = (d) => { const m = String(d || '').match(/^(\d{2})-(\d{2})-(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const dmy = (iso) => iso.split('-').reverse().join('-');
const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const catLabel = (id, sec) => (S[id].categories || []).find((c) => c.section === sec)?.label || sec;
const EV_LABEL = { Received: 'Application received', Certificate: 'Certificate issued' };

let ROWS = [], P = null;   // P = { from, to, label }

function periods() {
  const today = istToday(), out = [{ v: 'last30', label: 'Last 30 days', from: addDays(today, -29), to: today }];
  const [y, m] = today.split('-').map(Number);
  for (let i = 0; i < 13; i++) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1)), yy = d.getUTCFullYear(), mm = d.getUTCMonth();
    const from = `${yy}-${String(mm + 1).padStart(2, '0')}-01`, end = new Date(Date.UTC(yy, mm + 1, 0)).toISOString().slice(0, 10);
    out.push({ v: from.slice(0, 7), label: `${MONTHS[mm]} ${yy}${i === 0 ? ' (so far)' : ''}`, from, to: end < today ? end : today });
  }
  return out;
}

async function load() {
  const lists = await Promise.all(DATED.map((id) => getJson(`${dirOf(id)}latest.json`).then((j) => ({ id, j })).catch(() => ({ id, j: null }))));
  for (const { id, j } of lists) {
    if (!j) continue;
    for (const r of j.regs || j.apps || []) {
      let date = r.date, ev = '';
      if (r.dateLabel) ev = 'Received';
      else if (id === 'usedOil') ev = 'Received';
      else if (CERT_DEFAULT[id]) ev = 'Certificate';
      if (!ymd(date) && r.received) { date = r.received; ev = 'Received'; }
      const iso = ymd(date);
      if (!iso || !ev) continue;
      ROWS.push({ stream: id, category: r.category, cat: catLabel(id, r.category), cid: r.cid || '', name: r.name || r.unit, gst: r.gst || '',
        address: r.address || '', state: r.state || '', status: r.status || '', date, iso, ev });
    }
  }
}

function inPeriod() { return ROWS.filter((r) => r.iso >= P.from && r.iso <= P.to); }
function filtered() {
  const st = $('#fstream').value, ev = $('#fev').value, state = $('#fstate').value, q = $('#q').value.trim().toLowerCase();
  return inPeriod().filter((r) => (!st || r.stream === st) && (!ev || r.ev === ev) && (!state || r.state === state)
    && (!q || `${r.name} ${r.cid} ${r.gst} ${r.state} ${r.cat} ${r.status}`.toLowerCase().includes(q)))
    .sort((a, b) => b.iso.localeCompare(a.iso) || a.name.localeCompare(b.name));
}

function renderSummary() {
  const rows = inPeriod();
  $('#ptitle').textContent = `${P.label} (${dmy(P.from)} to ${dmy(P.to)})`;
  const n = (id, ev) => rows.filter((r) => r.stream === id && r.ev === ev).length;
  $('#stats').innerHTML = DATED.map((id) => {
    const rec = n(id, 'Received'), cert = n(id, 'Certificate');
    const hasRec = ROWS.some((r) => r.stream === id && r.ev === 'Received'), hasCert = ROWS.some((r) => r.stream === id && r.ev === 'Certificate');
    return `<div class="col-6 col-lg"><div class="card card-sm h-100"><div class="card-body">
      <div class="d-flex align-items-center mb-1"><i class="ti ${S[id].icon} me-2 text-secondary"></i><span class="fw-semibold">${esc(S[id].label)}</span></div>
      ${hasRec ? `<div class="h2 mb-0">${rec}</div><div class="small text-secondary">applications received</div>` : '<div class="small text-secondary">received dates not published</div>'}
      ${hasCert ? `<div class="mt-1"><span class="fw-semibold">${cert}</span> <span class="small text-secondary">certificates issued</span></div>` : ''}
    </div></div></div>`;
  }).join('');
  // by category
  const cats = [];
  for (const id of DATED) for (const c of [...new Set(ROWS.filter((r) => r.stream === id).map((r) => r.category))]) cats.push([id, c]);
  const body = cats.map(([id, c]) => {
    const rr = rows.filter((r) => r.stream === id && r.category === c);
    const rec = rr.filter((r) => r.ev === 'Received').length, cert = rr.filter((r) => r.ev === 'Certificate').length;
    const states = Object.entries(rr.reduce((m, r) => ((m[r.state] = (m[r.state] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, k]) => `${esc(s || '–')} ${k}`).join(', ');
    return `<tr><td>${esc(S[id].label)}</td><td class="fw-semibold">${esc(catLabel(id, c))}</td><td class="text-end">${rec || '<span class="text-secondary">0</span>'}</td>
      <td class="text-end">${cert || '<span class="text-secondary">0</span>'}</td><td class="small text-secondary">${states}</td></tr>`;
  }).join('');
  $('#cattable').innerHTML = '<thead><tr><th>Stream</th><th>Category</th><th class="text-end">Applications received</th><th class="text-end">Certificates issued</th><th>Top states</th></tr></thead><tbody>'
    + body + '</tbody>';
  $('#catnote').textContent = 'Plastic: no dates on the portal - see tracked changes';
}

function renderTable() {
  const rows = filtered(), shown = rows.slice(0, 1000);
  $('#table').innerHTML = '<thead><tr><th>S. No.</th><th>Company ID</th><th>Stream</th><th>Category</th><th>Name</th><th>GST No</th><th>State</th><th>Event</th><th>Date</th><th>Status</th></tr></thead><tbody>'
    + (shown.length ? shown.map((r, i) => `<tr><td class="text-secondary">${i + 1}</td><td class="font-monospace small text-nowrap">${esc(r.cid)}</td>
      <td>${esc(S[r.stream].label)}</td><td>${esc(r.cat)}</td><td class="fw-semibold">${esc(r.name)}</td><td>${GSTMatch.cell(r, esc)}</td><td>${esc(r.state)}</td>
      <td><span class="badge ${r.ev === 'Certificate' ? 'bg-green-lt' : 'bg-blue-lt'}">${EV_LABEL[r.ev]}</span></td><td class="text-nowrap">${esc(r.date)}</td><td class="small">${esc(r.status)}</td></tr>`).join('')
      : '<tr><td colspan="10" class="text-center text-secondary py-4">Nothing in this period matches.</td></tr>') + '</tbody>';
  $('#count').textContent = rows.length > shown.length ? `${rows.length} found · first ${shown.length} shown` : `${rows.length} shown`;
}

function fillFilters() {
  $('#fstream').innerHTML = '<option value="">All streams</option>' + DATED.map((id) => `<option value="${id}">${esc(S[id].label)}</option>`).join('');
  const states = [...new Set(ROWS.map((r) => r.state).filter(Boolean))].sort();
  $('#fstate').innerHTML = '<option value="">All states</option>' + states.map((s) => `<option>${esc(s)}</option>`).join('');
}

$('#csv').addEventListener('click', () => {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['S. No.', 'Company ID', 'Stream', 'Category', 'Name', 'GST No', 'GST source', 'State', 'Event', 'Date', 'Status'];
  const lines = [head.map(q).join(','), ...filtered().map((r, i) => [i + 1, r.cid, S[r.stream].label, r.cat, r.name, r.gst, GSTMatch.srcLabel(r), r.state, EV_LABEL[r.ev], r.date, r.status].map(q).join(','))];
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `EPR-monthly-report-${P.from}-to-${P.to}.csv` }).click();
  URL.revokeObjectURL(url);
});

// changes this site recorded (hourly) in the period, per stream and type
async function renderTracked() {
  const ids = Object.keys(S).filter((id) => !S[id].page);
  const per = await Promise.all(ids.map(async (id) => {
    const idx = await getJson(`${dirOf(id)}index.json`).catch(() => null);
    if (!idx) return { id, first: null, counts: {} };
    const days = idx.days.map((d) => d.date), first = days.length ? days[days.length - 1] : null;
    const inP = days.filter((d) => d >= P.from && d <= P.to);
    const files = await Promise.all(inP.map((d) => getJson(`${dirOf(id)}changes/${d}.json`).catch(() => ({ changes: [] }))));
    const counts = {};
    for (const f of files) for (const c of f.changes || []) counts[c.type] = (counts[c.type] || 0) + 1;
    return { id, first, counts };
  }));
  const types = [...new Set(per.flatMap((p) => Object.keys(p.counts)))].sort();
  const first = per.map((p) => p.first).filter(Boolean).sort()[0];
  $('#tracknote').textContent = first ? `tracking since ${dmy(first)}${first > P.from ? ' - earlier days of this period were not tracked' : ''}` : '';
  $('#tracktable').innerHTML = `<thead><tr><th>Stream</th>${types.map((t) => `<th class="text-end">${esc(t)}</th>`).join('')}<th class="text-end">Total</th><th></th></tr></thead><tbody>`
    + per.map((p) => {
      const tot = Object.values(p.counts).reduce((a, b) => a + b, 0);
      return `<tr><td class="fw-semibold"><i class="ti ${S[p.id].icon} me-1 text-secondary"></i>${esc(S[p.id].label)}</td>${types.map((t) => `<td class="text-end">${p.counts[t] || '<span class="text-secondary">0</span>'}</td>`).join('')}
        <td class="text-end fw-bold">${tot}</td><td class="text-end"><a href="${S[p.id].href}" class="small">daily reports</a></td></tr>`;
    }).join('') + '</tbody>';
}

function renderAll() { renderSummary(); renderTable(); renderTracked(); }

(async function init() {
  const ps = periods();
  $('#period').innerHTML = ps.map((p) => `<option value="${p.v}">${esc(p.label)}</option>`).join('');
  const pick = () => { P = ps.find((p) => p.v === $('#period').value) || ps[0]; renderAll(); };
  $('#period').onchange = pick;
  $('#table').innerHTML = '<tbody><tr><td class="text-center text-secondary py-4">Loading…</td></tr></tbody>';
  await load();
  fillFilters();
  for (const id of ['#fstream', '#fev', '#fstate']) $(id).onchange = renderTable;
  $('#q').oninput = renderTable;
  pick();
  GSTMatch.fill(ROWS).then((n) => { if (n) renderTable(); });
})();

// light / dark (same as the other pages)
function setThemeIcon() { $('#theme').innerHTML = `<i class="ti ${document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'ti-sun' : 'ti-moon'}"></i>`; }
$('#theme').onclick = () => { const t = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-bs-theme', t); localStorage.setItem('theme', t); setThemeIcon(); };
setThemeIcon();
