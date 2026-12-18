// Home page: headline figures, a card per portal, today's changes across portals and a company search over every list.
// Reads only the small index / cards-history / today's-changes files; the full company lists load on the first search.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n == null || isNaN(n) ? '–' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 }));
const istTime = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));
const istClock = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(ts));
const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const getJson = (p) => fetch(p, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const STATUS_BADGE = (s) => (/grant|issued|approved|registered|active|valid/i.test(s) ? 'bg-green-lt' : /reject|cancel|revok|suspend|expired|not approved/i.test(s) ? 'bg-red-lt'
  : /incomplete|pending at applicant|clarif|deficien|return/i.test(s) ? 'bg-orange-lt' : 'bg-blue-lt');
const badge = (t, cls) => `<span class="badge ${cls}">${esc(t)}</span>`;

// Used Oil's figures come from its own dashboard cards (tab|card)
const USED_OIL = [
  { tab: 'Producers', label: 'Producers' }, { tab: 'Recyclers', label: 'Recyclers' }, { tab: 'Collection Agents', label: 'Collection Agents' },
  { tab: 'Used Oil Importer', label: 'Importers' }, { tab: 'Collection Agent1', label: 'Collection Agent1' },
];
const IDS = Object.keys(window.STREAMS);
const dirOf = (id) => (id === 'usedOil' ? 'data/' : window.STREAMS[id].dir);
const linkTo = (id, extra = '') => { const h = window.STREAMS[id].href; return extra ? `${h}${h.includes('?') ? '&' : '?'}${extra}` : h; };

// one portal's headline: [{ label, main, sub }] and the word for the main figure
function headline(id, hist) {
  const s = window.STREAMS[id];
  if (!hist) return { word: '', rows: [] };
  if (id === 'usedOil') return {
    word: 'granted',
    rows: USED_OIL.map((c) => ({ label: c.label, main: hist[`${c.tab}|Granted (Total)`], sub: hist[`${c.tab}|Applications Received (Total)`] != null ? `${fmt(hist[`${c.tab}|Applications Received (Total)`])} applied` : '' }))
      .filter((r) => r.main != null),
  };
  const sm = s.summary;
  if (!sm || !s.categories) return { word: '', rows: [] };
  return {
    word: sm.mainLabel || sm.main.toLowerCase(),
    rows: s.categories.map((c) => {
      const v = (col) => hist[`${sm.table}|${c.section}|${col}`];
      const sub = sm.sub.map((col) => (v(col) ? `${fmt(v(col))} ${col.toLowerCase()}` : '')).filter(Boolean).join(' · ');
      return { label: c.label, main: v(sm.main), sub };
    }).filter((r) => r.main != null),
  };
}

let DATA = {};
async function load() {
  const today = istToday();
  await Promise.all(IDS.map(async (id) => {
    const dir = dirOf(id);
    const [idx, hist] = await Promise.all([getJson(`${dir}index.json`), id === 'credits' ? null : getJson(`${dir}cards-history.json`)]);
    const todayCount = idx?.days?.find((d) => d.date === today)?.count || 0;
    const ch = idx?.days?.some((d) => d.date === today) ? await getJson(`${dir}changes/${today}.json`) : null;
    const lastHist = hist ? hist[Object.keys(hist).sort().pop()] : null;
    DATA[id] = { idx, hist: lastHist, todayCount, changes: ch?.changes || [] };
  }));
}

function renderKpis() {
  const vals = Object.values(DATA);
  const changes = vals.reduce((a, d) => a + d.todayCount, 0);
  const registered = IDS.filter((id) => id !== 'credits').reduce((a, id) => a + headline(id, DATA[id].hist).rows.reduce((b, r) => b + (r.main || 0), 0), 0);
  const last = vals.map((d) => d.idx?.updatedAt).filter(Boolean).sort().pop();
  const now = new Date(), m = ((now.getTime() / 60000 + 330) % 1440), n = m < 600 ? 600 : m >= 1410 ? 2040 : m >= 1140 ? 1410 : (Math.floor(m / 30) + 1) * 30, next = new Date(now.getTime() + (n - m) * 60000);   // scripts/schedule.mjs
  const k = (icon, v, l, cls = '') => `<div class="col-6 col-lg-3"><div class="card card-sm h-100"><div class="card-body d-flex align-items-center gap-3">
    <span class="avatar ${cls}"><i class="ti ${icon}"></i></span><div><div class="h2 mb-0">${v}</div><div class="small text-secondary">${l}</div></div></div></div></div>`;
  $('#kpis').innerHTML = k('ti-bolt', fmt(changes), 'changes recorded today', changes ? 'bg-red-lt' : 'bg-secondary-lt')
    + k('ti-building-factory-2', fmt(registered), 'registrations granted across portals', 'bg-green-lt')
    + k('ti-clock', last ? istClock(last) : '–', last ? `last change recorded · ${istTime(last).split(',')[0]}` : 'no data yet', 'bg-blue-lt')
    + k('ti-calendar-time', istClock(next), 'next automatic check', 'bg-purple-lt');
}

function renderStreams() {
  $('#streams').innerHTML = IDS.map((id) => {
    const s = window.STREAMS[id], d = DATA[id];
    const n = d.todayCount;
    const h = headline(id, d.hist);
    const total = h.rows.reduce((a, r) => a + (r.main || 0), 0);
    const body = id === 'credits'
      ? `<div class="text-secondary small mb-2">Battery credit transfers (recycler → producer), credits bought, targets generated and Used Oil certificates transferred, worked out from the portals' running totals at each check.</div>`
      : `<div class="d-flex align-items-baseline gap-2 mb-2"><span class="h1 mb-0">${fmt(total)}</span><span class="text-secondary small">${esc(h.word)}</span></div>
         <div class="home-cats">${h.rows.map((r) => `<div class="d-flex gap-2 small"><span class="text-secondary text-truncate">${esc(r.label)}</span><span class="ms-auto fw-semibold">${fmt(r.main)}</span></div>
           ${r.sub ? `<div class="small text-secondary home-sub">${esc(r.sub)}</div>` : ''}`).join('')}</div>`;
    const last = d.idx?.updatedAt;
    return `<div class="col-md-6 col-xl-4"><a class="card home-stream h-100 text-reset text-decoration-none" href="${linkTo(id)}">
      <div class="card-header"><h3 class="card-title d-flex align-items-center gap-2"><span class="avatar avatar-sm"><i class="ti ${s.icon}"></i></span>${esc(s.label)}</h3>
        <span class="ms-auto">${n ? badge(`${n} change${n > 1 ? 's' : ''} today`, 'bg-red text-white') : badge('no change today', 'bg-secondary-lt')}</span></div>
      <div class="card-body">${body}</div>
      <div class="card-footer d-flex small text-secondary"><span>${last ? `Last change ${istTime(last)}` : 'Not checked yet'}</span><span class="ms-auto text-primary">Open <i class="ti ti-arrow-right"></i></span></div>
    </a></div>`;
  }).join('');
}

function renderFeed() {
  const all = IDS.flatMap((id) => DATA[id].changes.map((x) => ({ ...x, id }))).sort((a, b) => (a.at < b.at ? 1 : -1));
  $('#feedcount').textContent = all.length ? `${fmt(all.length)} today` : '';
  const MAX = 30;
  const detail = (x) => {
    const o = x.oldStatus ?? x.old, n = x.status ?? x.new;
    if (x.type === 'STATUS CHANGED' || /CHANGED/.test(x.type)) return `${esc(o ?? '')} <i class="ti ti-arrow-right"></i> ${esc(n ?? '')}`;
    if (x.delta != null) return `+${Number(x.delta).toLocaleString('en-IN', { maximumFractionDigits: 3 })} t`;
    return n ? (x.status ? badge(n, STATUS_BADGE(n)) : esc(n)) : '';
  };
  $('#feed').innerHTML = all.length
    ? `<thead><tr><th>Time</th><th>Portal</th><th>Change</th><th>Name</th><th>List</th><th>Details</th></tr></thead><tbody>${all.slice(0, MAX).map((x) => `<tr>
        <td class="text-nowrap text-secondary small">${istClock(x.at)}</td>
        <td><a href="${linkTo(x.id)}" class="text-reset text-nowrap"><i class="ti ${window.STREAMS[x.id].icon} me-1"></i>${esc(window.STREAMS[x.id].label)}</a></td>
        <td>${badge(x.type, x.type.startsWith('NEW') ? 'bg-green-lt' : x.type === 'REMOVED' ? 'bg-red-lt' : 'bg-yellow-lt')}</td>
        <td class="fw-semibold">${esc(x.name)}</td><td class="small text-secondary">${esc(x.section || '')}${x.state && !/Summary|Dashboard/.test(x.section) ? ` · ${esc(x.state)}` : ''}</td>
        <td class="small">${detail(x)}</td></tr>`).join('')}</tbody>`
      + (all.length > MAX ? `<tfoot><tr><td colspan="6" class="small text-secondary">Latest ${MAX} of ${fmt(all.length)}; open a portal for its full daily report.</td></tr></tfoot>` : '')
    : '<tbody><tr><td class="text-center text-secondary py-4">No changes recorded yet today.</td></tr></tbody>';
}

// ---------- search across every portal (lists load on first use) ----------
let INDEX = null, loadingIndex = null;
function buildIndex() {
  loadingIndex = loadingIndex || (async () => {
    $('#searchnote').textContent = 'Loading the company lists of every portal (once)…';
    const out = [];
    await Promise.all(IDS.filter((id) => id !== 'credits').map(async (id) => {
      const l = await getJson(`${dirOf(id)}latest.json`);
      const cats = id === 'usedOil' ? null : Object.fromEntries((window.STREAMS[id].categories || []).map((c) => [c.section, c.label]));
      for (const r of (id === 'usedOil' ? l?.apps : l?.regs) || []) {
        const name = id === 'usedOil' ? r.unit : r.name;
        out.push({ id, name, cat: r.category, catLabel: cats?.[r.category] || r.category, state: r.state || '', status: r.status || '', gst: r.gst || '', cid: r.cid || '',
          key: `${name} ${r.gst || ''} ${r.cid || ''}`.toLowerCase() });
      }
    }));
    INDEX = out;
    $('#searchnote').textContent = `${fmt(out.length)} listings searchable`;
  })();
  return loadingIndex;
}
let timer;
function search() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const q = $('#hq').value.trim().toLowerCase();
    const box = $('#hresults');
    if (q.length < 3) { box.hidden = true; return; }
    box.hidden = false;
    if (!INDEX) { box.innerHTML = '<div class="text-secondary small"><span class="spinner-border spinner-border-sm me-2"></span>Loading…</div>'; await buildIndex(); }
    if ($('#hq').value.trim().toLowerCase() !== q) return;
    const hits = INDEX.filter((r) => r.key.includes(q));
    const MAX = 50;
    const byStream = {}; for (const h of hits) byStream[h.id] = (byStream[h.id] || 0) + 1;
    box.innerHTML = hits.length
      ? `<div class="d-flex flex-wrap gap-2 mb-2">${Object.entries(byStream).map(([id, n]) => badge(`${window.STREAMS[id].label}: ${fmt(n)}`, 'bg-blue-lt')).join('')}</div>
        <div class="table-responsive"><table class="table table-sm table-vcenter mb-0"><thead><tr><th>Company</th><th>Portal</th><th>List</th><th>State</th><th>Status</th><th>GST No</th><th>Company ID</th></tr></thead><tbody>
        ${hits.slice(0, MAX).map((r) => `<tr class="home-hit" data-href="${esc(linkTo(r.id, `cat=${encodeURIComponent(r.cat)}&q=${encodeURIComponent(r.name)}`))}#apps">
          <td class="fw-semibold">${esc(r.name)}</td><td class="text-nowrap"><i class="ti ${window.STREAMS[r.id].icon} me-1"></i>${esc(window.STREAMS[r.id].label)}</td>
          <td class="small">${esc(r.catLabel)}</td><td class="small">${esc(r.state)}</td><td>${r.status ? badge(r.status, STATUS_BADGE(r.status)) : ''}</td>
          <td class="font-monospace small">${esc(r.gst)}</td><td class="font-monospace small">${esc(r.cid)}</td></tr>`).join('')}</tbody></table></div>
        ${hits.length > MAX ? `<div class="small text-secondary mt-2">First ${MAX} of ${fmt(hits.length)} matches; type more to narrow.</div>` : ''}`
      : '<div class="text-secondary small">No company matches.</div>';
    box.querySelectorAll('.home-hit').forEach((tr) => tr.onclick = () => { (window.Router ? window.Router.go : (u) => { location.href = u; })(tr.dataset.href); });
  }, 200);
}
$('#hq').addEventListener('input', search);

// ---------- theme + "Check portal now" (same as the other pages) ----------
function setThemeIcon() { $('#theme').innerHTML = `<i class="ti ${document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'ti-sun' : 'ti-moon'}"></i>`; }
$('#theme').addEventListener('click', () => {
  const t = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-bs-theme', t); localStorage.setItem('theme', t); setThemeIcon();
});
setThemeIcon();
const nameOf = (k) => (window.STREAMS[k] || {}).label || k;
const portalSummary = (r) => Object.entries(r.portals || {}).filter(([, v]) => v.changes).map(([k, v]) => `${nameOf(k)} ${v.changes}`).join(', ');
const portalErrors = (r) => Object.entries(r.portals || {}).filter(([, v]) => !v.ok).map(([k, v]) => ` ${nameOf(k)} failed: ${v.error}`).join('');
function runMsg(text, cls = '') {
  for (const id of ['#runmsg', '#runmsg-sm']) { $(id).textContent = text; $(id).classList.remove('ok', 'err'); if (cls) $(id).classList.add(cls); }
}
async function waitForDeploy(publishedAt) {
  const idxFiles = IDS.map((id) => `${dirOf(id)}index.json`);
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    for (const p of idxFiles) { const idx = await getJson(`${p}?t=${Date.now()}`); if (idx?.updatedAt >= publishedAt) return true; }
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

// latest 5 EPR updates (news + new official notices) from the blog
async function renderNews() {
  const d = await getJson('data/news/posts.json');
  const posts = (d?.posts || []).filter((p) => !p.baseline).slice(0, 5);
  if (!posts.length) return;
  const LBL = { plastic: 'Plastic', battery: 'Battery', ewaste: 'E-Waste', usedOil: 'Used Oil', tyre: 'Tyre', elv: 'ELV' };
  $('#newslist').innerHTML = posts.map((p) => {
    const official = p.type === 'official';
    return `<div class="list-group-item py-2"><div class="d-flex gap-2 align-items-start">
      <span class="badge ${official ? 'bg-green text-green-fg' : 'bg-blue-lt'} mt-1">${official ? 'Official' : 'News'}</span>
      <div class="min-w-0"><a class="blog-title" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a>
      <div class="small text-secondary">${esc(p.source)} · ${esc(istTime(p.date))}${p.streams.length ? ' · ' + p.streams.map((s) => esc(LBL[s] || s)).join(', ') : ''}</div></div>
    </div></div>`;
  }).join('');
  $('#newscard').hidden = false;
}

// changes in the last 7 days for the companies on this browser's watchlist
async function renderWatch() {
  const CD = window.CompanyData, wl = CD?.watch.list() || [];
  if (!wl.length) return;
  const day = (n) => CD.istDay(Date.now() - n * 86400000);
  const [ents, ch] = await Promise.all([CD.allLatest(), CD.allChanges(day(6), day(0))]);
  const keys = new Set(wl.map((w) => w.k));
  const names = new Set(ents.filter((e) => keys.has(CD.companyKey(e)) || keys.has('NAME:' + CD.nameKey(e.name))).map((e) => CD.nameKey(e.name)));
  const recent = ch.filter((c) => names.has(CD.nameKey(c.name))).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 10);
  const t = (ts) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));
  const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  document.getElementById('watchlist').innerHTML = recent.length
    ? recent.map((c) => `<div class="list-group-item small"><span class="text-secondary">${t(c.at)}</span> · <b>${e(c.name)}</b> · ${e(c.stream)} ${e(c.role)}: ${c.type === 'STATUS CHANGED' ? `${e(c.from)} → ${e(c.to)}` : e(c.type.toLowerCase())}</div>`).join('')
    : `<div class="list-group-item small text-secondary">No changes in the last 7 days for the ${wl.length} compan${wl.length === 1 ? 'y' : 'ies'} you follow.</div>`;
  document.getElementById('watchcard').hidden = false;
}

(async function init() {
  renderNews();
  renderWatch().catch(() => {});
  await load();
  renderKpis(); renderStreams(); renderFeed();
})();
