// Waste-stream switch (Used Oil | Battery | Plastic | …) shown in the top bar of every page.
(function () {
  const cur = new URLSearchParams(location.search).get('s') || document.body.dataset.stream || 'usedOil';
  const el = document.getElementById('streams-nav');
  if (!el || !window.STREAMS) return;
  el.innerHTML = Object.entries(window.STREAMS).map(([id, s]) =>
    `<a class="btn${id === cur ? ' active' : ''}" href="${s.href}"><i class="ti ${s.icon} me-1"></i>${s.label}</a>`).join('');
})();
