// Shared pop-up for clickable cards (native <dialog>: Esc, the × button or a click outside closes it).
(function () {
  let dlg;
  function ensure() {
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.className = 'pop card';
    dlg.innerHTML = `<div class="card-header pop-head"><h3 class="card-title pop-title"></h3>
      <button type="button" class="btn-close ms-auto" aria-label="Close"></button></div>
      <div class="card-body pop-body"></div><div class="card-footer pop-foot"></div>`;
    document.body.appendChild(dlg);
    dlg.querySelector('.btn-close').onclick = () => dlg.close();
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });   // backdrop
    return dlg;
  }
  // open({ title, html, actions: [{ label, icon, onClick }] })
  function open({ title, html, actions = [] }) {
    const d = ensure();
    d.querySelector('.pop-title').innerHTML = title;
    d.querySelector('.pop-body').innerHTML = html;
    const foot = d.querySelector('.pop-foot');
    foot.hidden = !actions.length;
    foot.innerHTML = '';
    for (const a of actions) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-primary';
      b.innerHTML = `${a.icon ? `<i class="ti ${a.icon} me-1"></i>` : ''}${a.label}`;
      b.onclick = () => { d.close(); a.onClick(); };
      foot.appendChild(b);
    }
    if (!d.open) d.showModal();
    d.querySelector('.pop-body').scrollTop = 0;
  }
  // make every element matching `selector` inside `root` open a pop-up: handler(el) -> open() options
  function bind(root, selector, handler) {
    root.querySelectorAll(selector).forEach((el) => {
      el.classList.add('pop-card'); el.tabIndex = 0; el.setAttribute('role', 'button');
      el.title = 'Click for details';
      const go = () => open(handler(el));
      el.onclick = go;
      el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    });
  }
  // small helpers for pop-up content
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // counts -> table with share bars: rows [[label, n], ...]
  function breakdown(title, rows, total, max = 12) {
    if (!rows.length) return '';
    const shown = rows.slice(0, max), rest = rows.slice(max).reduce((a, [, n]) => a + n, 0);
    if (rest) shown.push([`${rows.length - max} more`, rest]);
    return `<div class="pop-sec">${esc(title)}</div><table class="table table-sm pop-table mb-3"><tbody>${shown.map(([k, n]) => {
      const pct = total ? Math.round((n / total) * 100) : 0;
      return `<tr><td>${k}</td><td class="text-end text-nowrap fw-semibold">${n.toLocaleString('en-IN')}</td>
        <td class="pop-barcell"><div class="pop-bar"><span style="width:${pct}%"></span></div></td><td class="text-end text-secondary small">${pct}%</td></tr>`;
    }).join('')}</tbody></table>`;
  }
  const countBy = (list, f) => {
    const m = new Map(); for (const x of list) { const k = f(x) || '–'; m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  window.Popup = { open, bind, breakdown, countBy };
})();
