// Company reports across every waste stream (data: company-data.js). Each tab is a filterable table with an Excel download.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CD = window.CompanyData;
const dmy = (iso) => (iso ? iso.split('-').reverse().join('-') : '');
const n0 = (n) => (n == null ? '' : Number(n).toLocaleString('en-IN'));
const today = () => CD.istDay(Date.now());
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const istTime = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));
const GBADGE = { granted: 'bg-green-lt', applicant: 'bg-orange-lt', cpcb: 'bg-blue-lt', rejected: 'bg-red-lt', other: 'bg-secondary-lt' };
const sbadge = (s) => (s ? `<span class="badge ${GBADGE[CD.group(s)]}">${esc(s)}</span>` : '');
const STREAM_IDS = CD.IDS;

function setThemeIcon() { $('#theme').innerHTML = `<i class="ti ${document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'ti-sun' : 'ti-moon'}"></i>`; }
$('#theme').addEventListener('click', () => {
  const t = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-bs-theme', t); localStorage.setItem('theme', t); setThemeIcon();
});
setThemeIcon();

// ---------- a filterable, sortable table with Excel download ----------
// cols: [{ k, label, v(row) -> text/number (filter, sort, Excel), h(row) -> html (optional), num }]
function grid(el, { cols, rows, sortKey, sortDir = -1, empty = 'Nothing matches.', file = 'report' }) {
  const st = TT.state(); st.size = 50;
  let sk = sortKey, sd = sortDir, q = '';
  const valOf = (r, k) => { const c = cols.find((x) => x.k === k); const v = c.v(r); return v == null ? '' : String(v); };
  el.innerHTML = `<div class="card"><div class="card-header d-flex flex-wrap gap-2 align-items-center">
      <div class="input-icon"><span class="input-icon-addon"><i class="ti ti-search"></i></span><input type="search" class="form-control form-control-sm g-q" placeholder="Search this table"></div>
      <span class="small text-secondary g-count"></span>
      <button class="btn btn-sm ms-auto g-csv"><i class="ti ti-file-spreadsheet me-1"></i>Excel</button></div>
    <div class="table-responsive"><table class="table table-vcenter card-table table-sm g-table"></table></div>
    <div class="card-footer d-flex flex-wrap align-items-center gap-3 g-pager"></div></div>`;
  const base = () => (q ? rows.filter((r) => cols.some((c) => String(c.v(r) ?? '').toLowerCase().includes(q))) : rows);
  const sorted = () => {
    const out = TT.filterRows(base(), st, valOf);
    const c = cols.find((x) => x.k === sk);
    if (c) out.sort((a, b) => { const x = c.v(a), y = c.v(b); const r = c.num ? (x ?? -Infinity) - (y ?? -Infinity) : String(x ?? '').localeCompare(String(y ?? ''), 'en', { numeric: true }); return r * sd; });
    return out;
  };
  function draw() {
    TT.sync(st, file, `${q}|${sk}|${sd}`);
    const list = sorted(), t = el.querySelector('.g-table');
    const arrow = (k) => (k === sk ? `<i class="ti ${sd > 0 ? 'ti-chevron-up' : 'ti-chevron-down'} ms-1"></i>` : '');
    t.innerHTML = `<thead><tr><th>#</th>${cols.map((c) => TT.th(c.k, c.label, st, arrow(c.k), !c.num)).join('')}</tr></thead><tbody></tbody>`;
    TT.render(t.tBodies[0], list, (r, i) => `<tr><td class="text-secondary">${i + 1}</td>${cols.map((c) => `<td${c.num ? ' class="text-end text-nowrap"' : ''}>${c.h ? c.h(r) : esc(c.v(r))}</td>`).join('')}</tr>`, st,
      { empty: `<tr><td colspan="${cols.length + 1}" class="text-center text-secondary py-4">${esc(empty)}</td></tr>` });
    el.querySelector('.g-count').textContent = `${n0(list.length)} of ${n0(rows.length)} rows`;
    TT.pager(el.querySelector('.g-pager'), list.length, st, draw);
    t.querySelectorAll('th[data-k] .th-sort').forEach((x) => x.onclick = () => { const k = x.closest('th').dataset.k; sd = sk === k ? -sd : 1; sk = k; draw(); });
    t.querySelectorAll('.th-filter').forEach((b) => b.onclick = (e) => {
      e.stopPropagation(); const k = b.dataset.fk;
      TT.openMenu(b, { key: k, label: cols.find((c) => c.k === k).label, st, values: TT.values(TT.filterRows(base(), st, valOf, k), k, valOf), onApply: draw, onSort: (d) => { sk = k; sd = d; draw(); } });
    });
    el.querySelectorAll('[data-watch]').forEach((b) => b.onclick = () => { CD.watch.toggle(b.dataset.watch, b.dataset.label); draw(); });
    el.querySelectorAll('[data-open]').forEach((a) => a.onclick = (e) => { e.preventDefault(); open360(a.dataset.open); });
  }
  el.querySelector('.g-q').oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
  el.querySelector('.g-csv').onclick = () => {
    const qq = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [cols.map((c) => qq(c.label)).join(','), ...sorted().map((r) => cols.map((c) => qq(c.v(r))).join(','))];
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `${file}-${today()}.csv` }).click(); URL.revokeObjectURL(url);
  };
  draw();
}

// shared columns
const C = {
  stream: { k: 'stream', label: 'Stream', v: (r) => r.stream },
  role: { k: 'role', label: 'Role', v: (r) => r.role },
  name: { k: 'name', label: 'Company', v: (r) => r.name, h: (r) => `<a href="#" class="fw-semibold" data-open="${esc(r.name)}">${esc(r.name)}</a>` },
  state: { k: 'state', label: 'State', v: (r) => r.state },
  city: { k: 'city', label: 'City', v: (r) => r.city },
  gst: { k: 'gst', label: 'GST No', v: (r) => r.gst, h: (r) => `<span class="font-monospace small">${esc(r.gst)}</span>` },
  status: { k: 'status', label: 'Status', v: (r) => r.status, h: (r) => sbadge(r.status) },
  star: { k: 'star', label: '', v: () => '', h: (r) => { const k = CD.companyKey(r); return `<button class="btn btn-sm btn-ghost-warning btn-icon" title="Add to / remove from watchlist" data-watch="${esc(k)}" data-label="${esc(r.name)}"><i class="ti ${CD.watch.has(k) ? 'ti-star-filled' : 'ti-star'}"></i></button>`; } },
};

// ---------- controls ----------
let TAB = (location.hash || '#new').slice(1);
const ctl = { streams: 'all', period: '30', mode: 'portal', group: 'open', q: '' };
function streamSel() {
  return `<select class="form-select w-auto" id="c-streams" aria-label="Waste stream"><option value="all">All streams</option>${STREAM_IDS.map((s) => `<option value="${s}"${ctl.streams === s ? ' selected' : ''}>${esc(STREAMS[s].label)}</option>`).join('')}</select>`;
}
function periodSel() {
  const o = [['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['fy', 'This financial year'], ['365', 'Last 12 months']];
  return `<select class="form-select w-auto" id="c-period" aria-label="Period">${o.map(([v, l]) => `<option value="${v}"${ctl.period === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
}
function range() {
  const t = today();
  if (ctl.period === 'fy') { const y = +t.slice(0, 4) - (t.slice(5) < '04-01' ? 1 : 0); return [`${y}-04-01`, t]; }
  return [addDays(t, -(+ctl.period - 1)), t];
}
const sids = () => (ctl.streams === 'all' ? STREAM_IDS : [ctl.streams]);
function controls(html) {
  $('#controls').innerHTML = html;
  const bind = (id, k) => { const e = $(id); if (e) e.onchange = () => { ctl[k] = e.value; render(); }; };
  bind('#c-streams', 'streams'); bind('#c-period', 'period'); bind('#c-mode', 'mode'); bind('#c-group', 'group');
}
const loading = () => { $('#report').innerHTML = '<div class="text-secondary py-4"><span class="spinner-border spinner-border-sm me-2"></span>Loading company lists…</div>'; };

// ---------- 1. New companies ----------
async function tabNew() {
  controls(streamSel() + periodSel() + `<select class="form-select w-auto" id="c-mode"><option value="portal"${ctl.mode === 'portal' ? ' selected' : ''}>By the portal's date</option><option value="seen"${ctl.mode === 'seen' ? ' selected' : ''}>Found by our hourly checks</option></select>`);
  loading();
  const [from, to] = range();
  const ents = await CD.allLatest(sids());
  let rows, note;
  if (ctl.mode === 'portal') {
    rows = ents.filter((e) => { const d = CD.ymd(e.date); return d && d >= from && d <= to; });
    note = `Companies whose application / registration date on the portal falls between ${dmy(from)} and ${dmy(to)}. The date is the portal's own: Battery = registration issued; E-Waste, Tyre = application received (for E-Waste producers: their latest application, which can be a renewal or amendment); ELV = submitted; Used Oil = applied. Plastic publishes no dates, so it is only covered by “Found by our hourly checks”.`;
  } else {
    const byKey = new Map(ents.map((e) => [e.sid + '|' + e.key, e]));
    const ch = (await CD.allChanges(from, to, sids())).filter((c) => /^NEW/.test(c.type));
    rows = ch.map((c) => ({ ...(byKey.get(c.sid + '|' + c.key) || { sid: c.sid, stream: c.stream, role: c.role, name: c.name, state: c.state, city: c.city, status: c.to, gst: '' }), seen: c.at }));
    note = `Companies that appeared on a portal list between ${dmy(from)} and ${dmy(to)}, as found by the hourly checks (tracking began on ${dmy(await CD.firstTracked())}).`;
  }
  $('#note').textContent = note;
  grid($('#report'), {
    file: 'new-companies', rows, sortKey: ctl.mode === 'portal' ? 'date' : 'seen',
    cols: [C.star, ctl.mode === 'portal'
      ? { k: 'date', label: 'Portal date', v: (r) => CD.ymd(r.date), h: (r) => `<span class="text-nowrap">${esc(r.date)}</span> <span class="small text-secondary">${esc(r.dateLabel)}</span>` }
      : { k: 'seen', label: 'Found', v: (r) => r.seen, h: (r) => `<span class="text-nowrap small">${istTime(r.seen)}</span>` },
      C.stream, C.role, C.name, C.state, C.city, C.gst, C.status],
  });
}

// ---------- 2. Status changes ----------
async function tabStatus() {
  controls(streamSel() + periodSel());
  loading();
  const [from, to] = range();
  const [ents, ch] = await Promise.all([CD.allLatest(sids()), CD.allChanges(from, to, sids())]);
  const byKey = new Map(ents.map((e) => [e.sid + '|' + e.key, e]));
  const rows = ch.filter((c) => c.type === 'STATUS CHANGED' || c.type === 'REMOVED' || c.type === 'BACK ON LIST').map((c) => ({ ...c, from: c.type === 'BACK ON LIST' ? 'Not listed' : c.from, gst: byKey.get(c.sid + '|' + c.key)?.gst || '', to: c.type === 'REMOVED' ? 'Removed from the portal list' : c.to }));
  $('#note').textContent = `Every status change the hourly checks saw between ${dmy(from)} and ${dmy(to)} (tracking began on ${dmy(await CD.firstTracked())}).`;
  grid($('#report'), {
    file: 'status-changes', rows, sortKey: 'at',
    cols: [C.star, { k: 'at', label: 'When', v: (r) => r.at, h: (r) => `<span class="text-nowrap small">${istTime(r.at)}</span>` }, C.stream, C.role, C.name, C.state, C.city, C.gst,
      { k: 'from', label: 'From', v: (r) => r.from, h: (r) => sbadge(r.from) }, { k: 'to', label: 'To', v: (r) => r.to, h: (r) => (r.type === 'REMOVED' ? `<span class="badge bg-dark-lt">${esc(r.to)}</span>` : sbadge(r.to)) }],
  });
}

// ---------- 3. Stuck applications ----------
async function tabStuck() {
  controls(streamSel() + `<select class="form-select w-auto" id="c-group">${[['open', 'All not yet registered'], ['applicant', 'Waiting on the company'], ['cpcb', 'Waiting on CPCB'], ['rejected', 'Rejected / not approved']].map(([v, l]) => `<option value="${v}"${ctl.group === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`);
  loading();
  const [ents, ch, first] = await Promise.all([CD.allLatest(sids()), CD.allChanges('0000', '9999', sids()), CD.firstTracked()]);
  const since = new Map();
  for (const c of ch.sort((a, b) => (a.at < b.at ? -1 : 1))) if (c.type === 'STATUS CHANGED' || /^NEW/.test(c.type)) since.set(c.sid + '|' + c.key, c.at);
  const t = today();
  const rows = ents.filter((e) => (ctl.group === 'open' ? ['applicant', 'cpcb', 'rejected'].includes(e.group) : e.group === ctl.group)).map((e) => {
    const d = CD.ymd(e.date), s = since.get(e.sid + '|' + e.key);
    return { ...e, waiting: CD.GROUP_LABEL[e.group], applied: d, days: d ? daysBetween(d, t) : null, since: s || null };
  });
  $('#note').innerHTML = `Applications not yet registered, with how long ago they were filed (where the portal gives a date) and since when they have been in their current status.
    “Before ${esc(dmy(first))}” means the status was already like that when tracking began. Waiting on the company = Incomplete / Pending at applicant; waiting on CPCB = In process / Pending at CPCB.`;
  grid($('#report'), {
    file: 'stuck-applications', rows, sortKey: 'days',
    cols: [C.star, C.stream, C.role, C.name, C.state, C.city, C.gst, C.status, { k: 'waiting', label: 'Waiting on', v: (r) => r.waiting },
      { k: 'applied', label: 'Filed', v: (r) => r.applied, h: (r) => `<span class="text-nowrap">${esc(dmy(r.applied))}</span>` },
      { k: 'days', label: 'Days since filed', num: true, v: (r) => r.days, h: (r) => (r.days == null ? '<span class="text-secondary">–</span>' : `<b>${n0(r.days)}</b>`) },
      { k: 'since', label: 'In this status since', v: (r) => r.since || '', h: (r) => (r.since ? `<span class="small text-nowrap">${istTime(r.since)}</span>` : `<span class="small text-secondary">before ${esc(dmy(first))}</span>`) }],
  });
}

// ---------- 4. Company 360 ----------
let Q360 = '';
async function open360(name) { Q360 = name; QH = name; TAB = TAB === 'history' ? 'history' : 'c360'; history.replaceState(null, '', '#c360'); render(); }
async function tab360() {
  controls(`<div class="input-icon" style="min-width:min(420px,90vw)"><span class="input-icon-addon"><i class="ti ti-search"></i></span>
    <input id="c-q" type="search" class="form-control" placeholder="Company name, GST or PAN" value="${esc(Q360)}"></div>`);
  $('#c-q').onchange = () => { Q360 = $('#c-q').value.trim(); render(); };
  $('#note').textContent = 'One company across every portal. Companies are joined by PAN (from their GST numbers) or, without a GST number, by name.';
  if (Q360.length < 3) { $('#report').innerHTML = '<div class="empty"><div class="empty-icon"><i class="ti ti-building"></i></div><p class="empty-title">Search a company</p><p class="empty-subtitle text-secondary">Type at least 3 characters of a name, a GST number or a PAN, then press Enter. You can also click any company name in the other reports.</p></div>'; return; }
  loading();
  const [ents, credits, ch] = await Promise.all([CD.allLatest(), CD.getJson('data/credits/latest.json').catch(() => ({ rows: [] })), CD.allChanges(addDays(today(), -60), today())]);
  const qU = Q360.toUpperCase(), qk = CD.nameKey(Q360);
  const pan = /^[A-Z]{5}\d{4}[A-Z]$/.test(qU) ? qU : /^\d{2}[A-Z]{5}\d{4}[A-Z]/.test(qU) ? qU.slice(2, 12) : '';
  const hit = (e) => (pan ? e.gst.slice(2, 12) === pan : (e.gst && e.gst === qU) || (qk.length >= 3 && CD.nameKey(e.name).includes(qk)));
  const found = ents.filter(hit);
  const groups = new Map();
  for (const e of found) { const k = CD.companyKey(e); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  // a name-only group joins a PAN group with the same name
  for (const [k, list] of [...groups]) if (k.startsWith('NAME:')) {
    const target = [...groups.entries()].find(([k2, l2]) => k2.startsWith('PAN:') && l2.some((x) => CD.nameKey(x.name) === k.slice(5)));
    if (target) { target[1].push(...list); groups.delete(k); }
  }
  if (!groups.size) { $('#report').innerHTML = `<div class="empty"><p class="empty-title">No company matches “${esc(Q360)}”</p></div>`; return; }
  const list = [...groups.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 25);
  const t3 = (n) => (n == null ? '–' : Number(n).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }));
  $('#report').innerHTML = (groups.size > 25 ? `<div class="alert alert-info">${groups.size} companies match; the 25 with the most portal entries are shown. Type more of the name to narrow it down.</div>` : '') + list.map(([k, es]) => {
    const names = [...new Set(es.map((e) => e.name))];
    const keys = new Set(es.map((e) => CD.nameKey(e.name)));
    const gsts = [...new Set(es.map((e) => e.gst).filter(Boolean))];
    const cr = credits.rows.filter((r) => keys.has(CD.nameKey(r.name)) || (r.gst && gsts.includes(r.gst)));
    const bat = new Map();
    for (const r of cr) {
      const m = bat.get(r.item) || {};
      if (r.section === 'battery') m.bought = r.value; if (r.section === 'batteryTarget') { m.target = r.value; m.bought ??= r.credits; }
      if (r.section === 'batteryRecycler') m.used = r.value; if (r.section === 'batteryGenerated') { m.gen = r.value; m.avail = r.avail; }
      if (r.section === 'usedOil') { m.uo = r.value; m.avail = r.avail; }
      if (r.section === 'usedOilGenerated') m.gen = r.value;
      if (r.section === 'usedOilTarget') m.target = r.value;
      bat.set(r.item, m);
    }
    const recent = ch.filter((c) => keys.has(CD.nameKey(c.name))).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 15);
    const watching = CD.watch.has(k);
    return `<div class="card mb-3"><div class="card-header"><div><h3 class="card-title mb-0">${esc(names[0])}</h3>
        <div class="small text-secondary">${names.length > 1 ? `Also listed as: ${names.slice(1).map(esc).join('; ')} · ` : ''}${k.startsWith('PAN:') ? `PAN ${esc(k.slice(4))} · ` : ''}${gsts.length ? `GST ${gsts.map(esc).join(', ')}` : 'no GST number on the portals'}</div></div>
        <button class="btn btn-sm ms-auto ${watching ? 'btn-warning' : ''}" data-watch="${esc(k)}" data-label="${esc(names[0])}"><i class="ti ${watching ? 'ti-star-filled' : 'ti-star'} me-1"></i>${watching ? 'Watching' : 'Watch'}</button></div>
      <div class="table-responsive"><table class="table table-sm card-table"><thead><tr><th>Stream</th><th>Role</th><th>Status</th><th>State</th><th>City</th><th>GST</th><th>Date</th><th>Details</th></tr></thead><tbody>
      ${es.map((e) => `<tr><td>${esc(e.stream)}</td><td>${esc(e.role)}</td><td>${sbadge(e.status)}</td><td>${esc(e.state)}</td><td>${esc(e.city)}</td><td class="font-monospace small">${esc(e.gst)}</td><td class="text-nowrap">${esc(e.date)} <span class="small text-secondary">${esc(e.dateLabel)}</span></td><td class="small">${esc(e.info)}</td></tr>`).join('')}
      </tbody></table></div>
      ${bat.size ? `<div class="card-body border-top py-2"><div class="fw-semibold mb-1">Credits &amp; targets (current, tonnes)</div><div class="table-responsive"><table class="table table-sm mb-0"><thead><tr><th>Material</th><th class="text-end">EPR target</th><th class="text-end">Credits bought</th><th class="text-end">Still needed</th><th class="text-end">Credits used (sold)</th><th class="text-end">Credits generated</th><th class="text-end">Net available</th></tr></thead><tbody>
        ${[...bat.entries()].sort().map(([m, v]) => `<tr><td>${esc(m === 'Used oil' ? 'Used oil (certificates transferred)' : m)}</td><td class="text-end">${t3(v.target)}</td><td class="text-end">${t3(v.bought)}</td><td class="text-end fw-semibold">${v.target != null ? t3(Math.max(0, v.target - (v.bought || 0))) : '–'}</td><td class="text-end">${t3(v.used ?? v.uo)}</td><td class="text-end">${t3(v.gen)}</td><td class="text-end">${t3(v.avail)}</td></tr>`).join('')}
        </tbody></table></div></div>` : ''}
      ${recent.length ? `<div class="card-body border-top py-2"><div class="fw-semibold mb-1">Changes in the last 60 days</div><ul class="list-unstyled mb-0 small">${recent.map((c) => `<li><span class="text-secondary">${istTime(c.at)}</span> · ${esc(c.stream)} ${esc(c.role)}: ${c.type === 'STATUS CHANGED' ? `${sbadge(c.from)} → ${sbadge(c.to)}` : esc(c.type.toLowerCase())}</li>`).join('')}</ul></div>` : ''}
    </div>`;
  }).join('');
  $('#report').querySelectorAll('[data-watch]').forEach((b) => b.onclick = () => { CD.watch.toggle(b.dataset.watch, b.dataset.label); render(); });
}

// ---------- 5. State-wise summary ----------
async function tabStates() {
  controls(periodSel());
  loading();
  const [from, to] = range();
  const ents = await CD.allLatest();
  const m = new Map();
  for (const e of ents) {
    const s = e.state || '(no state)';
    const r = m.get(s) || { state: s, total: 0, reg: 0, open: 0, rej: 0, fresh: 0 };
    r.total++; if (e.group === 'granted') r.reg++; else if (e.group === 'rejected') r.rej++; else r.open++;
    r[e.sid] = (r[e.sid] || 0) + 1;
    const d = CD.ymd(e.date); if (d && d >= from && d <= to) r.fresh++;
    m.set(s, r);
  }
  $('#note').textContent = `Companies on every portal by state (all roles). “New in period” uses the portals' application / registration dates between ${dmy(from)} and ${dmy(to)} (Plastic has no dates).`;
  grid($('#report'), {
    file: 'state-wise', rows: [...m.values()], sortKey: 'total',
    cols: [{ k: 'state', label: 'State', v: (r) => r.state, h: (r) => `<b>${esc(r.state)}</b>` },
      ...STREAM_IDS.map((s) => ({ k: s, label: STREAMS[s].label, num: true, v: (r) => r[s] || 0, h: (r) => n0(r[s] || 0) })),
      { k: 'total', label: 'All companies', num: true, v: (r) => r.total, h: (r) => `<b>${n0(r.total)}</b>` },
      { k: 'reg', label: 'Registered', num: true, v: (r) => r.reg, h: (r) => n0(r.reg) },
      { k: 'open', label: 'Not yet registered', num: true, v: (r) => r.open, h: (r) => n0(r.open) },
      { k: 'rej', label: 'Rejected', num: true, v: (r) => r.rej, h: (r) => n0(r.rej) },
      { k: 'fresh', label: 'New in period', num: true, v: (r) => r.fresh, h: (r) => (r.fresh ? `<b class="text-green">${n0(r.fresh)}</b>` : '0') }],
  });
}

// ---------- 6. Recycler capacity ----------
async function tabCapacity() {
  controls(streamSel());
  loading();
  const [ents, pcap] = await Promise.all([CD.allLatest(sids()), sids().includes('plastic') ? CD.getJson('data/plastic/capacity.json').catch(() => null) : null]);
  if (pcap) for (const e of ents) if (e.sid === 'plastic' && e.role === 'PWP') { const c = pcap.rows[String(e.key).split('|')[1]]; if (c && c.items.length) {
    // the same plant capacity is often listed once per plastic category (CAT-I…IV): count each process / product / capacity once
    const seen = new Map();
    for (const [cat, proc, prod, q] of c.items) { const k = `${proc}|${prod}|${q}`; const x = seen.get(k) || { proc, prod, q, cats: [] }; x.cats.push(cat); seen.set(k, x); }
    const u = [...seen.values()];
    e.capacity = Math.round(u.reduce((t, x) => t + x.q, 0) * 1000) / 1000;
    e.capDetail = u.map((x) => `${x.proc}${x.prod ? ' – ' + x.prod : ''} (${x.cats.join(', ')}): ${n0(x.q)}`).join('; ');
    if (!(e.capacity > 0)) delete e.capacity;
  } }
  const recyclers = ents.filter((e) => /recycl|rvsf|pwp|processor|retread|refurb/i.test(e.role));
  const rows = recyclers.filter((e) => e.capacity != null);
  const by = {}; for (const e of recyclers) { by[e.stream] ||= [0, 0]; by[e.stream][0]++; if (e.capacity != null) by[e.stream][1]++; }
  $('#note').innerHTML = `Recyclers / processors with the registered capacity the portal publishes (tonnes per year). Coverage: ${Object.entries(by).map(([s, [a, b]]) => `${esc(s)} ${b} of ${a}`).join(' · ')}. Plastic = processing capacity of registered processors (PWP), refreshed daily; E-Waste = CTO capacity. Battery, Tyre, ELV and Used Oil publish no capacity.`;
  grid($('#report'), {
    file: 'recycler-capacity', rows, sortKey: 'capacity', empty: 'No capacity published for the chosen stream.',
    cols: [C.star, C.stream, C.role, C.name, C.state, C.city, C.gst, C.status, { k: 'capacity', label: 'Capacity (tonnes / year)', num: true, v: (r) => r.capacity, h: (r) => `<b>${n0(r.capacity)}</b>` },
      { k: 'capDetail', label: 'Process / product', v: (r) => r.capDetail || r.info || '', h: (r) => `<span class="small text-secondary">${esc(r.capDetail || r.info || '')}</span>` }],
  });
}

// ---------- 7. Watchlist ----------
async function tabWatch() {
  controls('');
  const wl = CD.watch.list();
  $('#note').textContent = 'Companies you follow (saved in this browser). Add them with the ☆ star in any report or in Company 360. Their changes also show on the home page.';
  if (!wl.length) { $('#report').innerHTML = '<div class="empty"><div class="empty-icon"><i class="ti ti-star"></i></div><p class="empty-title">Your watchlist is empty</p><p class="empty-subtitle text-secondary">Click the ☆ next to any company to follow it.</p></div>'; return; }
  loading();
  const [ents, ch] = await Promise.all([CD.allLatest(), CD.allChanges(addDays(today(), -30), today())]);
  const keys = new Set(wl.map((w) => w.k));
  const mine = ents.filter((e) => keys.has(CD.companyKey(e)) || keys.has('NAME:' + CD.nameKey(e.name)));
  const names = new Set(mine.map((e) => CD.nameKey(e.name)));
  const recent = ch.filter((c) => names.has(CD.nameKey(c.name))).sort((a, b) => (a.at < b.at ? 1 : -1));
  $('#report').innerHTML = `<div class="card mb-3"><div class="card-header"><h3 class="card-title">Changes in the last 30 days</h3><span class="badge bg-secondary-lt ms-auto">${recent.length}</span></div>
      <div class="list-group list-group-flush">${recent.length ? recent.map((c) => `<div class="list-group-item small"><span class="text-secondary">${istTime(c.at)}</span> · <b>${esc(c.name)}</b> · ${esc(c.stream)} ${esc(c.role)}: ${c.type === 'STATUS CHANGED' ? `${sbadge(c.from)} → ${sbadge(c.to)}` : esc(c.type.toLowerCase())}</div>`).join('') : '<div class="list-group-item text-secondary">No changes for your companies in the last 30 days.</div>'}</div></div>
    <div id="wgrid"></div>`;
  grid($('#wgrid'), { file: 'watchlist', rows: mine, sortKey: 'name', sortDir: 1, cols: [C.star, C.name, C.stream, C.role, C.status, C.state, C.city, C.gst, { k: 'date', label: 'Date', v: (r) => r.date }] });
}

// ---------- page ----------
const TABS = { new: ['New companies', tabNew], status: ['Status changes', tabStatus], stuck: ['Stuck applications', tabStuck], c360: ['Company 360', tab360], states: ['State-wise summary', tabStates], capacity: ['Recycler capacity', tabCapacity], watch: ['Watchlist', tabWatch] };
// ================= credit reports (Battery and Used Oil publish company figures; see the note on each tab) =================
const t3 = (n) => (n == null || isNaN(n) ? '–' : Number(n).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }));
const numCol = (k, label, bold) => ({ k, label, num: true, v: (r) => r[k], h: (r) => (bold ? `<b>${t3(r[k])}</b>` : t3(r[k])) });
const CR = {};
const credLatest = () => (CR.latest ||= CD.getJson('data/credits/latest.json').catch(() => ({ rows: [] })));
const uoLatest = () => (CR.uo ||= CD.getJson('data/latest.json').catch(() => ({ certs: [] })));
const credIndex = () => (CR.idx ||= CD.getJson('data/credits/index.json').catch(() => ({ days: [] })));
async function credChanges(from = '0000', to = '9999') {
  const idx = await credIndex();
  const days = idx.days.map((d) => d.date).filter((d) => d >= from && d <= to);
  const files = await Promise.all(days.map((d) => (CR['c' + d] ||= CD.getJson(`data/credits/changes/${d}.json`).catch(() => ({ changes: [] })))));
  return files.flatMap((f) => f.changes || []);
}
const SECTION = {
  'Battery – credits bought (producers)': ['Battery', 'Producer', 'Credits bought'],
  'Battery – credits transferred (recyclers)': ['Battery', 'Recycler', 'Credits transferred (sold)'],
  'Battery – EPR targets generated (producers)': ['Battery', 'Producer', 'EPR target raised'],
  'Battery – credits generated (recyclers)': ['Battery', 'Recycler', 'Credits generated'],
  'Used Oil – certificates transferred (recyclers)': ['Used Oil', 'Recycler', 'Certificates transferred (sold)'],
  'Used Oil – certificates generated (recyclers)': ['Used Oil', 'Recycler', 'Certificates generated'],
  'Used Oil – EPR targets generated (producers)': ['Used Oil', 'Producer', 'EPR target raised'],
  'Used Oil – certificates bought (producers)': ['Used Oil', 'Producer', 'Certificates bought'],
};
const COVER = "Company credit figures are published by the Battery and Used Oil portals only (Used Oil: recyclers’ certificates and producers’ certificates received). Tyre, ELV and E-Waste publish none publicly; the Plastic portal's per-company certificate list does not add up to its own totals, so it is not used.";

// ---------- 8. Producer shortfall ----------
async function tabShortfall() {
  controls('');
  loading();
  const l = await credLatest();
  const rows = l.rows.filter((r) => r.section === 'batteryTarget').map((r) => {
    const bought = r.credits || 0, needed = Math.max(0, Math.round((r.value - bought) * 1000) / 1000);
    return { stream: 'Battery', role: 'Producer', name: r.name, state: r.state, city: r.city, gst: r.gst || '', item: r.item, target: r.value, bought, needed, pct: r.value > 0 ? Math.min(100, (bought / r.value) * 100) : null };
  });
  // Used Oil: targets of every financial year the portal lists, added up, against the certificates received so far (a lifetime figure)
  const uo = new Map();
  for (const r of l.rows.filter((x) => x.section === 'usedOilTarget')) {
    const k = r.key.split('|').slice(2).join('|'), u = uo.get(k) || { stream: 'Used Oil', role: 'Producer', name: r.name, state: r.state, city: r.city, gst: r.gst || '', fys: [], target: 0, bought: 0 };
    u.target = Math.round((u.target + r.value) * 1000) / 1000; u.fys.push(r.item.replace(/^Used oil FY /, '')); uo.set(k, u);
  }
  const anyBought = l.rows.some((x) => x.section === 'usedOilBought');
  for (const r of l.rows.filter((x) => x.section === 'usedOilBought')) { const k = r.key.slice(4), u = uo.get(k); if (u) u.bought = r.value; }
  for (const u of uo.values()) {
    const bought = anyBought ? u.bought : null;
    rows.push({ ...u, item: `Used oil (FY ${u.fys.sort().join(' + ')})`, bought, needed: bought == null ? null : Math.max(0, Math.round((u.target - bought) * 1000) / 1000), pct: bought == null || !(u.target > 0) ? null : Math.min(100, (bought / u.target) * 100) });
  }
  $('#note').innerHTML = `Every producer's EPR target and the credits bought against it, per material (tonnes). Battery: current target and credits received. Used Oil: targets of every financial year on the portal added up, against the certificates the producer has received so far. ${esc(COVER)}
    <br><b>Note:</b> CPCB's per-producer “credits received” covers only part of what is bought nationally, so “still needed” can be overstated for some producers.`;
  grid($('#report'), {
    file: 'producer-shortfall', rows, sortKey: 'needed',
    cols: [C.star, C.stream, C.name, C.state, C.city, C.gst, { k: 'item', label: 'Material', v: (r) => r.item }, numCol('target', 'EPR target'), numCol('bought', 'Credits bought'), numCol('needed', 'Still needed', true),
      { k: 'pct', label: '% done', num: true, v: (r) => (r.pct == null ? null : Math.round(r.pct * 10) / 10), h: (r) => (r.pct == null ? '–' : `<div class="d-flex align-items-center gap-2 justify-content-end"><span>${r.pct.toFixed(1)}%</span><div class="progress progress-sm" style="width:60px"><div class="progress-bar ${r.pct >= 100 ? 'bg-green' : r.pct >= 50 ? 'bg-yellow' : 'bg-red'}" style="width:${r.pct}%"></div></div></div>`) }],
  });
}

// ---------- 9. Recycler credit stock ----------
async function tabStock() {
  controls(`<select class="form-select w-auto" id="c-streams"><option value="all">All streams</option><option value="battery"${ctl.streams === 'battery' ? ' selected' : ''}>Battery</option><option value="usedOil"${ctl.streams === 'usedOil' ? ' selected' : ''}>Used Oil</option></select>`);
  loading();
  const [l, uo] = await Promise.all([credLatest(), uoLatest()]);
  const used = new Map(l.rows.filter((r) => r.section === 'batteryRecycler').map((r) => [r.key.replace('BATR|', ''), r.value]));
  let rows = l.rows.filter((r) => r.section === 'batteryGenerated').map((r) => ({ stream: 'Battery', role: 'Recycler', name: r.name, state: r.state, city: r.city, gst: '', item: r.item, generated: r.value, used: used.get(r.key.replace('BATG|', '')) || 0, avail: r.avail }));
  rows.push(...(uo.certs || []).map((c) => ({ stream: 'Used Oil', role: 'Recycler', name: c.company, state: c.state, city: c.district, gst: '', item: 'Used oil (certificates)', generated: c.generated, used: c.transferred, avail: c.available })));
  if (ctl.streams === 'battery') rows = rows.filter((r) => r.stream === 'Battery'); else if (ctl.streams === 'usedOil') rows = rows.filter((r) => r.stream === 'Used Oil');
  $('#note').textContent = `Each recycler's credits / certificates generated so far, used (sold to producers) and net available to sell now, per material (tonnes). ${COVER}`;
  grid($('#report'), {
    file: 'recycler-credit-stock', rows, sortKey: 'avail',
    cols: [C.star, C.stream, C.name, C.state, C.city, { k: 'item', label: 'Material', v: (r) => r.item }, numCol('generated', 'Generated'), numCol('used', 'Used / sold'), numCol('avail', 'Net available', true)],
  });
}

// ---------- 10. Top buyers & sellers ----------
async function tabTop() {
  controls(periodSel());
  loading();
  const [from, to] = range();
  const ch = await credChanges(from, to);
  const m = new Map();
  for (const c of ch) {
    const [stream, role, act] = SECTION[c.section] || ['', '', c.section];
    const k = c.section + '|' + c.key;
    const r = m.get(k) || { stream, role, act, name: c.name, state: c.state, city: c.city, gst: c.gst || '', item: c.item, total: 0, n: 0, pairs: new Set(), last: c.at };
    r.total = Math.round((r.total + c.delta) * 1000) / 1000; r.n++; r.last = c.at;
    const p = c.to || c.from; if (p) r.pairs.add(p.name);
    m.set(k, r);
  }
  const rows = [...m.values()].map((r) => ({ ...r, pairs: [...r.pairs].join('; ') }));
  const idx = await credIndex();
  $('#note').textContent = `Who bought, sold, generated credits or had targets raised between ${dmy(from)} and ${dmy(to)}, summed per company and material (tonnes). Credits are tracked from ${dmy(idx.days.map((d) => d.date).sort()[0] || '')}; recycler sales and generation from 8 Dec 2026, 11:45 am. ${COVER}`;
  grid($('#report'), {
    file: 'top-buyers-sellers', rows, sortKey: 'total', empty: 'No credit movement in this period.',
    cols: [C.star, C.stream, { k: 'act', label: 'Activity', v: (r) => r.act }, C.name, C.state, C.city, { k: 'item', label: 'Material', v: (r) => r.item }, numCol('total', 'Total in period', true),
      { k: 'n', label: 'Times', num: true, v: (r) => r.n, h: (r) => n0(r.n) }, { k: 'pairs', label: 'Matched with', v: (r) => r.pairs }, { k: 'last', label: 'Last seen', v: (r) => r.last, h: (r) => `<span class="small text-nowrap">${istTime(r.last)}</span>` }],
  });
}

// ---------- 11. Company history ----------
let QH = '';
async function tabHistory() {
  controls(`<div class="input-icon" style="min-width:min(420px,90vw)"><span class="input-icon-addon"><i class="ti ti-search"></i></span><input id="c-h" type="search" class="form-control" placeholder="Company name or GST" value="${esc(QH)}"></div>`);
  $('#c-h').onchange = () => { QH = $('#c-h').value.trim(); render(); };
  $('#note').textContent = 'Day-by-day record for one company: every status change on any portal and every credit / target movement, plus its credit figures at the end of each tracked day.';
  if (QH.length < 3) { $('#report').innerHTML = '<div class="empty"><p class="empty-title">Search a company</p><p class="empty-subtitle text-secondary">Type at least 3 characters of a name or a GST number and press Enter.</p></div>'; return; }
  loading();
  const qk = CD.nameKey(QH), qU = QH.toUpperCase();
  const hit = (name, gst) => (gst && gst === qU) || (qk.length >= 3 && CD.nameKey(name).includes(qk));
  const [ch, cc, l, idx] = await Promise.all([CD.allChanges(), credChanges(), credLatest(), credIndex()]);
  const events = [
    ...ch.filter((c) => hit(c.name)).map((c) => ({ at: c.at, name: c.name, stream: c.stream, what: c.type === 'STATUS CHANGED' ? `${c.role}: status ${c.from} → ${c.to}` : `${c.role}: ${c.type.toLowerCase()}${c.to ? ` (${c.to})` : ''}`, qty: null })),
    ...cc.filter((c) => hit(c.name, c.gst)).map((c) => { const [stream, , act] = SECTION[c.section] || ['', '', c.section]; return { at: c.at, name: c.name, stream, what: `${act} – ${c.item}${c.to ? ` → ${c.to.name}` : c.from ? ` ← ${c.from.name}` : ''} (${t3(c.old)} → ${t3(c.new)})`, qty: c.delta }; }),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));
  // end-of-day figures from the daily snapshots
  const keys = l.rows.filter((r) => hit(r.name, r.gst)).map((r) => r);
  const days = idx.days.map((d) => d.date).sort();
  const snaps = await Promise.all(days.map((d) => (CR['s' + d] ||= CD.getJson(`data/credits/snapshots/${d}.json`).catch(() => null))));
  const LBL = { battery: 'Credits bought', batteryTarget: 'EPR target', batteryRecycler: 'Credits used (sold)', batteryGenerated: 'Credits generated', usedOil: 'Certificates transferred', usedOilGenerated: 'Certificates generated', usedOilTarget: 'EPR target' };
  const daily = [];
  snaps.forEach((s, i) => { if (!s) return; for (const r of keys) { const v = s.rows[r.key]; if (v == null) continue; const [val, avail] = Array.isArray(v) ? v : [v, null]; daily.push({ day: days[i], name: r.name, item: r.item, what: LBL[r.section] || r.section, val, avail }); } });
  $('#report').innerHTML = `<div class="card mb-3"><div class="card-header"><h3 class="card-title">Events</h3><span class="badge bg-secondary-lt ms-auto">${events.length}</span></div>
    <div class="table-responsive"><table class="table table-sm card-table"><thead><tr><th>When</th><th>Company</th><th>Stream</th><th>What happened</th><th class="text-end">Quantity (t)</th></tr></thead><tbody>
    ${events.length ? events.slice(0, 500).map((e) => `<tr><td class="small text-nowrap">${istTime(e.at)}</td><td>${esc(e.name)}</td><td>${esc(e.stream)}</td><td>${esc(e.what)}</td><td class="text-end">${e.qty == null ? '' : `<b>${t3(e.qty)}</b>`}</td></tr>`).join('') : '<tr><td colspan="5" class="text-secondary text-center py-3">No events recorded for this company yet.</td></tr>'}
    </tbody></table></div></div>
    <div class="card"><div class="card-header"><h3 class="card-title">Credit figures at the end of each day</h3><span class="small text-secondary ms-auto">saved daily from 8 Dec 2026</span></div>
    <div class="table-responsive"><table class="table table-sm card-table"><thead><tr><th>Date</th><th>Company</th><th>Material</th><th>Figure</th><th class="text-end">Value (t)</th><th class="text-end">Net available (t)</th></tr></thead><tbody>
    ${daily.length ? daily.sort((a, b) => (a.day < b.day ? 1 : -1)).map((d) => `<tr><td class="text-nowrap">${dmy(d.day)}</td><td>${esc(d.name)}</td><td>${esc(d.item)}</td><td>${esc(d.what)}</td><td class="text-end">${t3(d.val)}</td><td class="text-end">${d.avail == null ? '' : t3(d.avail)}</td></tr>`).join('') : '<tr><td colspan="6" class="text-secondary text-center py-3">No credit figures for this company (only Battery and Used Oil publish them).</td></tr>'}
    </tbody></table></div></div>`;
}
Object.assign(TABS, { shortfall: ['Producer shortfall', tabShortfall], stock: ['Recycler credit stock', tabStock], top: ['Top buyers & sellers', tabTop], history: ['Company history', tabHistory] });

async function render() {
  if (!TABS[TAB]) TAB = 'new';
  document.querySelectorAll('#tabs .nav-link').forEach((a) => a.classList.toggle('active', a.dataset.r === TAB));
  $('#ctitle').textContent = TABS[TAB][0];
  $('#note').textContent = '';
  try { await TABS[TAB][1](); } catch (e) { $('#report').innerHTML = `<div class="alert alert-danger">Could not build the report: ${esc(e.message)}</div>`; }
}
document.querySelectorAll('#tabs .nav-link').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); TAB = a.dataset.r; history.replaceState(null, '', '#' + TAB); render(); }));
window.addEventListener('hashchange', () => { TAB = location.hash.slice(1); render(); });
const qp = new URLSearchParams(location.search).get('q'); if (qp) { Q360 = qp; TAB = 'c360'; }
render();
