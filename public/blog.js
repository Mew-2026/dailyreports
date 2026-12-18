// EPR Updates (blog.html): posts collected every hour by scripts/news.mjs into data/news/posts.json.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const istDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts));
const istLong = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ts));
const istStamp = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));

const STREAM_LABEL = { plastic: 'Plastic', battery: 'Battery', ewaste: 'E-Waste', usedOil: 'Used Oil', tyre: 'Tyre', elv: 'ELV' };
const CHIPS = [['', 'All'], ...Object.entries(STREAM_LABEL), ['general', 'General']];
const PAGE = 40;

let SUMS = {};
let POSTS = [], tab = 'latest', stream = '', shown = PAGE, updatedAt = '';

const isNew = (p) => Date.now() - new Date(p.date) < 36 * 3600e3;   // published (news) or found (notices) in the last 36 h
function dayLabel(ts) {
  const d = istDay(ts), today = istDay(Date.now()), yest = istDay(Date.now() - 86400e3);
  return d === today ? 'Today' : d === yest ? 'Yesterday' : istLong(ts);
}

function filtered() {
  const q = $('#q').value.trim().toLowerCase();
  const type = $('#type').value;
  return POSTS.filter((p) => {
    if (tab === 'latest' ? p.baseline : p.type !== 'official') return false;
    if (tab === 'latest' && type && p.type !== type) return false;
    if (stream === 'general' ? p.streams.length : stream && !p.streams.includes(stream)) return false;
    const s = SUMS[p.id];
    return !q || `${p.title} ${p.source} ${s ? `${s.subject || ''} ${(s.points || []).join(' ')}` : ''}`.toLowerCase().includes(q);
  });
}

// key points read from the notice PDF (scripts/notice-summary.mjs): subject, notice date, dates mentioned, 2-3 key sentences
const sameText = (a, b) => a.toLowerCase().replace(/[^a-z0-9]/g, '').includes(b.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40));
function summaryHtml(p) {
  const s = SUMS[p.id];
  if (!s) return `<div class="blog-sum text-secondary small fst-italic">Key points will appear here after the next check reads this notice.</div>`;
  if (s.error || (!s.subject && !(s.points || []).length)) return '';
  const subject = s.subject && !sameText(p.title, s.subject) ? `<div><span class="text-secondary">Subject:</span> ${esc(s.subject)}</div>` : '';
  const pts = (s.points || []).length ? `<ul class="mb-1 ps-3">${s.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const dates = (s.dates || []).length ? `<div class="d-flex flex-wrap gap-1 align-items-center"><span class="text-secondary">Dates mentioned:</span>${s.dates.map((d) => `<span class="badge bg-yellow-lt">${esc(d)}</span>`).join('')}</div>` : '';
  return `<div class="blog-sum small">
    <div class="blog-sum-head"><i class="ti ti-list-details me-1"></i>Key points${s.date ? ` · notice dated ${esc(s.date)}` : ''}</div>
    ${subject}${pts}${dates}
    <div class="text-secondary blog-sum-note">Picked out automatically from the ${s.method === 'ocr' ? 'scanned ' : ''}PDF${s.method === 'ocr' ? ' by text recognition' : ''}; check the notice itself before acting on it.</div>
  </div>`;
}

function item(p) {
  const official = p.type === 'official';
  const tags = (p.streams.length ? p.streams : ['general']).map((s) => `<span class="badge bg-secondary-lt">${esc(STREAM_LABEL[s] || 'General')}</span>`).join(' ');
  const when = tab === 'docs' && p.baseline ? 'on the portal' : istStamp(p.date);
  return `<div class="list-group-item blog-item" id="p-${esc(p.id)}">
    <div class="d-flex gap-3">
      <span class="avatar avatar-sm ${official ? 'bg-green-lt' : 'bg-blue-lt'}"><i class="ti ${official ? 'ti-file-certificate' : 'ti-news'}"></i></span>
      <div class="flex-fill min-w-0">
        <div class="d-flex flex-wrap gap-1 mb-1">
          <span class="badge ${official ? 'bg-green text-green-fg' : 'bg-blue-lt'}">${official ? 'Official notice' : 'News'}</span>
          ${tags}${!p.baseline && isNew(p) ? ' <span class="badge bg-red text-red-fg">New</span>' : ''}
        </div>
        <a class="blog-title" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}${official ? ' <i class="ti ti-file-type-pdf"></i>' : ''}</a>
        <div class="small text-secondary mt-1">${esc(p.source)} · ${esc(when)}</div>
        ${official ? summaryHtml(p) : ''}
      </div>
      <button class="btn btn-ghost-secondary btn-icon btn-sm copy-one" data-id="${esc(p.id)}" title="Copy a link to this update"><i class="ti ti-link"></i></button>
    </div>
  </div>`;
}

function render() {
  const rows = filtered();
  const list = $('#list');
  if (!rows.length) {
    list.innerHTML = `<div class="list-group-item text-secondary text-center py-4">No updates match these filters.</div>`;
    $('#more').hidden = true;
    return;
  }
  let html = '', last = '';
  if (tab === 'docs') {
    // grouped by portal; new notices (found after the first look) first
    const by = {};
    for (const p of rows) (by[p.source] ||= []).push(p);
    for (const [src, list2] of Object.entries(by)) {
      list2.sort((a, b) => (!!a.baseline - !!b.baseline) || (b.date || '').localeCompare(a.date || ''));
      html += `<div class="list-group-header sticky-top">${esc(src)} · ${list2.length}</div>` + list2.map(item).join('');
    }
    $('#more').hidden = true;
  } else {
    for (const p of rows.slice(0, shown)) {
      const lab = dayLabel(p.date);
      if (lab !== last) { html += `<div class="list-group-header sticky-top">${esc(lab)}</div>`; last = lab; }
      html += item(p);
    }
    $('#more').hidden = rows.length <= shown;
  }
  list.innerHTML = html;
}

function renderKpis() {
  const live = POSTS.filter((p) => !p.baseline);
  const week = live.filter((p) => Date.now() - new Date(p.date) < 7 * 86400e3);
  const today = live.filter((p) => istDay(p.date) === istDay(Date.now()));
  const docs = POSTS.filter((p) => p.type === 'official');
  const k = (v, label, icon, cls) => `<div class="col-6 col-lg-3"><div class="card card-sm"><div class="card-body d-flex align-items-center gap-3">
    <span class="avatar ${cls}"><i class="ti ${icon}"></i></span><div><div class="h2 mb-0">${v}</div><div class="text-secondary small">${label}</div></div></div></div></div>`;
  $('#kpis').innerHTML = k(today.length, 'updates today', 'ti-bell', 'bg-red-lt')
    + k(week.length, 'updates in the last 7 days', 'ti-calendar-week', 'bg-blue-lt')
    + k(live.filter((p) => p.type === 'official').length, 'new official notices found', 'ti-file-certificate', 'bg-green-lt')
    + k(docs.length, 'portal documents tracked', 'ti-files', 'bg-secondary-lt');
  $('#cnt-latest').textContent = live.length;
  $('#cnt-docs').textContent = docs.length;
  $('#status').textContent = updatedAt ? `Last new update added ${istStamp(updatedAt)} · checked every 30 minutes, 10:00 to 19:00 IST, and at 23:30` : '';
}

function renderChips() {
  $('#chips').innerHTML = CHIPS.map(([id, label]) => `<button class="btn btn-sm ${id === stream ? 'btn-primary' : 'btn-outline-secondary'}" data-s="${id}">${label}</button>`).join('');
}

function copy(text, btn) {
  navigator.clipboard?.writeText(text).then(() => {
    const old = btn.innerHTML; btn.innerHTML = '<i class="ti ti-check"></i>' + (btn.textContent.trim() ? ' Copied' : '');
    setTimeout(() => { btn.innerHTML = old; }, 1500);
  });
}

// ---------- events ----------
document.querySelectorAll('[data-tab]').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  tab = a.dataset.tab; shown = PAGE;
  document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === a));
  $('#type').hidden = tab === 'docs';
  render();
}));
$('#chips').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (!b) return; stream = b.dataset.s; shown = PAGE; renderChips(); render(); });
$('#type').addEventListener('change', () => { shown = PAGE; render(); });
$('#q').addEventListener('input', () => { shown = PAGE; render(); });
$('#more button').addEventListener('click', () => { shown += PAGE; render(); });
$('#list').addEventListener('click', (e) => {
  const b = e.target.closest('.copy-one'); if (!b) return;
  copy(`${location.origin}${location.pathname}#p-${b.dataset.id}`, b);
});
$('#copypage').addEventListener('click', (e) => copy(`${location.origin}${location.pathname}`, e.currentTarget));

function setThemeIcon() { $('#theme').innerHTML = `<i class="ti ${document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'ti-sun' : 'ti-moon'}"></i>`; }
$('#theme').addEventListener('click', () => {
  const t = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-bs-theme', t); localStorage.setItem('theme', t); setThemeIcon();
});

(async function init() {
  setThemeIcon(); renderChips();
  $('#list').innerHTML = '<div class="list-group-item text-secondary text-center py-4">Loading updates…</div>';
  try {
    const d = await fetch('data/news/posts.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
    POSTS = d.posts || []; updatedAt = d.updatedAt;
    SUMS = (await fetch('data/news/summaries.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))) || {};
  } catch (e) {
    $('#list').innerHTML = `<div class="list-group-item text-danger text-center py-4">Could not load the updates (${esc(e.message)}).</div>`;
    return;
  }
  renderKpis();
  // link to one update: open the tab it is in, show it and highlight it
  const hit = location.hash.startsWith('#p-') && POSTS.find((p) => `#p-${p.id}` === location.hash);
  if (hit) {
    if (hit.baseline) document.querySelector('[data-tab="docs"]').click();
    else { const rows = filtered(); shown = Math.max(PAGE, rows.indexOf(hit) + 1); }
  }
  render();
  if (hit) { const el = document.getElementById(`p-${hit.id}`); el?.classList.add('blog-hit'); el?.scrollIntoView({ block: 'center' }); }
})();
