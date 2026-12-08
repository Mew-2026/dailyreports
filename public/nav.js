// Waste-stream switch (Used Oil | Battery | Plastic | …) shown in the top bar of every page, plus the EPR Updates blog.
(function () {
  const cur = new URLSearchParams(location.search).get('s') || document.body.dataset.stream || 'usedOil';
  const el = document.getElementById('streams-nav');
  if (!el || !window.STREAMS) return;
  const links = [...Object.entries(window.STREAMS), ['reports', { label: 'Daily Reports', icon: 'ti-report', href: 'reports.html' }], ['companies', { label: 'Companies', icon: 'ti-building', href: 'companies.html' }], ['news', { label: 'EPR Updates', icon: 'ti-news', href: 'blog.html' }]];
  el.innerHTML = links.map(([id, s]) =>
    `<a class="btn${id === cur ? ' active' : ''}" href="${s.href}"><i class="ti ${s.icon} me-1"></i>${s.label}</a>`).join('');
})();
