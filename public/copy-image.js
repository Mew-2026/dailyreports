// "Copy image" button on every table: copies the table (with its title) to the clipboard as a PNG, ready to paste
// into WhatsApp, email or a document. Falls back to downloading the PNG where the browser cannot write images to the clipboard.
// Uses html-to-image (https://github.com/bubkoo/html-to-image, MIT), loaded on the first click only.
(function () {
  const LIB = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.13/dist/html-to-image.js';
  const MAX_ROWS = 300;              // longer tables are copied as shown on screen (the scroll box), not in full
  let libP = null;
  const lib = () => (libP ||= new Promise((ok, bad) => {
    const s = Object.assign(document.createElement('script'), { src: LIB, onload: () => ok(window.htmlToImage), onerror: () => bad(new Error('could not load the image library')) });
    document.head.appendChild(s);
  }));
  // only the icon font is embedded (fetched once); scanning every stylesheet is slow and trips over Tabler's inline SVGs
  const ICON_FONT = 'https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.34.0/dist/fonts/tabler-icons.woff2?v3.34.0';
  let fontP = null;
  const fontCSS = () => (fontP ||= fetch(ICON_FONT).then((r) => r.blob()).then((b) => new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(`@font-face{font-family:"tabler-icons";src:url(${fr.result}) format("woff2");}`); fr.readAsDataURL(b); })).catch(() => ''));

  // copying refused (some browsers / embedded views): show the picture with Download, and right-click -> Copy image
  function preview(blob) {
    const url = URL.createObjectURL(blob);
    const ov = document.createElement('div');
    ov.className = 'cap-preview d-print-none';
    ov.innerHTML = `<div class="cap-preview-box"><div class="d-flex align-items-center gap-2 mb-2"><b>Table image</b><span class="small text-secondary">This browser did not allow copying: right-click the picture → Copy image, or download it.</span>
      <a class="btn btn-sm btn-primary ms-auto" download="table.png" href="${url}"><i class="ti ti-download me-1"></i>Download</a><button type="button" class="btn btn-sm">Close</button></div><img alt="Table image" src="${url}"></div>`;
    const close = () => { ov.remove(); URL.revokeObjectURL(url); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('button')) close(); });
    document.addEventListener('keydown', esc);
    document.body.appendChild(ov);
  }
  const SKIP = '.pop-table, .tt-list table, .modal table, .cap-wrap table';

  // what goes into the picture for this table, and where its button sits
  function plan(table) {
    const wrap = table.closest('.table-responsive') || table;
    const block = table.closest('.rep-block');
    if (block) return { parts: [block], host: block.querySelector('.rep-h') || null, before: wrap };
    const cat = table.closest('.rep-cat');
    if (cat) {                                                    // daily report card: card title + this table's sub-title + table
      let sub = wrap.previousElementSibling; if (!sub?.classList.contains('rep-sub')) sub = null;
      const title = cat.querySelector('.card-title');
      return { parts: [title, sub, wrap].filter(Boolean), host: sub, before: wrap };
    }
    const card = table.closest('.card');
    if (card && card.querySelectorAll('table').length === 1 && !card.closest('.card .card')) {
      const head = card.querySelector(':scope > .card-header');
      return { parts: [card], host: head, before: wrap, whole: true };
    }
    return { parts: [wrap], host: null, before: wrap };
  }

  function addButton(table) {
    if (table.dataset.cap || table.matches(SKIP) || !table.querySelector('tr')) return;
    table.dataset.cap = '1';
    const p = plan(table);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-sm btn-ghost-secondary cap-btn d-print-none';
    b.title = 'Copy this table as an image (paste it into WhatsApp, email or a document)';
    b.innerHTML = '<i class="ti ti-photo me-1"></i>Copy image';
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); copy(table, b); });
    if (p.host) {
      p.host.classList.add('cap-host');
      if (p.host.classList.contains('card-header')) { b.classList.add('ms-2'); if (!p.host.querySelector('.ms-auto')) b.classList.add('ms-auto'); }
      p.host.appendChild(b);
    } else {
      const bar = document.createElement('div');
      bar.className = 'cap-bar d-print-none';
      bar.appendChild(b);
      p.before.parentNode.insertBefore(bar, p.before);
    }
  }

  async function copy(table, btn) {
    const label = btn.innerHTML;
    const say = (html, ms) => { btn.innerHTML = html; if (ms) setTimeout(() => { btn.innerHTML = label; btn.disabled = false; }, ms); };
    btn.disabled = true; say('<i class="ti ti-loader-2 me-1 cap-spin"></i>Copying…');
    const p = plan(table);
    // build a clean copy off-screen: same width, page background, no buttons or scroll limits
    const box = document.createElement('div');
    box.className = 'cap-wrap';
    const width = Math.max(...p.parts.map((n) => Math.max(n.getBoundingClientRect().width, n.scrollWidth)), table.scrollWidth + 2, 320);   // full width, also when the table scrolls sideways on screen
    box.style.width = Math.ceil(width + 32) + 'px';
    const rows = table.querySelectorAll('tbody tr').length;
    for (const n of p.parts) {
      const c = n.cloneNode(true);
      c.querySelectorAll('.cap-btn, .cap-bar, button, input, select, .tt-pager, .pagination').forEach((x) => x.remove());
      if (c.matches?.('.card-title')) { const h = document.createElement('div'); h.className = 'cap-title'; h.textContent = n.textContent.trim(); box.appendChild(h); continue; }
      const open = (x) => { x.style.overflowX = 'visible'; if (rows <= MAX_ROWS) { x.style.maxHeight = 'none'; x.style.overflowY = 'visible'; } };
      c.querySelectorAll('.table-responsive, .tall').forEach(open);
      if (c.classList.contains('table-responsive')) open(c);
      box.appendChild(c);
    }
    const foot = document.createElement('div');
    foot.className = 'cap-foot';
    foot.textContent = `CPCB EPR Tracker · ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date())} IST`;
    box.appendChild(foot);
    document.body.appendChild(box);
    const bg = getComputedStyle(document.body).backgroundColor;
    try {
      const [h2i, fontEmbedCSS] = await Promise.all([lib(), fontCSS()]);
      const blobP = h2i.toBlob(box, { pixelRatio: 2, backgroundColor: bg, cacheBust: false, fontEmbedCSS, width: box.offsetWidth, height: box.offsetHeight, style: { position: 'static', left: '0', top: '0' } });
      if (navigator.clipboard?.write && window.ClipboardItem) {
        // pass the promise straight in: keeps the click "fresh" for Safari and Chrome
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobP.then((b) => b || Promise.reject(new Error('empty image'))) })]);
          say('<i class="ti ti-check me-1"></i>Copied', 1800);
        } catch (e) {
          if (e.name !== 'NotAllowedError' && e.name !== 'SecurityError') throw e;
          preview(await blobP); say(label, 1);
        }
      } else {
        const blob = await blobP;
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'table.png' });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        say('<i class="ti ti-download me-1"></i>Saved as PNG', 2200);
      }
    } catch (e) {
      console.warn('Copy image failed:', e);
      say('<i class="ti ti-alert-triangle me-1"></i>Could not copy', 2500);
    } finally {
      box.remove();
    }
  }

  const scan = (root) => root.querySelectorAll?.('table').forEach(addButton);
  scan(document);
  new MutationObserver((ms) => { for (const m of ms) m.addedNodes.forEach((n) => { if (n.nodeType !== 1) return; const t = n.closest('table'); if (t) addButton(t); else scan(n); }); })
    .observe(document.body, { childList: true, subtree: true });
})();
