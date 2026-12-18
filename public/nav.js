// Left sidebar shown on every page: home, the six waste streams, the reports (with their sub-reports) and EPR Updates.
// On small screens it slides in from the left via the menu button added to the top bar.
// window.NavBuild() rebuilds it for the current page (router.js calls it after swapping pages in place).
(function () {
  if (!window.STREAMS) return;
  const S = window.STREAMS;
  let setOpen = () => {}, mark = () => {};
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setOpen(false); });
  window.addEventListener("hashchange", () => mark());

  function build() {
  const oldAside = document.getElementById("app-sidebar");
  const keepScroll = oldAside?.querySelector(".sb-nav")?.scrollTop || 0;
  oldAside?.remove(); document.querySelector(".sb-backdrop")?.remove();
  const cur = new URLSearchParams(location.search).get('s') || document.body.dataset.stream || 'usedOil';
  const page = location.pathname.split('/').pop() || 'index.html';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const REPORTS = [['ewaste', 'E-Waste', 'ti-device-desktop'], ['battery', 'Battery', 'ti-battery-charging'], ['usedoil', 'Used Oil', 'ti-droplet'], ['tyre', 'Tyre', 'ti-wheel'], ['elv', 'ELV', 'ti-car-crash'], ['plastic', 'Plastic', 'ti-bottle']];
  const CREDITS = [['lead', 'Battery – Lead report', 'ti-battery-charging'], ['uocredit', 'Used Oil – credit report', 'ti-droplet'], ['credits', 'Credit log (all movements)', 'ti-list-details']];
  const COMPANIES = [['new', 'New companies', 'ti-sparkles'], ['status', 'Status changes', 'ti-arrows-shuffle'], ['stuck', 'Stuck applications', 'ti-hourglass'],
    ['c360', 'Company 360', 'ti-search'], ['states', 'State-wise', 'ti-map-2'], ['capacity', 'Recycler capacity', 'ti-gauge'],
    ['shortfall', 'Producer shortfall', 'ti-chart-arrows-vertical'], ['stock', 'Recycler credit stock', 'ti-packages'],
    ['top', 'Top buyers & sellers', 'ti-trophy'], ['history', 'Company history', 'ti-timeline'], ['watch', 'Watchlist', 'ti-star']];

  const item = (id, label, icon, href, subs) => {
    const on = id === cur;
    let html = `<li class="sb-item${on ? ' active' : ''}"><a class="sb-link" href="${href}"${on ? ' aria-current="page"' : ''}><i class="ti ${icon}"></i><span>${esc(label)}</span></a>`;
    if (subs && on) html += `<ul class="sb-sub">${subs.map(([h, l, ic]) => `<li><a class="sb-sublink" data-h="${h}" href="${href}#${h}"><i class="ti ${ic}"></i><span>${esc(l)}</span></a></li>`).join('')}</ul>`;
    return html + '</li>';
  };
  const group = (title, items) => `<div class="sb-group"><div class="sb-title">${title}</div><ul class="sb-list">${items.join('')}</ul></div>`;
  const streams = ['usedOil', 'battery', 'tyre', 'elv', 'plastic', 'ewaste'].filter((k) => S[k]).map((k) => item(k, S[k].label, S[k].icon, S[k].href));

  const aside = document.createElement('aside');
  aside.className = 'app-sidebar d-print-none';
  aside.id = 'app-sidebar';
  aside.innerHTML = `
    <a class="sb-brand" href="./"><span class="brand-mark brand-battery"><i class="ti ti-recycle"></i></span>
      <span><span class="d-block lh-1 fw-bold">CPCB EPR Tracker</span><small>Daily changes · all portals</small></span></a>
    <nav class="sb-nav" aria-label="Main">
      ${group('Overview', [item('home', 'Home', 'ti-home', './')])}
      ${group('Waste streams', streams)}
      ${group('Reports', [
        item('reports', 'Daily Reports', 'ti-report', 'reports.html', REPORTS),
        item('credits', 'Credit Transfers', 'ti-arrows-exchange', 'credits.html', CREDITS),
        item('companies', 'Companies', 'ti-building', 'companies.html', COMPANIES),
      ])}
      ${group('News', [item('news', 'EPR Updates', 'ti-news', 'blog.html')])}
    </nav>
    <div class="sb-foot"><i class="ti ti-clock me-1"></i>Portals checked every 30 minutes, 10:00 to 19:00 IST, and at 23:30</div>`;
  const backdrop = document.createElement('div');
  backdrop.className = 'sb-backdrop d-print-none';
  document.body.prepend(aside);
  document.body.prepend(backdrop);
  aside.querySelector(".sb-nav").scrollTop = keepScroll;
  document.body.classList.add('has-sidebar');

  // the old stream buttons in the top bar are replaced by the sidebar
  const old = document.getElementById('streams-nav');
  if (old) { old.innerHTML = ''; old.className = 'me-auto'; }

  // menu button for small screens
  const bar = document.querySelector('.page > header.navbar .container-xl');
  setOpen = (open) => { document.body.classList.toggle('sb-open', open); document.querySelector('.sb-toggle')?.setAttribute('aria-expanded', String(open)); };
  if (bar && !bar.querySelector('.sb-toggle')) {
    const b = document.createElement('button');
    b.className = 'btn btn-ghost-secondary btn-icon sb-toggle me-2';
    b.title = 'Menu'; b.setAttribute('aria-controls', 'app-sidebar'); b.setAttribute('aria-expanded', 'false');
    b.innerHTML = '<i class="ti ti-menu-2"></i>';
    bar.prepend(b);
    b.addEventListener('click', () => setOpen(!document.body.classList.contains('sb-open')));
  }
  backdrop.addEventListener('click', () => setOpen(false));
  aside.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });

  // sub-report links on the same page switch the tab without reloading; keep the highlight in step with the page's own tabs
  mark = () => {
    const h = location.hash.slice(1);
    const subs = [...aside.querySelectorAll('.sb-sublink')];
    const hit = subs.find((a) => a.dataset.h === h) || subs[0];
    subs.forEach((a) => a.classList.toggle('active', a === hit));
  };
  aside.querySelectorAll('.sb-sublink').forEach((a) => {
    if (a.getAttribute('href').split('#')[0] !== page) return;
    a.addEventListener('click', (e) => {
      const tab = document.querySelector(`#tabs .nav-link[data-r="${a.dataset.h}"]`);
      if (tab) { e.preventDefault(); tab.click(); mark(); }
    });
  });
  document.getElementById('tabs')?.addEventListener('click', () => setTimeout(mark, 0));
  mark();
  }
  window.NavBuild = build;
  build();
})();
