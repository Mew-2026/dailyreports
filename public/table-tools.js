// Excel-style column filters, optional pagination and progressive rendering for the big data tables.
// state = TT.state()  ->  { filters: { key: Set(allowed values) }, size: 25 (default) | 50 | 100 | 200 | 'all', page: 1 }
(function () {
  const BLANK = '(Blanks)';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (v) => { const s = String(v ?? '').trim(); return s || BLANK; };
  const state = () => ({ filters: {}, size: 25, page: 1, sig: '' });

  // rows that pass every column filter (except `skip`, used to list a column's own choices like Excel does)
  function filterRows(rows, st, valOf, skip) {
    const keys = Object.keys(st.filters).filter((k) => k !== skip);
    if (!keys.length) return rows;
    return rows.filter((r) => keys.every((k) => st.filters[k].has(norm(valOf(r, k)))));
  }
  // header cell: label (click = sort) + filter button
  function th(k, label, st, arrow = '', filterable = true) {
    const on = st.filters[k] ? ' on' : '';
    return `<th data-k="${esc(k)}"><span class="th-wrap"><span class="th-sort">${label}${arrow}</span>${filterable
      ? `<button type="button" class="th-filter${on}" data-fk="${esc(k)}" title="Filter ${esc(String(label).replace(/<[^>]+>/g, ''))}" aria-label="Filter column"><i class="ti ${on ? 'ti-filter-filled' : 'ti-filter'}"></i></button>` : ''}</span></th>`;
  }

  // ---------- the drop-down menu ----------
  let menu;
  function closeMenu() { if (menu) { menu.remove(); menu = null; document.removeEventListener('mousedown', outside, true); } }
  function outside(e) { if (menu && !menu.contains(e.target) && !e.target.closest('.th-filter')) closeMenu(); }
  // opts: { key, label, values: [[value, count]], st, onApply(), onSort(dir), numeric }
  function openMenu(btn, o) {
    closeMenu();
    const cur = o.st.filters[o.key];                        // Set or undefined (= everything)
    const picked = new Set(cur ? [...cur] : o.values.map(([v]) => v));
    menu = document.createElement('div');
    menu.className = 'tt-menu card';
    menu.innerHTML = `<div class="tt-sorts">
        <button type="button" class="tt-item" data-sort="1"><i class="ti ti-sort-ascending-letters"></i>Sort A → Z</button>
        <button type="button" class="tt-item" data-sort="-1"><i class="ti ti-sort-descending-letters"></i>Sort Z → A</button>
        <button type="button" class="tt-item" data-clear ${cur ? '' : 'disabled'}><i class="ti ti-filter-off"></i>Clear filter from "${esc(o.label)}"</button></div>
      <div class="tt-search"><input type="search" class="form-control form-control-sm" placeholder="Search"></div>
      <div class="tt-list"></div>
      <div class="tt-foot"><span class="tt-note small text-secondary"></span><span class="ms-auto"></span>
        <button type="button" class="btn btn-sm" data-cancel>Cancel</button><button type="button" class="btn btn-sm btn-primary" data-ok>OK</button></div>`;
    document.body.appendChild(menu);
    const list = menu.querySelector('.tt-list'), input = menu.querySelector('input'), note = menu.querySelector('.tt-note');
    const MAX = 400;
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      const vis = q ? o.values.filter(([v]) => v.toLowerCase().includes(q)) : o.values;
      const all = vis.length && vis.every(([v]) => picked.has(v));
      list.innerHTML = `<label class="tt-row tt-all"><input type="checkbox" class="form-check-input" ${all ? 'checked' : ''}><span>(Select all${q ? ' search results' : ''})</span></label>`
        + vis.slice(0, MAX).map(([v, n], i) => `<label class="tt-row"><input type="checkbox" class="form-check-input" data-i="${i}" ${picked.has(v) ? 'checked' : ''}><span class="tt-v">${esc(v)}</span><span class="tt-n">${n.toLocaleString('en-IN')}</span></label>`).join('');
      note.textContent = vis.length > MAX ? `first ${MAX} of ${vis.length.toLocaleString('en-IN')} values, search to narrow` : `${vis.length.toLocaleString('en-IN')} value${vis.length === 1 ? '' : 's'}`;
      list.querySelector('.tt-all input').onchange = (e) => { for (const [v] of vis) e.target.checked ? picked.add(v) : picked.delete(v); draw(); };
      list.querySelectorAll('input[data-i]').forEach((cb) => cb.onchange = () => { const v = vis[+cb.dataset.i][0]; cb.checked ? picked.add(v) : picked.delete(v); draw(); });
    };
    input.oninput = draw;
    draw();
    menu.querySelectorAll('[data-sort]').forEach((b) => b.onclick = () => { closeMenu(); o.onSort(+b.dataset.sort); });
    menu.querySelector('[data-clear]').onclick = () => { delete o.st.filters[o.key]; closeMenu(); o.onApply(); };
    menu.querySelector('[data-cancel]').onclick = closeMenu;
    menu.querySelector('[data-ok]').onclick = () => {
      const everything = o.values.every(([v]) => picked.has(v));
      if (everything) delete o.st.filters[o.key];
      else o.st.filters[o.key] = new Set(picked);
      closeMenu(); o.onApply();
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') menu.querySelector('[data-ok]').click(); if (e.key === 'Escape') closeMenu(); };
    // place under the button, kept on screen
    const r = btn.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
    let left = r.left + window.scrollX, top = r.bottom + window.scrollY + 4;
    if (left + w > window.scrollX + document.documentElement.clientWidth - 8) left = window.scrollX + document.documentElement.clientWidth - w - 8;
    if (r.bottom + h > window.innerHeight && r.top > h) top = r.top + window.scrollY - h - 4;
    menu.style.left = `${Math.max(8, left)}px`; menu.style.top = `${top}px`;
    setTimeout(() => document.addEventListener('mousedown', outside, true));
    input.focus();
  }
  // distinct values of a column with counts, sorted (dates as dates, numbers as numbers, blanks last)
  function values(rows, k, valOf) {
    const m = new Map();
    for (const r of rows) { const v = norm(valOf(r, k)); m.set(v, (m.get(v) || 0) + 1); }
    const dkey = (v) => { const d = v.match(/^(\d{2})-(\d{2})-(\d{4})/); return d ? `${d[3]}${d[2]}${d[1]}` : null; };
    return [...m.entries()].sort(([a], [b]) => {
      if (a === BLANK) return 1; if (b === BLANK) return -1;
      const da = dkey(a), db = dkey(b); if (da && db) return da < db ? 1 : da > db ? -1 : 0;     // newest date first
      return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
    });
  }

  // ---------- rendering: a page, or everything in quick batches ----------
  const jobs = new WeakMap();
  // render(tbody, rows, rowHtml(row, index), st, { empty, onProgress(done, total) })
  function render(tbody, rows, rowHtml, st, opt = {}) {
    jobs.set(tbody, (jobs.get(tbody) || 0) + 1);
    const job = jobs.get(tbody);
    const total = rows.length;
    if (!total) { tbody.innerHTML = opt.empty || ''; opt.onProgress?.(0, 0); return; }
    let from = 0, to = total;
    if (st.size !== 'all') {
      const pages = Math.max(1, Math.ceil(total / st.size));
      st.page = Math.min(Math.max(1, st.page), pages);
      from = (st.page - 1) * st.size; to = Math.min(total, from + st.size);
    }
    const FIRST = 1000, STEP = 8000;
    const html = (a, b) => { let s = ''; for (let i = a; i < b; i++) s += rowHtml(rows[i], i); return s; };
    const end1 = Math.min(to, from + FIRST);
    tbody.innerHTML = html(from, end1);
    opt.onProgress?.(end1 - from, to - from);
    let i = end1;
    const more = () => {
      if (jobs.get(tbody) !== job || i >= to) return;
      const j = Math.min(to, i + STEP);
      tbody.insertAdjacentHTML('beforeend', html(i, j));
      i = j; opt.onProgress?.(i - from, to - from);
      if (i < to) setTimeout(more, 0);
    };
    if (i < to) setTimeout(more, 0);
  }
  // pager bar: rows-per-page select + range + page buttons
  function pager(el, total, st, onChange) {
    if (!el) return;
    const sizes = ['all', 25, 50, 100, 200];
    const sel = `<label class="d-flex align-items-center gap-2 small text-secondary mb-0">Rows per page
      <select class="form-select form-select-sm w-auto">${sizes.map((s) => `<option value="${s}"${String(s) === String(st.size) ? ' selected' : ''}>${s === 'all' ? 'All' : s}</option>`).join('')}</select></label>`;
    let nav = '', range = '';
    if (st.size === 'all') range = `${total.toLocaleString('en-IN')} row${total === 1 ? '' : 's'}`;
    else {
      const pages = Math.max(1, Math.ceil(total / st.size)), p = Math.min(st.page, pages);
      const from = total ? (p - 1) * st.size + 1 : 0, to = Math.min(total, p * st.size);
      range = `${from.toLocaleString('en-IN')}–${to.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')}`;
      const nums = [...new Set([1, p - 2, p - 1, p, p + 1, p + 2, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
      const btn = (n, label, dis, act) => `<li class="page-item${dis ? ' disabled' : ''}${act ? ' active' : ''}"><a class="page-link" href="#" data-p="${n}">${label}</a></li>`;
      let last = 0, items = btn(p - 1, '<i class="ti ti-chevron-left"></i>', p <= 1);
      for (const n of nums) { if (n - last > 1) items += '<li class="page-item disabled"><span class="page-link">…</span></li>'; items += btn(n, n, false, n === p); last = n; }
      items += btn(p + 1, '<i class="ti ti-chevron-right"></i>', p >= pages);
      nav = `<ul class="pagination pagination-sm m-0">${items}</ul>`;
    }
    el.innerHTML = `${sel}<span class="small text-secondary">${range}</span><span class="ms-auto"></span>${nav}`;
    el.querySelector('select').onchange = (e) => { st.size = e.target.value === 'all' ? 'all' : +e.target.value; st.page = 1; onChange(); };
    el.querySelectorAll('[data-p]').forEach((a) => a.onclick = (e) => { e.preventDefault(); if (a.closest('.disabled')) return; st.page = +a.dataset.p; onChange(); a.closest('.card')?.scrollIntoView({ block: 'start' }); });
  }
  // filters/search changed -> back to page 1; category changed -> drop column filters (columns differ)
  function sync(st, scope, sig) {
    if (st.scope !== scope) { st.filters = {}; st.scope = scope; st.page = 1; }
    const s = `${sig}|${Object.entries(st.filters).map(([k, v]) => `${k}:${v.size}`).join(',')}`;
    if (s !== st.sig) { st.sig = s; st.page = 1; }
  }
  window.TT = { state, filterRows, th, openMenu, closeMenu, values, render, pager, sync, BLANK };
  window.addEventListener('resize', closeMenu);
})();
