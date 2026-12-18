// MEW EPR daily report: reads the tracker's data (proxied at /data from mew-epr.vercel.app) and shows one IST day.
(() => {
  const TZ = 'Asia/Kolkata';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cache = new Map();
  const get = (url) => {
    if (!cache.has(url)) cache.set(url, fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    return cache.get(url);
  };

  const dmy = (d) => d.split('-').reverse().join('-');
  const longDay = (d) => new Date(d + 'T12:00:00+05:30').toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const atDate = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso)).replace(/\//g, '-');
  const atTime = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  const num = (v, d = 3, min = d) => (v == null || Number.isNaN(+v) ? '–' : (+v).toLocaleString('en-IN', { minimumFractionDigits: min, maximumFractionDigits: d }));
  const signed = (v, d) => (v == null || Number.isNaN(v) ? '–' : `<span class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${num(v, d)}</span>`);
  const toNum = (s) => (s == null ? null : +String(s).replace(/[^0-9.\-]/g, ''));
  const place = (s) => {
    const t = String(s || '').replace(/[–—]/g, ' ').replace(/\(india\)/gi, '').replace(/\s+/g, ' ').replace(/^[\s.,-]+|[\s.,-]+$/g, '');
    return t || '–';
  };

  // ---- table helper ----
  // group: { key: (row) => string, cols: n } - rows with the same key are kept together and share their first n cells
  // Every report table gets a # column and pages of 5 rows (company search and company pages keep theirs as they are).
  // All rows stay in the page, only hidden, so printing and "Copy image" still have the whole table.
  // from: the caller already cut the page out of a longer list; numbering goes on from there
  const SIZES = [5, 10, 20, 50, 100];
  function pageFoot(n, pg, per, extra = '') {
    const pages = Math.max(1, Math.ceil(n / per)), from = (pg - 1) * per;
    const near = [...new Set([1, pg - 1, pg, pg + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((x, y) => x - y);
    const btn = (p, label, aria) => `<button type="button" data-pg="${p}" aria-label="${aria}"${p === pg ? ' aria-current="page"' : ''}${p < 1 || p > pages ? ' disabled' : ''}>${label}</button>`;
    const nums = near.map((p, k) => (k && p - near[k - 1] > 1 ? '<span class="gap">…</span>' : '') + btn(p, p, `Page ${p}`)).join('');
    return `<div class="dir-foot"><span class="muted">${n ? `${num(from + 1, 0)}–${num(Math.min(from + per, n), 0)} of ${num(n, 0)}` : '0'}${extra ? ` · ${extra}` : ''}</span><span class="co-tools"><label class="co-rows">Rows per page <select data-per>${SIZES.map((x) => `<option${x === per ? ' selected' : ''}>${x}</option>`).join('')}</select></label></span></div>`
      + (pages > 1 ? `<nav class="pager" aria-label="Pages">${btn(pg - 1, '‹', 'Previous page')}${nums}${btn(pg + 1, '›', 'Next page')}</nav>` : '');
  }
  function setPage(box, pg, per) {
    const n = +box.dataset.n; pg = Math.min(Math.max(1, pg), Math.ceil(n / per));
    box.dataset.cur = pg; box.dataset.size = per;
    let lastRow = null;
    for (const tr of box.previousElementSibling.querySelectorAll('tr[data-u]')) {
      const on = Math.floor(+tr.dataset.u / per) === pg - 1;
      tr.classList.toggle('pg-off', !on); tr.classList.remove('pg-last'); if (on) lastRow = tr;
    }
    lastRow?.classList.add('pg-last');
    box.innerHTML = pageFoot(n, pg, per);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.pgx [data-pg]'); if (!b || b.disabled) return;
    const box = b.closest('.pgx'); setPage(box, +b.dataset.pg, +box.dataset.size);
    box.querySelector('.pager [aria-current]')?.focus({ preventScroll: true });
  });
  document.addEventListener('change', (e) => {
    const box = e.target.matches('[data-per]') && e.target.closest('.pgx'); if (!box) return;
    const per = +e.target.value; setPage(box, Math.floor(((+box.dataset.cur - 1) * +box.dataset.size) / per) + 1, per);
    box.querySelector('[data-per]').focus({ preventScroll: true });
  });
  function table(cols, rows, { total, empty = 'Nothing today', group, expand, from = -1 } = {}) {
    const numbered = page !== 'company', start = Math.max(0, from), PER = SIZES[0];
    let unit = -1;
    const no = (n = 1) => (numbered ? `<td class="no"${n > 1 ? ` rowspan="${n}"` : ''}>${start + unit + 1}</td>` : '');
    const at = (cls = '') => (numbered ? ` data-u="${unit}" class="${cls}${from < 0 && unit >= PER ? ' pg-off' : ''}"` : cls ? ` class="${cls}"` : '');
    const head = (numbered ? '<th class="no">#</th>' : '') + cols.map((c) => `<th class="${c.num ? 'num' : ''}">${esc(c.h)}</th>`).join('');
    const cell = (c, r, extra = '') => `<td class="${c.cls || (c.num ? 'num' : '')}" data-h="${esc(c.h)}"${extra}>${c.html ? c.v(r) : esc(c.v(r))}</td>`;
    let list = rows;
    const span = new Map(), sums = new Map();   // sums: record -> its rows, where a total row follows them
    if (group && rows.length) {
      const order = [];
      const by = new Map();
      for (const r of rows) { const k = group.key(r); if (!by.has(k)) { by.set(k, []); order.push(k); } by.get(k).push(r); }
      list = order.flatMap((k) => by.get(k));
      for (const k of order) { const g = by.get(k); span.set(g[0], g.length); if (group.sum && g.length > 1) sums.set(g[0], g); }
    }
    let left = 0, own = null;
    const body = list.length
      ? list.map((r) => {
          if (!group || span.has(r)) unit++;
          if (expand && r.parts && r.parts.length > 1) {
            // company row (metals added up) + hidden metal-wise rows under it
            const id = 'x' + (++xid);
            const main = `<tr${at('xrow')} data-x="${id}">${no()}${cols.map((c, i) => (i === 0
              ? `<td class="${c.cls || ''}" data-h="${esc(c.h)}"><button type="button" class="xt" aria-expanded="false" aria-label="Show metal-wise">▸</button>${c.html ? c.v(r) : esc(c.v(r))}</td>`
              : i === cols.length - 1   // name the metals under the total while the row is closed
                ? cell(c, r).slice(0, -5) + `<span class="mtag xmt">${esc([...new Set(r.parts.map((p) => p.item))].join(' · '))}</span></td>`
                : cell(c, r))).join('')}</tr>`;
            const subs = r.parts.map((p) => `<tr${at('xsub')} data-of="${id}" hidden>${numbered ? '<td class="no"></td>' : ''}${cols.map((c, i) => (i === 0
              ? `<td class="xm">↳ ${esc(p.item)}</td>`
              : i < expand.lead ? '<td></td>' : cell(c, p))).join('')}</tr>`).join('');
            return main + subs;
          }
          if (expand && r.parts?.length === 1) {
            // a single metal: name it next to the figure
            const tds = cols.map((c, i) => (i === cols.length - 1
              ? cell(c, r).slice(0, -5) + `<span class="mtag">${esc(r.parts[0].item)}</span></td>`
              : cell(c, r)));
            return `<tr${at()}>${no()}${tds.join('')}</tr>`;
          }
          if (!group) return `<tr${at()}>${no()}${cols.map((c) => cell(c, r)).join('')}</tr>`;
          const n = span.get(r);
          if (n) { left = n; own = sums.get(r); }
          left--;
          const high = n + (own ? 1 : 0);                    // the shared cells also cover the record's total row
          const cls = [n ? 'g-start' : 'g-cont', left > 0 || own ? 'g-more' : ''].filter(Boolean).join(' ');
          const row = `<tr${at(cls)}>${n ? no(high) : ''}${cols.map((c, i) => (i < group.cols ? (n ? cell(c, r, high > 1 ? ` rowspan="${high}"` : '') : '') : cell(c, r))).join('')}</tr>`;
          if (left || !own) return row;
          return row + `<tr${at('g-cont g-sum')}>${cols.slice(group.cols).map((c, i) => (i === 0 ? `<td class="${c.cls || ''}" data-h="">Total</td>` : c.sum ? `<td class="num" data-h="${esc(c.h)}">${c.sum(own)}</td>` : '<td></td>')).join('')}</tr>`;
        }).join('')
      : `<tr class="empty"><td colspan="${cols.length + numbered}">${esc(empty)}</td></tr>`;
    const foot = total && rows.length ? `<tr class="total"><td colspan="${Math.max(1, cols.length - 2) + numbered}">${esc(total.label)}</td><td class="num" colspan="${cols.length > 2 ? 2 : 1}">${total.value}</td></tr>` : '';
    const pager = numbered && from < 0 && unit >= PER ? `<div class="pgx" data-n="${unit + 1}" data-cur="1" data-size="${PER}">${pageFoot(unit + 1, 1, PER)}</div>` : '';
    return `<div class="tw"><table><thead><tr>${head}</tr></thead><tbody>${body}${foot}</tbody></table></div>${pager}`;
  }
  let xid = 0;
  const h3 = (n, text, note = '') => `<h3><span class="n">${n}</span>${esc(text)}${note ? `<span class="note">${esc(note)}</span>` : ''}</h3>`;

  // ---- copy a table (with its heading) as a PNG, for WhatsApp / email ----
  const LIB = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.13/dist/html-to-image.js';
  let libP = null;
  const lib = () => (libP ||= new Promise((ok, bad) => document.head.appendChild(Object.assign(document.createElement('script'), { src: LIB, onload: () => ok(window.htmlToImage), onerror: () => bad(new Error('library')) }))));

  async function copyImage(btn) {
    const label = 'Copy image';
    const say = (t, ms) => { btn.textContent = t; if (ms) setTimeout(() => { btn.textContent = label; btn.disabled = false; }, ms); };
    btn.disabled = true; say('Copying…');
    // everything in the tab that is open now
    const sec = document.querySelector('.stream:not([hidden])');
    const pane = sec?.querySelector('.pane:not([hidden])');
    if (!pane) return say('Nothing to copy', 1800);
    const parts = [pane];
    const tabName = document.querySelector('#tabs a[aria-selected="true"]')?.textContent || '';
    const metalName = sec.id === 'battery' && metal !== 'All' ? metal : '';
    const stream = [sec.querySelector('h2')?.textContent.trim(), tabName, metalName].filter(Boolean).join(' · ');
    const box = document.createElement('div');
    box.className = 'cap-box';
    // full width of the widest table, also when it scrolls sideways on screen (phones)
    const wide = Math.max(...parts.map((p) => p.scrollWidth), ...parts.flatMap((p) => [...(p.matches('table') ? [p] : p.querySelectorAll('table'))].map((t) => t.scrollWidth)), innerWidth <= 720 ? 1000 : 360);   // phones show rows as cards: the picture keeps the full table
    box.style.width = Math.ceil(wide + 42) + 'px';
    box.innerHTML = `<div class="cap-top">${esc(stream)} · ${esc(dmy(day))}</div>`;
    for (const p of parts) { const c = p.cloneNode(true); c.querySelectorAll('.cap, .mw, .xt, .pgx').forEach((x) => x.remove()); c.querySelectorAll('.pg-off').forEach((x) => x.classList.remove('pg-off')); c.querySelectorAll('.dir').forEach((x) => { const b = x.closest('.blk'); const g = b?.previousElementSibling; if (g?.matches('.group')) g.remove(); b?.remove(); }); c.hidden = false; box.appendChild(c); }
    box.insertAdjacentHTML('beforeend', '<div class="cap-foot">MEW EPR · from the CPCB EPR portals</div>');
    document.body.appendChild(box);
    // a table that needs more room than that widens the picture, so its last column is never cut off
    const over = Math.max(0, ...[...box.querySelectorAll('.tw')].map((t) => t.querySelector('table').offsetWidth - t.clientWidth));
    if (over) box.style.width = box.offsetWidth + over + 2 + 'px';
    try {
      const h2i = await lib();
      // the box sits off-screen; the picture must be taken as if it were at the page's top-left, or it comes out blank
      const blobP = h2i.toBlob(box, { pixelRatio: 2, backgroundColor: '#ffffff', skipFonts: true, width: box.offsetWidth, height: box.offsetHeight, style: { position: 'static', left: '0', top: '0', margin: '0' } });
      if (navigator.clipboard?.write && window.ClipboardItem) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobP.then((b) => b || Promise.reject(new Error('empty'))) })]);
          return say('Copied', 1800);
        } catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'SecurityError') throw e; }
      }
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await blobP), download: `MEW-EPR-${sec.id}-${tabName.toLowerCase()}-${day}.png` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      say('Saved as PNG', 2200);
    } catch (e) {
      console.warn('Copy image failed', e); say('Could not copy', 2500);
    } finally { box.remove(); }
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('button.cap'); if (b) copyImage(b); });
  // metal-wise: one company (row arrow) or the whole table (heading button)
  const openRow = (tr, on) => {
    tr.classList.toggle('open', on);
    const t = tr.querySelector('.xt'); t.textContent = on ? '▾' : '▸'; t.setAttribute('aria-expanded', String(on));
    tr.closest('tbody').querySelectorAll(`tr[data-of="${tr.dataset.x}"]`).forEach((x) => { x.hidden = !on; });
  };
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button.xt');
    if (t) { const tr = t.closest('tr'); openRow(tr, !tr.classList.contains('open')); return; }
    const m = e.target.closest('button.mw');
    if (m) {
      const on = m.getAttribute('aria-pressed') !== 'true';
      m.setAttribute('aria-pressed', String(on)); m.textContent = on ? 'Hide metal-wise' : 'Show metal-wise';
      m.closest('.blk').querySelectorAll('tr.xrow').forEach((tr) => openRow(tr, on));
    }
  });

  // total of credits; when several metals are mixed, total each metal separately
  function creditTotal(rows) {
    return t3(Math.round(rows.reduce((t, r) => t + (+r.delta || 0), 0) * 1e6) / 1e6);
  }


  // ---- state ----
  let days = [];
  // ---- record of every portal check (newest first), including quiet and failed ones ----
  let CHECKS = [];
  const PAGE_PORTALS = { battery: ['battery', 'credits'], oil: ['usedOil', 'credits'], ewaste: ['ewaste'] };
  // what went wrong for one page in a check ('' = all its portals were read)
  const checkFault = (c, pg) => {
    const ids = PAGE_PORTALS[pg] || [];
    const bad = ids.map((id) => c.errors?.[id]).filter(Boolean);
    if (!c.ok) return bad[0] || c.error || 'the check failed';
    const own = pg === 'oil' ? 'Used Oil' : 'Battery';      // the credits check reads both; only this page's part counts
    if (ids.includes('credits')) bad.push(...(c.warnings?.credits || []).filter((w) => w.startsWith(own)));
    return bad.join('; ');
  };
  const lastGood = () => CHECKS.find((c) => !checkFault(c, page))?.at || last;
  function checksLine() {
    const P = PAGE_PORTALS[page], el = $('checks');
    const list = P ? CHECKS.filter((c) => dmy(day) === atDate(c.at)) : [];
    el.hidden = !list.length;
    if (!list.length) { el.innerHTML = ''; return; }
    const bad = list.filter((c) => checkFault(c, page)).length;
    const was = el.querySelector('details')?.open;
    const BY = { timer: 'automatic', backup: 'backup timer', auto: 'automatic', button: 'button on the site' };
    el.innerHTML = `<details${was ? ' open' : ''}><summary>${list.length} portal check${list.length > 1 ? 's' : ''} recorded this day${bad ? ` · <b class="down">${bad} with a problem</b>` : ''}</summary><ul>${list.map((c) => {
      const f = checkFault(c, page);
      return `<li><b>${atTime(c.at)}</b> ${f ? `<span class="down">not read: ${esc(f)}</span>` : c.changes ? `${c.changes} change${c.changes > 1 ? 's' : ''} across all portals` : 'nothing new'} <span class="muted">${BY[c.source] || ''}</span></li>`;
    }).join('')}</ul></details>`;
  }
  let day = null;
  let metal = 'All';

  async function loadDays() {
    const urls = ['/data/credits/index.json', '/data/index.json', '/data/ewaste/index.json', '/data/battery/index.json'];
    const idx = await Promise.all(urls.map(get));
    const hists = await Promise.all(['/data/cards-history.json', '/data/ewaste/cards-history.json', '/data/battery/cards-history.json'].map(get));
    const set = new Set();
    let last = null;
    for (const i of idx) {
      for (const d of i?.days || []) set.add(d.date);
      const at = i?.lastRun?.at;
      if (at && (!last || at > last)) last = at;
    }
    for (const h of hists) for (const d of Object.keys(h || {})) set.add(d);
    days = [...set].sort().reverse();
    CHECKS = (await get('/data/checks.json'))?.checks || [];
    return last;
  }

  const blk = (inner) => `<div class="blk">${inner}</div>`;
  // credit figures with the decimals the portal itself shows: Battery always 6, Used Oil as the figure is (up to 6)
  let DP = [6, 6];
  // Battery figures were saved with 3 decimals until the 10 Dec evening check, with the portal's 6 from then on
  const SIX_FROM = '2026-12-10T12:00:00Z';
  const batDp = (d) => (d < '2026-12-10' ? [3, 3] : d === '2026-12-10' ? [3, 6] : [6, 6]);
  const t3 = (v) => (v == null ? '–' : num(v, DP[1], DP[0]));
  const credit = (h) => ({ h, num: true, v: (r) => t3(r.delta) });
  const addrLine = (r) => (r.address ? `<div class="muted small">${esc(r.address)}</div>` : '');
  const co = (h, f = (r) => r) => [
    { h, html: true, v: (r) => coLink(f(r).name) + addrLine(f(r)), cls: 'co' },
    { h: 'State', v: (r) => f(r).state || '–' },
    { h: 'City', v: (r) => place(f(r).city) },
  ];
  // name + one Location column (state, city below): for the wide transfer table, so it fits the page
  const coL = (h, f = (r) => r) => [
    { h, html: true, v: (r) => coLink(f(r).name), cls: 'co' },
    { h: 'Location', html: true, v: (r) => { const x = f(r) || {}, c = place(x.city); return esc(x.state || '–') + (c !== '–' ? `<div class="muted">${esc(c)}</div>` : ''); } },
  ];
  // side-by-side tables: state and city share one column so the table fits half the width
  const coS = (h) => [
    { h, v: (r) => r.name, cls: 'co' },
    { h: 'Location', html: true, v: (r) => { const c = place(r.city); return esc(r.state || '–') + (c !== '–' ? `<div class="muted">${esc(c)}</div>` : ''); } },
  ];
  const hint = (t) => (t ? `<p class="hint">${t}</p>` : '');
  function prevDay(hist, d) {
    return Object.keys(hist || {}).filter((k) => k < d).sort().pop() || null;
  }

  // ---- credit report (same rules as the main site's Credit Transfers page) ----
  // K: sec {bought, used, target, gen}, from (first check with both sides read), itemCol (column for c.item), notes
  // ---- cancelled transfers: our own permanent record (data/credits/cancelled.json, written by scripts/credits.mjs) ----
  const cancelledOf = async (stream) => ((await get('/data/credits/cancelled.json'))?.cancelled || []).filter((c) => !stream || c.stream === stream)
    .map((c) => ({ ...c, key: c.recycler.key, name: c.recycler.name, state: c.recycler.state, city: c.recycler.city, delta: c.qty, to: c.producer }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const when = (at) => `<span class="nw">${atDate(at)} <span class="muted">${atTime(at)}</span></span>`;
  const madeCell = (c) => (c.madeAt ? when(c.madeAt) : c.madeBy ? `<span class="nw">On or before ${atDate(c.madeBy)}</span><div class="muted">exact date not known</div>` : '<span class="muted">Not known</span>');
  const cancelCell = (c) => `${when(c.at)}${c.cancelAfter ? `<div class="muted nw">after ${atDate(c.cancelAfter) === atDate(c.at) ? '' : atDate(c.cancelAfter) + ' '}${atTime(c.cancelAfter)}</div>` : ''}`;
  function cancelTable(list, { metal = false, portal = false, empty } = {}) {
    return table([
      { h: 'Transfer made', html: true, v: madeCell, cls: 'sm' }, { h: 'Cancelled on', html: true, v: cancelCell, cls: 'sm' },
      ...(portal ? [{ h: 'Portal', html: true, v: (r) => streamTag(r.stream) }] : []),
      { h: 'Recycler (seller)', html: true, v: (r) => `${coLink(r.name)}<div class="muted">${esc([place(r.city), r.state].filter((x) => x && x !== '–').join(', '))}</div>`, cls: 'co' },
      { h: 'Producer (buyer)', html: true, v: (r) => (r.to ? `${coLink(r.to.name)}<div class="muted">${esc([place(r.to.city), r.to.state].filter((x) => x && x !== '–').join(', '))}</div>` : '<span class="muted">not matched</span>'), cls: 'co' },
      ...(metal ? [{ h: 'Metal', v: (r) => r.item, cls: 'sm' }] : []),
      { h: 'Recycler balance', num: true, html: true, v: (r) => (r.recycler.balanceBefore == null ? '–' : `<span class="nw">${t3(r.recycler.balanceBefore)} → ${t3(r.recycler.balanceAfter)}</span>`) },
      { h: 'Quantity cancelled', num: true, html: true, v: (r) => `<b class="down">${t3(r.qty)}</b>` },
    ], list, { empty, ...(list.length ? { total: { label: 'Total cancelled', value: t3(Math.round(list.reduce((n, r) => n + r.qty, 0) * 1e6) / 1e6) } } : {}) });
  }
  function creditReport(changes, runs, K) {
    DP = K.dp || [6, 6];
    const of = (sec) => changes.filter((c) => c.section === sec);
    const lastRun = runs.length ? runs[runs.length - 1].at : null;
    const recNote = lastRun && lastRun > K.from ? '' : K.fromNote;
    const ic = K.itemCol ? [K.itemCol] : [];
    // all metals together: one row per company (or recycler-producer pair), its metals' figures added up
    const sumN = (x, y) => (x == null && y == null ? null : (+x || 0) + (+y || 0));
    // balances, targets and totals are states, not movements: per metal only the day's last one counts (the first one for "old")
    const state = (parts, f, first = false) => {
      const m = new Map();
      for (const p of [...parts].sort((a, b) => String(a.at).localeCompare(String(b.at)))) if (f(p) != null && !(first && m.has(p.item))) m.set(p.item, +f(p));
      return m.size ? Math.round([...m.values()].reduce((t, v) => t + v, 0) * 1e6) / 1e6 : null;
    };
    const merge = (list, key) => {
      if (!K.combine) return list;
      const by = new Map();
      for (const c of list) {
        const k = key(c);
        const m = by.get(k);
        if (!m) { by.set(k, { ...c, to: c.to ? { ...c.to } : c.to, parts: [c], metals: [c.item] }); continue; }
        m.parts.push(c); if (!m.metals.includes(c.item)) m.metals.push(c.item);
        m.delta = sumN(m.delta, c.delta);
        for (const f of ['new', 'avail', 'target']) m[f] = state(m.parts, (p) => p[f]);
        m.old = state(m.parts, (p) => p.old, true);
        if (m.to && c.to) m.to.target = state(m.parts, (p) => p.to?.target);
        if (c.at < m.at) m.at = c.at;
      }
      return [...by.values()];
    };
    const who = (c) => c.name + '|' + c.state;
    // all metals: company rows by default, metal-wise rows behind a toggle
    const xo = (lead) => (K.combine ? { lead } : undefined);
    const H3 = (list, ...a) => (K.combine && list.some((r) => r.parts?.length > 1) ? h3(...a).slice(0, -5) + ('<button type="button" class="mw" aria-pressed="false" title="Show every metal under each company">Show metal-wise</button></h3>') : h3(...a));
    // Adds-up matching. CPCB publishes no pairs, and one sale is often split across several buyers (or one buyer
    // buys from several sellers, or the two sides update an hour apart). For each metal, first within one hourly
    // check and then across the day, a recycler's unmatched sales are matched to the one set of producer purchases
    // that adds up to them exactly (and the other way round). If no set, or more than one set, adds up, nothing is
    // matched and both sides stay untraceable. Battery figures saved before the 10 Dec evening check held 3 decimals, so for those each figure
    // may be off by up to 0.0005. Purchases made before recycler figures were saved are left out.
    let recLeft = of(K.sec.used).filter((c) => !c.to);
    let prodLeft = of(K.sec.bought).filter((c) => !c.from && !(c.at < K.from));
    const lostEarly = of(K.sec.bought).filter((c) => !c.from && c.at < K.from);
    const byDay = [], gaps = [];
    const sumD = (l) => l.reduce((t, c) => t + (+c.delta || 0), 0);
    const fine = (l) => l.some((c) => Math.abs(+c.delta * 1000 - Math.round(+c.delta * 1000)) > 1e-6);
    // the subset of pool closest to target, within the margin (exact for 6-decimal figures); null when none fits,
    // or when two different subsets fit equally well
    const subsetSum = (pool, target, coarse, own) => {
      const xs = [...pool].sort((a, b) => b.delta - a.delta);
      const tol = (n) => (coarse ? 0.0005 * (n + own) : 0.000002);
      const rest = xs.map((_, i) => sumD(xs.slice(i)));
      let best = null, bestD = Infinity, ties = 0, steps = 0;
      // a set is judged once, right after its last item is picked (not again when later items are skipped)
      const go = (i, acc, pick, added) => {
        if (++steps > 200000) return;
        if (added) {
          const d = Math.abs(acc - target);
          if (d <= tol(pick.length)) {
            if (d < bestD - 1e-9) { best = [...pick]; bestD = d; ties = 0; } else if (Math.abs(d - bestD) <= 1e-9) ties++;
          }
        }
        if (i >= xs.length || acc - tol(xs.length) > target || acc + rest[i] + tol(xs.length) < target) return;
        pick.push(xs[i]); go(i + 1, acc + +xs[i].delta, pick, true); pick.pop(); go(i + 1, acc, pick, false);
      };
      go(0, 0, [], false);
      return best && !ties && steps <= 200000 ? best : null;
    };
    const party = (p) => ({ name: p.name, state: p.state, city: p.city, target: p.target });
    for (const item of new Set(recLeft.map((c) => c.item))) {
      for (const scope of ['hour', 'day']) {
        const keyOf = (c) => (scope === 'hour' ? c.at : '');
        let progress = true;
        while (progress) {
          progress = false;
          const R = recLeft.filter((c) => c.item === item), P = prodLeft.filter((c) => c.item === item);
          if (!R.length || !P.length) break;
          // one recycler's sales -> the producers that bought them
          const recG = new Map();
          for (const c of R) { const k = who(c) + '|' + keyOf(c); if (!recG.has(k)) recG.set(k, []); recG.get(k).push(c); }
          for (const g of recG.values()) {
            const pool = P.filter((p) => keyOf(p) === keyOf(g[0]) && prodLeft.includes(p));
            const coarse = !fine([...g, ...pool]);
            const s = subsetSum(pool, sumD(g), coarse, g.length);
            if (!s) continue;
            const r0 = g[g.length - 1];
            if (coarse && Math.abs(sumD(g) - sumD(s)) > 0.0005) gaps.push(`${r0.name} sold ${t3(sumD(g))} ${item}, its buyers received ${t3(sumD(s))}: the ${t3(Math.abs(sumD(g) - sumD(s)))} difference comes from the 3-decimal figures saved before the evening of 10 Dec, not a missing buyer.`);
            if (s.length === 1 && g.length > 1) for (const c of g) byDay.push({ ...c, byDay: true, to: party(s[0]) });
            else for (const p of s) byDay.push({ ...r0, delta: p.delta, at: p.at, old: undefined, new: undefined, byDay: true, to: party(p) });
            recLeft = recLeft.filter((c) => !g.includes(c));
            prodLeft = prodLeft.filter((c) => !s.includes(c));
            progress = true;
          }
          if (progress) continue;
          // one producer's purchases -> the recycler sales that make them up
          const prodG = new Map();
          for (const c of P) { const k = who(c) + '|' + keyOf(c); if (!prodG.has(k)) prodG.set(k, []); prodG.get(k).push(c); }
          for (const g of prodG.values()) {
            const pool = recLeft.filter((r) => r.item === item && keyOf(r) === keyOf(g[0]));
            const coarse = !fine([...g, ...pool]);
            const s = subsetSum(pool, sumD(g), coarse, g.length);
            if (!s) continue;
            for (const c of s) byDay.push({ ...c, byDay: true, to: party(g[g.length - 1]) });
            recLeft = recLeft.filter((c) => !s.includes(c));
            prodLeft = prodLeft.filter((c) => !g.includes(c));
            progress = true;
          }
        }
      }
    }
    prodLeft = [...prodLeft, ...lostEarly];
    const pairs = merge([...of(K.sec.used).filter((c) => c.to), ...byDay], (c) => who(c) + '|' + c.to.name + '|' + c.item + '|' + String(c.byDay || ''));   // one row per metal   // recycler rise matched with a producer rise
    const gen = merge(of(K.sec.gen), who);
    const tg = merge(of(K.sec.target), who);
    const lostRec = merge(recLeft, who);
    const lostProd = merge(prodLeft, who);
    const u = K.unit, tgt = (v) => (v == null && K.noTarget ? K.noTarget : t3(v));
    const later = (r) => (K.cancelled || []).find((c) => c.madeAt && c.name === r.name && c.to?.name === r.to?.name && (r.parts || [r]).some((p) => p.item === c.item && Math.abs(Date.parse(p.at) - Date.parse(c.madeAt)) < 864e5 && Math.abs(p.delta - c.qty) < 0.0015));
    const T = { transfer: '', producer: '', recycler: '', pairs };
    // a figure that belongs to the metal (balance, target) counts once per metal, also when that metal has two rows
    const perItem = (f) => (g) => {
      const m = new Map(g.map((r) => [r.item, f(r)])), v = [...m.values()].filter((x) => x != null);
      return v.length ? t3(Math.round(v.reduce((t, x) => t + x, 0) * 1e6) / 1e6) : '–';
    };
    T.transfer += blk(h3(1, `${K.word} transfer`, 'between companies') +
      table([...coL('Recycler'), ...coL('Producer', (r) => r.to), ...(K.transferCol ? [K.transferCol] : ic),
        { h: 'Recycler net available', num: true, v: (r) => t3(r.avail), sum: perItem((r) => r.avail) },
        { h: 'Producer target', num: true, v: (r) => (r.to ? tgt(r.to.target) : '–'), sum: perItem((r) => r.to?.target) },
        { ...credit(`${K.word}s transferred`), sum: creditTotal },
        ...(byDay.length ? [{ h: 'Matched by', html: true, v: (r) => (r.byDay ? '<span class="pill y nw">Adds up</span>' : '<span class="pill g nw">Exact</span>') }] : []),
        ...(pairs.some(later) ? [{ h: 'Cancelled later', html: true, v: (r) => { const c = later(r); return c ? `<span class="pill r nw">Cancelled ${atDate(c.at)}</span>` : '–'; } }] : [])], pairs,
      { total: { label: `Total ${K.word.toLowerCase()} transfer`, value: creditTotal(pairs) }, empty: `No ${K.word.toLowerCase()} transfers`, group: { key: (r) => r.name + '|' + r.to?.name, cols: 4, sum: K.combine } }) +
      hint((recNote ? recNote + ' ' : '') + K.pairNote + (byDay.length ? ' “Adds up”: the sale was split between several buyers (or one buyer bought from several sellers), so no single figure matches, but these purchases add up exactly to that sale, and no other combination does.' : '') + (gaps.length ? ' ' + gaps.join(' ') : '')));
    T.producer += blk(H3(tg, 1, 'Target generated', 'producer companies') +
      table([...co('Producer'), ...(K.yearCol ? [K.yearCol] : ic), { h: 'Target now', num: true, v: (r) => t3(r.new) }, credit('New target')], tg,
        { total: { label: 'Total target generated', value: creditTotal(tg) }, empty: 'No new targets', group: { key: (r) => r.name + '|' + r.state, cols: 3 }, expand: xo(3) }));
    T.recycler += blk(H3(gen, 1, `${K.word} generated`, 'recycler companies') +
      table([...co('Recycler'), ...ic, { h: 'Net available', num: true, v: (r) => t3(r.avail) }, credit(`New ${K.word.toLowerCase()}s`)], gen,
        { total: { label: `Total ${K.word.toLowerCase()} generated`, value: creditTotal(gen) }, empty: `No ${K.word.toLowerCase()}s generated`, group: { key: (r) => r.name + '|' + r.state, cols: 3 }, expand: xo(3) }) + hint(recNote));
    T.transfer += blk(H3(lostRec, 2, 'Untraceable transfer – recyclers', `${u} used, buyer not matched`) +
      table([...co('Recycler'), ...ic, { h: 'Net available', num: true, v: (r) => t3(r.avail) }, credit('Transferred')], lostRec,
        { total: { label: 'Total', value: creditTotal(lostRec) }, empty: 'No untraceable transfers', group: { key: (r) => r.name + '|' + r.state, cols: 3 }, expand: xo(3) }) + hint(recNote));
    T.transfer += blk(H3(lostProd, 3, 'Untraceable transfer – producers', `${u} received, seller not matched`) +
      table([...co('Producer'), ...ic, { h: 'Target', num: true, v: (r) => tgt(r.target) }, credit('Received')], lostProd,
        { total: { label: 'Total', value: creditTotal(lostProd) }, empty: 'No untraceable purchases', group: { key: (r) => r.name + '|' + r.state, cols: 3 }, expand: xo(3) }) +
      hint(K.noTarget && [...lostProd, ...pairs.map((p) => p.to)].some((p) => p && p.target == null) ? `“${K.noTarget}”: CPCB lists this producer with a target of 0.` : '') +
      hint((K.relisted || []).map((c) => `${esc(c.name)} is back on the portal list with ${t3(c.value)} certificates received earlier. The date of that purchase is not known, so it is not counted as a transfer of this day.`).join(' ')) +
      hint(K.upNote && lostProd.some((c) => c.at < K.from) ? K.upNote : ''));
    // Cancelled transfers: this day's, then every one on record (always shown, so an old one can be looked up any day)
    const reg = K.cancelled || [], today = reg.filter((c) => atDate(c.at) === dmy(K.day));
    T.undone = today.filter((r) => r.to);
    T.transfer += blk(h3(4, 'Cancelled transfers', 'taken back on the portal on this day') + cancelTable(today, { metal: !!K.transferCol, empty: 'No cancelled transfers on this day' }));
    if (reg.length) {
      T.transfer += blk(h3(5, 'All cancelled transfers on record', `${reg.length} since tracking began`) + cancelTable(reg, { metal: !!K.transferCol }) +
        hint('CPCB publishes no dates for transfers. “Transfer made” is the check that saw the same quantity move; “On or before” means it was already on the portal when our tracking began. “Cancelled on” is the check that saw it taken back, and “after” is the check before it. Recycler and producer are matched because both totals fell by exactly the same quantity in the same check. A balance below zero means the recycler had transferred more than it had generated.'));
    }
    return T;
  }

  // ---- registration changes (same rules as the main site's Daily Reports) ----
  const statusOf = (c, side) => String((side === 'old' ? (c.oldStatus || c.old) : (c.status || c.new)) || '').replace(/^Status:\s*/, '').split(' | ')[0].trim();
  const isGranted = (st) => /^(registration\s+)?(granted|issued)|^approved|^authori[sz]ed|^registered/i.test(st);
  const short = (st) => String(st || '').replace(/\s+\d{2}-\d{2}-\d{4}$/, '');
  const stagePill = (st) => {
    const t = short(st) || '–';
    const cls = isGranted(t) ? 'g' : /reject|not approved|removed/i.test(t) ? 'r' : '';
    return `<span class="pill ${cls}">${esc(t)}</span>`;
  };
  const dateCol = { h: 'Date', v: (r) => `${atDate(r.at)} <span class="muted">${atTime(r.at)}</span>`, html: true, cls: 'sm' };
  // a company the portal dropped and listed again: the hourly checker compares every entry with our own database
  // (archive.json + dates, see scripts/stream-core.mjs) and marks it, so it is never counted as new or newly granted
  const isBack = (c) => c.type === 'BACK ON LIST';
  const regParts = (changes, sec) => {
    const all = changes.filter((c) => c.section === sec);
    return {
      all,
      fresh: all.filter((c) => c.type === 'NEW ENTRY'),
      granted: all.filter((c) => c.type === 'NEW REGISTRATION' || ((c.type === 'STATUS CHANGED' || c.type === 'NEW ENTRY') && isGranted(statusOf(c, 'new')))),
      moved: all.filter((c) => (c.type === 'STATUS CHANGED' && !isGranted(statusOf(c, 'new'))) || c.type === 'REMOVED' || isBack(c)).sort((a, b) => String(a.at).localeCompare(String(b.at))),
      removed: all.filter((c) => c.type === 'REMOVED'),
    };
  };
  // the three tables (plus removals when there are any) for one category, always shown
  function regTables(p, label, n, extra = []) {
    let s = '';
    s += h3(n++, 'New registration');
    s += table([dateCol, ...co(label), ...extra, { h: 'Stage', v: (r) => stagePill(statusOf(r, 'new')), html: true }], p.fresh, { empty: 'No new registration' });
    s += h3(n++, 'New granted');
    s += table([dateCol, ...co(label), ...extra, { h: 'Previous stage', v: (r) => (r.type === 'STATUS CHANGED' ? stagePill(statusOf(r, 'old')) : '<span class="muted">new</span>'), html: true }, { h: 'Stage', v: (r) => stagePill(statusOf(r, 'new') || 'Registration issued'), html: true }], p.granted, { empty: 'No new granted' });
    s += h3(n++, 'Stage change');
    s += table([dateCol, ...co(label), ...extra, { h: 'Previous stage', v: (r) => (isBack(r) ? `<span class="pill r">Not listed</span>${statusOf(r, 'old') ? ` <span class="muted">was ${esc(short(statusOf(r, 'old')))}</span>` : ''}` : stagePill(statusOf(r, 'old'))), html: true }, { h: 'Current stage', v: (r) => (r.type === 'REMOVED' ? '<span class="pill r">Not listed</span>' : stagePill(statusOf(r, 'new'))), html: true }], p.moved, { empty: 'No stage changes' });
    if (p.moved.some(isBack)) s += hint('“Not listed” as the previous stage: the portal had dropped this company from its list and now shows it again. It is an earlier application, not a new one, so it is not counted under New registration or New granted.');
    return s;
  }
  // a summary of every category, then the lists for categories that changed
  function regReport(changes, cats, extraBy = {}) {
    const rows = cats.map(([sec, label]) => ({ sec, label, ...regParts(changes, sec) }));
    const cnt = (k) => ({ h: k[0], num: true, html: true, v: (r) => (r[k[1]].length ? `<b>${r[k[1]].length}</b>` : '<span class="muted">0</span>') });
    let s = h3('Σ', 'Registrations – summary of the day');
    s += table([{ h: 'Category', v: (r) => r.label, cls: 'co' }, cnt(['New registration', 'fresh']), cnt(['New granted', 'granted']), cnt(['Stage changes', 'moved'])], rows);
    for (const r of rows) {
      if (!r.all.length) continue;
      s += `<div class="group">${esc(r.label)}</div>`;
      s += regTables(r, r.label.replace(/s$/, ''), 1, extraBy[r.sec] || []);
    }
    return s;
  }

  // dashboard figures: one table per dashboard section, latest value and the change since the previous tracked day
  function dashTables(hist, d, keep = () => true) {
    const pd = prevDay(hist, d), cur = hist?.[d], old = pd ? hist[pd] : null;
    if (!cur) return '<div class="na">No dashboard figures saved for this day.</div>';
    const groups = new Map();
    for (const k of Object.keys(cur)) {
      const [g, r, c] = k.split('|'); if (c == null || !keep(g, r)) continue;
      if (!groups.has(g)) groups.set(g, { rows: [], cols: [] });
      const G = groups.get(g); if (!G.rows.includes(r)) G.rows.push(r); if (!G.cols.includes(c)) G.cols.push(c);
    }
    const fmtv = (n) => (Number.isInteger(n) ? num(n, 0) : num(n, 3));
    const PCT = { 'Credits Procured (t)': 'EPR Target (t)', 'Credits Transferred (t)': 'Credits Generated (t)' };
    if (!groups.size) return '';
    let s = '';
    for (const [g, G] of groups) {
      s += `<h4 class="sub">${esc(g)}</h4>` + table([{ h: '', v: (r) => r, cls: 'co' }, ...G.cols.map((c) => ({ h: c, num: true, html: true, v: (r) => {
        const k = `${g}|${r}|${c}`, b = cur[k], a = old?.[k], dd = a != null && b != null ? Math.round((b - a) * 1e6) / 1e6 : null;
        const of = PCT[c] && cur[`${g}|${r}|${PCT[c]}`];
        return `${b == null ? '–' : fmtv(b)}${of && b != null ? `<div class="small muted">${num((100 * b) / of, 2)}%</div>` : ''}${dd ? `<div class="small ${dd > 0 ? 'up' : 'down'}">${dd > 0 ? '+' : ''}${Number.isInteger(dd) ? num(dd, 0) : num(dd, 3)}</div>` : ''}`;
      } })), ...(g === 'EPR Targets' ? [{ h: 'Still to buy (t)', num: true, v: (r) => { const t = cur[`${g}|${r}|EPR Target (t)`], p = cur[`${g}|${r}|Credits Procured (t)`]; return t == null || p == null ? '–' : num(r6(t - p), 3); } }] : [])], G.rows);
    }
    return s + hint(`Latest figures on ${dmy(d)}; the small number under a figure is the change since ${pd ? dmy(pd) : 'the previous tracked day'} (none shown when unchanged).`);
  }


  // ---- E-Waste: full list of registered companies, with search and filters ----
  const capOf = (info) => { const m = String(info || '').match(/Capacity ([0-9][0-9,.]*) MTA/); return m ? +m[1].replace(/,/g, '') : null; };
  const dirBlock = (cats, title) => blk(`<h3><span class="n">≡</span>${esc(title)}<span class="note">every company on the CPCB portal list, as of the last check</span></h3><div class="dir" data-cats="${cats.join(',')}"><div class="na ld">Loading the list…</div></div>`);
  const STATUS_ORDER = ['Authorized', 'Pending at CPCB', 'Pending at Applicant'];
  let dirObs = null;
  function initDirs() {
    dirObs?.disconnect();
    dirObs = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { dirObs.unobserve(e.target); (e.target.dataset.list ? fillList : e.target.dataset.top ? fillTop : fillDir)(e.target); } }), { rootMargin: '400px' });
    document.querySelectorAll('.dir:not([data-ready])').forEach((el) => dirObs.observe(el));
  }
  // Battery: the 100 producers with the most credits still to buy (target minus credits received, metal by metal, all registrations of a company together)
  const topBlock = () => G('Top buyers') + blk(`${h3('≡', 'Most credits still to buy', metal === 'All' ? 'top 100 producers, all metals, figures now' : `top 100 producers, ${metal}, figures now`)}<div class="dir" data-top="${esc(metal)}"><div class="na ld">Loading the list…</div></div>`);
  function topBuyers(all, m) {
    const tight = (n) => nkey(n).replace(/ /g, '');
    // one GST number under two company names: only the one with the larger target counts
    const byGst = new Map(), tot = new Map();
    for (const r of all) tot.set(tight(r.name), (tot.get(tight(r.name)) || 0) + (r.value || 0));
    for (const r of all) if (r.gst) { const k = tight(r.name), b = byGst.get(r.gst); if (!b || tot.get(k) > tot.get(b)) byGst.set(r.gst, k); }
    const skipped = new Set(), by = new Map();
    for (const r of all) {
      if (m !== 'All' && r.item !== m) continue;
      const k = tight(r.name);
      if (r.gst && byGst.get(r.gst) !== k) { skipped.add(k); continue; }
      if (!by.has(k)) by.set(k, { name: r.name, states: new Set(), target: 0, got: 0, need: 0 });
      const e = by.get(k), left = (r.value || 0) - (r.credits || 0);
      if (r.state) e.states.add(r.state);
      e.target += r.value || 0; e.got += r.credits || 0; if (left > 0) e.need += left;
    }
    const list = [...by.values()].filter((e) => e.need > 0).sort((a, b) => b.need - a.need);
    return { list, skipped: skipped.size };
  }
  async function fillTop(el) {
    el.dataset.ready = '1';
    const data = await get('/data/credits/latest.json');
    const src = (data?.rows || []).filter((r) => r.section === 'batteryTarget');
    if (!src.length) { el.innerHTML = '<div class="na">The list could not be loaded.</div>'; return; }
    const { list, skipped } = topBuyers(src, el.dataset.top);
    const top = list.slice(0, 100).map((e, i) => ({ ...e, n: i + 1 }));
    // 5 rows by default, page numbers and a rows-per-page choice (remembered on this device)
    let PER = 5, pg = 1; try { const v = +localStorage.getItem('mewepr-top-rows'); if (SIZES.includes(v)) PER = v; } catch { /* storage blocked */ }
    const draw = () => {
      const pages = Math.max(1, Math.ceil(top.length / PER)), from = ((pg = Math.min(Math.max(1, pg), pages)) - 1) * PER;
      el.innerHTML = table([
        { h: 'Company', html: true, v: (r) => coLink(r.name), cls: 'co' },
        { h: 'State', v: (r) => (r.states.size > 2 ? `${r.states.size} states` : [...r.states].join(', ') || '–') },
        { h: 'Still to buy', num: true, v: (r) => num(r.need, 3) },
        { h: 'Target', num: true, v: (r) => num(r.target, 3) },
        { h: 'Received', num: true, v: (r) => num(r.got, 3) },
      ], top.slice(from, from + PER), { from, empty: 'No company still has credits to buy' })
        + pageFoot(top.length, pg, PER, `${num(list.length, 0)} producers still have credits to buy`)
        + hint(`Tonnes, current year${data.updatedAt ? `, as of ${atDate(data.updatedAt)} ${atTime(data.updatedAt)} IST` : ''}, whichever day is selected above. Still to buy is the target minus credits received, counted for each metal and registration, so extra credits in one do not reduce another.${skipped ? ` ${skipped === 1 ? 'One entry is' : `${skipped} entries are`} left out: the portal lists the same GST number under another company name.` : ''}`);
    };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b && !b.disabled) { pg = +b.dataset.pg; draw(); el.querySelector('.pager [aria-current]')?.focus({ preventScroll: true }); } });
    el.addEventListener('change', (e) => {
      if (!e.target.matches('[data-per]')) return;
      const first = (pg - 1) * PER; PER = +e.target.value; pg = Math.floor(first / PER) + 1;   // stay at the same companies
      try { localStorage.setItem('mewepr-top-rows', PER); } catch { /* not remembered */ }
      draw(); el.querySelector('[data-per]').focus({ preventScroll: true });
    });
    draw();
  }
  async function fillDir(el) {
    el.dataset.ready = '1';
    const data = await get('/data/ewaste/latest.json');
    const cats = el.dataset.cats.split(',');
    const all = (data?.regs || []).filter((r) => cats.includes(r.category)).map((r) => ({ ...r, cap: capOf(r.info), type: String(r.info || '').split('|')[0].trim() }));
    if (!all.length) { el.innerHTML = '<div class="na">The list could not be loaded.</div>'; return; }
    const hasCap = cats.includes('Recycler');
    const st = { cat: cats[0], status: 'Authorized', q: '', sort: hasCap ? 'cap' : 'name', pg: 1, per: 5 };
    const count = (fn) => all.filter(fn).length;
    const statuses = [...STATUS_ORDER, ...[...new Set(all.map((r) => r.status))].filter((x) => x && !STATUS_ORDER.includes(x)).sort()];
    el.innerHTML = `
      <div class="dir-bar">
        <div class="chips dir-cats">${cats.map((c) => `<button type="button" data-cat="${esc(c)}">${esc(c)}s <span class="muted">${num(count((r) => r.category === c), 0)}</span></button>`).join('')}</div>
        <select class="dir-status" aria-label="Status"><option value="">All statuses</option>${statuses.map((x) => `<option>${esc(x)}</option>`).join('')}</select>
        ${hasCap ? '<select class="dir-sort" aria-label="Sort"><option value="cap">Largest capacity first</option><option value="name">Name A–Z</option></select>' : ''}
        <input class="dir-q" type="search" placeholder="Search company, state or district" aria-label="Search companies">
      </div>
      <div class="dir-out"></div>`;
    const draw = () => {
      el.querySelectorAll('.dir-cats button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === st.cat)));
      el.querySelector('.dir-status').value = st.status;
      const q = st.q.trim().toLowerCase();
      let list = all.filter((r) => r.category === st.cat && (!st.status || r.status === st.status)
        && (!q || `${r.name} ${r.state} ${r.district}`.toLowerCase().includes(q)));
      const capCol = hasCap && st.cat === 'Recycler';
      list.sort(st.sort === 'cap' && capCol ? (x, y) => (y.cap ?? -1) - (x.cap ?? -1) || x.name.localeCompare(y.name) : (x, y) => x.name.localeCompare(y.name));
      const total = list.length;
      const cols = [
        { h: 'Company', html: true, v: (r) => coLink(r.name), cls: 'co' },
        { h: 'State', v: (r) => r.state || '–' },
        { h: 'District', v: (r) => place(r.district) },
        ...(capCol ? [{ h: 'Capacity (MTA)', num: true, v: (r) => (r.cap == null ? '–' : num(r.cap, 0)) }] : []),
        ...(st.cat !== 'Producer' ? [{ h: 'Type', v: (r) => r.type || '–', cls: 'sm' }] : []),
        { h: 'Status', html: true, v: (r) => stagePill(r.status) },
      ];
      const capSum = capCol ? list.reduce((t, r) => t + (r.cap || 0), 0) : 0;
      const from = ((st.pg = Math.min(Math.max(1, st.pg), Math.max(1, Math.ceil(total / st.per)))) - 1) * st.per;
      el.querySelector('.dir-out').innerHTML = table(cols, list.slice(from, from + st.per), { from, empty: 'No company matches' })
        + pageFoot(total, st.pg, st.per, capCol && total ? `total capacity ${num(capSum, 0)} MTA` : '');
    };
    el.addEventListener('click', (e) => {
      const c = e.target.closest('.dir-cats button'); if (c) { st.cat = c.dataset.cat; st.pg = 1; draw(); return; }
      const b = e.target.closest('[data-pg]'); if (b && !b.disabled) { st.pg = +b.dataset.pg; draw(); el.querySelector('.pager [aria-current]')?.focus({ preventScroll: true }); }
    });
    el.addEventListener('change', (e) => { if (e.target.matches('[data-per]')) { const f = (st.pg - 1) * st.per; st.per = +e.target.value; st.pg = Math.floor(f / st.per) + 1; draw(); } });
    el.querySelector('.dir-status').onchange = (e) => { st.status = e.target.value; st.pg = 1; draw(); };
    if (hasCap) el.querySelector('.dir-sort').onchange = (e) => { st.sort = e.target.value; st.pg = 1; draw(); };
    let tq; el.querySelector('.dir-q').oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => { st.q = e.target.value; st.pg = 1; draw(); }, 150); };
    draw();
  }

  // ---- company search: one company across E-Waste, Battery and Used Oil ----
  // the same company is matched by name (M/s, Pvt/Ltd, punctuation and case ignored)
  const nkey = (s) => String(s || '').toUpperCase()
    .replace(/^M\s*\/\s*S\.?\s+/, '').replace(/^MESSRS\.?\s+/, '')
    .replace(/&/g, ' AND ').replace(/\bPVT\b\.?/g, 'PRIVATE').replace(/\bPRIV\b\.?/g, 'PRIVATE').replace(/\bLTD\b\.?/g, 'LIMITED').replace(/\bCO\b\.?/g, 'COMPANY')
    .replace(/[^A-Z0-9]+/g, ' ').trim();
  const coLink = (name) => `<a class="colink" href="/company?c=${encodeURIComponent(nkey(name))}" data-nav>${esc(name)}</a>`;
  let coKey = new URLSearchParams(location.search).get('c') || '';
  let COIDX = null;

  async function companyIndex() {
    if (COIDX) return COIDX;
    const [ew, bt, cr, uo, ...hs] = await Promise.all(['/data/ewaste/latest.json', '/data/battery/latest.json', '/data/credits/latest.json', '/data/latest.json', '/data/ewaste/history.json', '/data/battery/history.json', '/data/credits/history.json', '/data/history.json', '/data/older/battery.json', '/data/older/oil.json'].map(get));
    const idx = new Map();
    const at = (name) => { const k = nkey(name); if (!k) return null; if (!idx.has(k)) idx.set(k, { key: k, name: String(name).trim(), regs: [], credits: [] }); return idx.get(k); };
    for (const r of ew?.regs || []) at(r.name)?.regs.push({ stream: 'E-Waste', role: r.category, state: r.state, place: r.district, status: r.status, cap: capOf(r.info), info: String(r.info || '').split('|')[0].trim() });
    for (const r of bt?.regs || []) at(r.name)?.regs.push({ stream: 'Battery', role: r.category, state: r.state, place: '', status: r.status || 'Registered', since: r.date, info: r.info || '' });
    for (const r of uo?.apps || []) at(r.unit)?.regs.push({ stream: 'Used Oil', role: r.category, state: r.state, place: r.district, status: r.status, since: r.date });
    for (const r of uo?.certs || []) { const e = at(r.company); if (e) e.certs = r; }
    for (const r of cr?.rows || []) at(r.name)?.credits.push(r);
    // a readable display name: prefer the one written in capitals by the portal lists, else the first seen
    // companies the portal no longer lists stay searchable from our own record
    const past = (name, p) => { const e = at(name); if (e) (e.past ??= []).push(p); };
    ['E-Waste', 'Battery', '', 'Used Oil'].forEach((stream, i) => { for (const r of Object.values(hs[i]?.rows || {})) if (r.h.at(-1)[1] === null) past(r.n, { stream: stream || (r.s.startsWith('battery') ? 'Battery' : 'Used Oil'), state: r.st }); });
    for (const m of [...(hs[4]?.moves || []), ...(hs[4]?.unlisted || [])]) past(m.name, { stream: 'Battery', state: m.state });
    for (const m of hs[5]?.targets || []) past(m.name, { stream: 'Used Oil', state: m.state });
    COIDX = [...idx.values()].filter((e) => e.regs.length || e.credits.length || e.certs || e.past);
    return COIDX;
  }

  // ---- long lists: day-by-day figures, every movement, balances, targets (search, filters, pages) ----
  // figures from before our own checks began come from data/older/*.json (the daily reports supplied on 18 Dec 2026)
  const listBlock = (id, title, note = '', arg = '') => blk(`${h3('≡', title, note)}<div class="dir" data-list="${id}" data-arg="${esc(arg)}"><div class="na ld">Loading the list…</div></div>`);
  const dayEnd = (d) => new Date(Date.parse(`${d}T00:00:00+05:30`) + 864e5 - 1).toISOString();
  const istDay = (iso) => atDate(iso).split('-').reverse().join('-');
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  // a recorded row at a moment: undefined = before it was first read, null = not on the portal list
  const valueAt = (rec, iso) => { let v; for (const [at, f] of rec.h) { if (at > iso) break; v = f === null ? null : { ...(v || {}), ...f }; } return v; };
  // every movement of one figure: [{at, old, new}] (old null = first time on the list, new null = left the list)
  const stepsOf = (rec, from, f) => {
    const out = []; let v = null, first = true;
    for (const [at, x, p] of rec.h) {
      const nv = x === null ? null : f in x ? x[f] : v;
      if (!(first && at === from) && p !== 'p' && nv !== v) out.push({ at, old: v, new: nv });
      v = nv; first = false;
    }
    return out;
  };
  const MOVE = { battery: 'Received', batteryTarget: 'Target', batteryRecycler: 'Transferred', batteryGenerated: 'Generated', usedOilBought: 'Received', usedOilTarget: 'Target', usedOil: 'Transferred', usedOilGenerated: 'Generated' };
  // Battery rows are kept only while the figure is above 0, so a missing one means 0 on the portal: the company is still listed there
  const noteOf = (s, bat, h) => {
    if (s.new === null) return bat ? 'Back to 0 on the portal' : 'No longer on the portal list';
    if (s.old !== null) return '';
    if (h.some(([at, f]) => f === null && at < s.at)) return bat ? 'Above 0 again' : 'Back on the portal list';
    return bat ? 'Up from 0' : 'First time on the list';
  };
  const MOVE_OLD = { Procured: 'Received', Denominated: 'Balance changed' };
  const moveKey = (r) => r.at || `${r.day}T00:00:00Z`;
  // all movements of a stream, newest first: our hourly record plus the older daily reports
  async function movesOf(stream) {
    const bat = stream === 'Battery';
    const [H, old] = await Promise.all([get('/data/credits/history.json'), get(`/data/older/${bat ? 'battery' : 'oil'}.json`)]);
    const out = [], rep = (t) => [t, 'Daily report'].filter(Boolean).join(' · ');
    for (const r of Object.values(H?.rows || {})) {
      if (!MOVE[r.s] || r.s.startsWith('battery') !== bat) continue;
      for (const s of stepsOf(r, H.from[r.s], 'value')) out.push({ at: s.at, name: r.n, state: r.st, what: MOVE[r.s], item: bat ? r.i : String(r.i).replace(/^Used oil ?/, ''), q: r6((s.new ?? 0) - (s.old ?? 0)), note: noteOf(s, bat, r.h) });
    }
    for (const m of old?.moves || []) out.push({ day: m.at, from: m.from, name: m.name, state: m.state, what: MOVE_OLD[m.what] || m.what, item: 'Lead', q: m.q, note: rep(m.first ? 'First time on the list' : '') });
    for (const m of old?.targets || []) out.push({ day: m.at, name: m.name, state: m.state, what: 'Target', item: '', q: m.q, note: rep(m.what === 'Generated' ? 'New target' : m.what === 'Increased' ? 'Target raised' : 'Target lowered') });
    return out.sort((a, b) => moveKey(b).localeCompare(moveKey(a)) || Math.abs(b.q) - Math.abs(a.q));
  }
  const whenCell = (r) => (r.at ? when(r.at) : `<span class="nw">${dmy(r.day)}</span>${r.from ? `<div class="muted nw">since ${dmy(r.from)}</div>` : ''}`);
  const moveCols = (metalCol) => [
    { h: 'Seen on', html: true, v: whenCell, cls: 'sm' },
    { h: 'Company', html: true, v: (r) => coLink(r.name), cls: 'co' },
    { h: 'State', v: (r) => r.state || '–' },
    { h: 'What', v: (r) => r.what },
    { h: metalCol, v: (r) => r.item || '–', cls: 'sm' },
    { h: 'Change', num: true, html: true, v: (r) => `<span class="${r.q > 0 ? 'up' : 'down'} nw">${r.q > 0 ? '+' : ''}${num(r.q, r.day || r.at < SIX_FROM ? 3 : 6, 3)}</span>` },
    { h: 'Note', v: (r) => r.note || '–', cls: 'sm' },
  ];
  // one row per day, newest first; pick(saved figures of a day) -> array of figures
  function dayRows(old, hist, pick) {
    const days = new Map(Object.entries(old || {}).map(([d, v]) => [d, { d, v }]));
    for (const d of Object.keys(hist || {})) { const v = pick(hist[d]); if (v.every((x) => x != null && !Number.isNaN(x))) days.set(d, { d, v }); }
    const list = [...days.values()].sort((a, b) => a.d.localeCompare(b.d));
    list.forEach((r, i) => { r.p = list[i - 1]; });
    return list.reverse();
  }
  const dayCol = { h: 'Day', html: true, v: (r) => `<span class="nw">${dmy(r.d)}</span>`, cls: 'sm' };
  // of: the figure this one is a percentage of
  const dfig = (h, i, dp, of = -1) => ({ h, num: true, html: true, v: (r) => {
    const c = r.p && !r.bad && !r.p.bad ? r6(r.v[i] - r.p.v[i]) : 0;
    return `${num(r.v[i], dp)}${r.bad && i === 0 ? '*' : ''}${of >= 0 && !r.bad ? `<div class="small muted">${num((100 * r.v[i]) / r.v[of], 2)}%</div>` : ''}${Math.abs(c) >= 0.5 * 10 ** -dp ? `<div class="small ${c > 0 ? 'up' : 'down'}">${c > 0 ? '+' : ''}${num(c, dp)}</div>` : ''}`;
  } });
  const OLD_NOTE = (d) => `Days before ${d} come from the daily reports supplied on 18 Dec 2026, which read the portal once a day; from then on each day shows our last check of that day. The small coloured figure is the change since the row below it.`;
  const entries = (o, f) => Object.fromEntries(Object.entries(o || {}).map(([d, v]) => [d, f(v)]));

  const LISTS = {
    async ewDays(which) {
      const [old, hist] = await Promise.all([get('/data/older/ewaste.json'), get('/data/ewaste/cards-history.json')]);
      const sum = (s, c) => { const t = Object.keys(s).map((k) => k.split('|')[0]).find((k) => /^EPR Targets & Credits FY/.test(k)); const v = ['Iron', 'Gold', 'Copper', 'Aluminium'].map((m) => s[`${t}|${m}|${c}`]); return v.some((x) => x == null) ? null : r6(v.reduce((a, b) => a + +b, 0)); };
      const three = (t, a) => [t, a, t == null || a == null ? null : r6(t - a)];
      const rows = dayRows(entries(old?.days, (v) => three(v[0], v[1])), hist, (s) => three(sum(s, 'EPR Target'), sum(s, 'Target Achieved')));
      const T = dfig('Target (MT)', 0, 3), A = dfig('Achieved (MT)', 1, 3, 0);
      return { rows, cols: [dayCol, ...(which === 'recycler' ? [A, T] : [T, A]), dfig('Still to achieve (MT)', 2, 3)], note: `${OLD_NOTE('7 Dec 2026')} Iron, copper, aluminium and gold added together.` };
    },
    async batDays(arg) {
      const [which, m] = arg.split('|'), prod = which === 'producer';
      const [old, hist] = await Promise.all([m === 'Lead' ? get('/data/older/battery.json') : null, get('/data/battery/cards-history.json')]);
      const rows = dayRows(entries(old?.days, (v) => (prod ? [v[0], v[1], r6(v[0] - v[1])] : [v[2], v[1], v[3]])), hist, (s) => {
        const f = (g, c) => s[`${g}|${m}|${c} (t)`], t = f('EPR Targets', 'EPR Target'), p = f('EPR Targets', 'Credits Procured');
        return prod ? [t, p, t == null || p == null ? null : r6(t - p)] : ['Generated', 'Transferred', 'Available'].map((c) => f('Recycler Credits', `Credits ${c}`));
      });
      for (const r of rows) if (prod && r.d === '2026-09-21') r.bad = true;       // ten times every other day
      return { rows, cols: prod ? [dayCol, dfig('EPR target (t)', 0, 3), dfig('Credits received (t)', 1, 3, 0), dfig('Still to buy (t)', 2, 3)] : [dayCol, dfig('Generated (t)', 0, 3), dfig('Transferred (t)', 1, 3, 0), dfig('Available (t)', 2, 3)],
        note: (old ? OLD_NOTE('7 Dec 2026') : 'Our last check of each day, since 7 Dec 2026. The small coloured figure is the change since the row below it.') + (old && prod ? ' * The report of 21-09-2026 gives a target ten times that of every other day, most likely a mistake; it is shown as given.' : '') };
    },
    async oilDays() {
      const [old, hist] = await Promise.all([get('/data/older/oil.json'), get('/data/cards-history.json')]);
      const rows = dayRows(entries(old?.days, (v) => v.slice(0, 3)), hist, (s) => ['Generated', 'Transferred', 'Available'].map((c) => toNum(s[`Recyclers|Certificate ${c}`])));
      return { rows, cols: [dayCol, dfig('Generated (MT)', 0, 2), dfig('Transferred (MT)', 1, 2, 0), dfig('Available (MT)', 2, 2)], note: `${OLD_NOTE('5 Dec 2026')} 6 Dec 2026 also comes from those reports.` };
    },
    async batMoves(m) {
      const all = await movesOf('Battery');
      return { rows: m === 'All' ? all : all.filter((r) => r.item === m), filters: [['All movements', 'what']], cols: moveCols('Metal'), note: 'Tonnes. Every rise and fall seen on the portal for each company: targets, credits received (producers), credits generated and transferred (recyclers). “Daily report” rows (28 Sep to 9 Dec 2026, Lead only) come from the reports supplied on 18 Dec 2026. “Balance changed” is called Denominated in those reports.' };
    },
    async oilMoves() {
      return { rows: await movesOf('Used Oil'), filters: [['All movements', 'what']], cols: moveCols('Year'), note: 'Tonnes. Every rise and fall seen on the portal for each company. “Daily report” rows (target changes from 17 Jan to 28 Nov 2026) come from the reports supplied on 18 Dec 2026.' };
    },
    // recyclers' balances on the chosen day, against the day before
    async batAvail(arg) {
      const [m, d] = arg.split('|');
      const [H, L, ix, old, cards] = await Promise.all([get('/data/credits/history.json'), get('/data/credits/latest.json'), get('/data/credits/index.json'), get('/data/older/battery.json'), get('/data/battery/cards-history.json')]);
      if (!H || !L) return null;
      const end = dayEnd(d), pd = (ix?.days || []).map((x) => x.date).filter((x) => x < d).sort().pop(), pend = pd && dayEnd(pd), by = new Map();
      const put = (key, sec, row, rec) => {
        const at = (iso) => (!iso || H.from[sec] > iso ? undefined : rec ? valueAt(rec, iso) : row), now = at(end), was = at(pend);
        if (now == null) return;
        const k = key.replace(/^BAT[GR]\|/, ''), e = by.get(k) || { name: row?.name || rec.n, state: row?.state || rec.st, city: row?.city || rec.c, item: row?.item || rec.i };
        if (sec === 'batteryGenerated') e.gen = now.value; else e.used = now.value;
        if (now.avail != null) { e.avail = now.avail; if (was?.avail != null) e.d = r6(now.avail - was.avail); }
        by.set(k, e);
      };
      const done = new Set();
      for (const r of L.rows) if (/^battery(Generated|Recycler)$/.test(r.section)) { done.add(r.key); put(r.key, r.section, r, H.rows[r.key]); }
      for (const [k, r] of Object.entries(H.rows)) if (/^battery(Generated|Recycler)$/.test(r.s) && !done.has(k)) put(k, r.s, null, r);
      // recyclers the report of 18 Dec 2026 lists with a balance, but the portal's list has left out since our first check
      const extra = d >= '2026-12-18' && /^(All|Lead)$/.test(m) ? (old?.unlisted || []).filter((r) => ![...by.values()].some((e) => e.item === 'Lead' && nkey(e.name) === nkey(r.name))).map((r) => ({ ...r, item: 'Lead', off: true })) : [];
      const own = [...by.values()].filter((e) => m === 'All' || e.item === m), sumA = (l) => l.reduce((t, r) => t + (r.avail || 0), 0), dash = m === 'All' ? null : cards?.[d]?.[`Recycler Credits|${m}|Credits Available (t)`];
      const rows = [...own, ...extra].sort((a, b) => Math.abs(b.d || 0) - Math.abs(a.d || 0) || (b.avail || 0) - (a.avail || 0));
      return { rows, filters: [['All states', 'state'], ...(m === 'All' ? [['All metals', 'item']] : [])], empty: 'Recycler balances are recorded from 8 Dec 2026', cols: [...co('Recycler'), ...(m === 'All' ? [{ h: 'Metal', v: (r) => r.item, cls: 'sm' }] : []),
        { h: 'Generated', num: true, v: (r) => (r.off ? '–' : num(r.gen, 3)) }, { h: 'Transferred', num: true, v: (r) => (r.off ? '–' : num(r.used ?? 0, 3)) }, { h: 'Available', num: true, html: true, v: (r) => `<b>${num(r.avail, 3)}</b>${r.off ? '<div class="small muted">not on the portal list</div>' : ''}` },
        { h: pd ? `Since ${dmy(pd)}` : 'Change', num: true, html: true, v: (r) => (r.d == null ? '–' : r.d ? signed(r.d, 3) : '0') }],
        total: m === 'All' ? null : (l) => `${num(l.reduce((t, r) => t + (r.avail || 0), 0), 3)} t available in this list`, note: `Tonnes, at our last check on ${dmy(d)}. Balances that changed come first, then the largest.${extra.length ? ` ${extra.length} recyclers marked “not on the portal list” (${num(sumA(extra), 3)} t of Lead) come from the daily report of 18 Dec 2026; the portal’s list has left them out in every check of ours since 8 Dec 2026.` : ''}${dash != null && own.length && Math.abs(dash - sumA(own)) > 0.01 ? ` The portal’s dashboard shows ${num(dash, 3)} t available for ${m}, but the recyclers on its own list add up to ${num(sumA(own), 3)} t; it does not say who holds the rest.` : ''}` };
    },
    async oilTargets() {
      const [L, H, old] = await Promise.all([get('/data/credits/latest.json'), get('/data/credits/history.json'), get('/data/older/oil.json')]);
      if (!L) return null;
      const by = new Map(), list = L.uoTargets?.length ? L.uoTargets : L.rows.filter((r) => r.section === 'usedOilTarget').map((r) => ({ ...r, fy: String(r.item).slice(-9), target: r.value }));
      const fys = [...new Set(list.map((t) => t.fy))].sort(), lastFy = fys.at(-1);
      const got = new Map(L.rows.filter((r) => r.section === 'usedOilBought').map((r) => [r.key.slice(4), r.value]));
      const change = new Map(), note = (n, d, q) => { const k = nkey(n); if (!change.has(k) || change.get(k).d < d) change.set(k, { d, t: `${q > 0 ? '+' : ''}${num(q, 2)}` }); };
      for (const m of old?.targets || []) note(m.name, m.at, m.q);
      for (const r of Object.values(H?.rows || {})) if (r.s === 'usedOilTarget') for (const s of stepsOf(r, H.from[r.s], 'value')) note(r.n, istDay(s.at), r6((s.new ?? 0) - (s.old ?? 0)));
      for (const t of list) {
        if (/\btest\b/i.test(t.name)) continue;                                  // the portal's own test entries
        const k = t.key.split('|').pop(), e = by.get(k) || { name: t.name, state: t.state, address: t.address, y: {}, got: got.get(k) ?? 0, ch: change.get(nkey(t.name)) };
        e.y[t.fy] = t.target; if (t.fy === lastFy) { e.qual = t.qual; e.adj = t.adj; }
        by.set(k, e);
      }
      const two = (v) => (v == null ? '–' : num(v, 2));
      return { rows: [...by.values()].sort((a, b) => (b.y[lastFy] || 0) - (a.y[lastFy] || 0)), filters: [['All states', 'state']], sorts: [['Largest target first', null], ['Latest change first', (a, b) => String(b.ch?.d || '').localeCompare(String(a.ch?.d || ''))]], cols: [
        { h: 'Producer', html: true, v: (r) => `${coLink(r.name)}${addrLine(r)}`, cls: 'co' }, { h: 'State', v: (r) => r.state || '–' },
        ...fys.map((y) => ({ h: `Target ${y.replace(/-20/, '-')}`, num: true, v: (r) => two(r.y[y]) })),
        { h: 'Qualifying EPR', num: true, v: (r) => two(r.qual) }, { h: 'Adjusted target', num: true, v: (r) => two(r.adj) }, { h: 'Received', num: true, v: (r) => two(r.got) },
        { h: 'Last target change', html: true, v: (r) => (r.ch ? `<span class="nw">${dmy(r.ch.d)}</span><div class="small muted">${esc(r.ch.t)}</div>` : '–'), cls: 'sm' }],
        note: `Tonnes, as on the latest check, whichever day is selected above. Qualifying EPR and Adjusted target are the portal’s own figures for ${esc(lastFy || 'the latest year')}. “Received” is the certificates received so far. Target changes are known from 17 Jan 2026.` };
    },
    async oilCerts(d) {
      const [H, L, old, ix] = await Promise.all([get('/data/history.json'), get('/data/latest.json'), get('/data/older/oil.json'), get('/data/index.json')]);
      if (!H || !L) return null;
      const end = dayEnd(d), pd = (ix?.days || []).map((x) => x.date).filter((x) => x < d).sort().pop(), pend = pd && dayEnd(pd), from = H.from['Recycler Certificates'];
      const was = new Map((old?.certs || []).map((c) => [c.key, c])), rows = [], done = new Set();
      const add = (key, cur, rec) => {
        const at = (iso) => (!iso || from > iso ? undefined : rec ? valueAt(rec, iso) : cur), now = at(end), p = at(pend);
        if (!now) return;
        const moved = (f) => (rec ? stepsOf(rec, from, f).filter((s) => s.at <= end) : []), tr = moved('transferred'), ch = [...tr, ...moved('generated')].map((s) => s.at).sort().pop(), o = was.get(key);
        const lt = tr.filter((s) => s.old != null && s.new != null).pop();
        const diff = (f) => (p ? r6((now[f] || 0) - (p[f] || 0)) : 0);
        rows.push({ name: cur?.company || rec.n, state: cur?.state || rec.st, city: cur?.district || rec.c, address: cur?.address || '', generated: now.generated || 0, transferred: now.transferred || 0, available: now.available || 0, dg: diff('generated'), dt: diff('transferred'),
          ch: ch ? istDay(ch) : o?.change || '', lt: lt ? { d: istDay(lt.at), q: r6(lt.new - lt.old) } : o?.last ? { d: o.last, q: o.q } : null });
      };
      for (const c of L.certs || []) { const k = `CERT|${c.company.toUpperCase()}|${c.address.toUpperCase()}`; done.add(k); add(k, c, H.rows[k]); }
      for (const [k, r] of Object.entries(H.rows)) if (r.s === 'Recycler Certificates' && !done.has(k)) add(k, null, r);
      const dd = (v) => (v ? `<div class="small ${v > 0 ? 'up' : 'down'}">${v > 0 ? '+' : ''}${num(v, 1)}</div>` : '');
      rows.sort((a, b) => b.ch.localeCompare(a.ch) || b.available - a.available);
      return { rows, filters: [['All states', 'state']], sorts: [['Latest change first', null], ['Most available first', (a, b) => b.available - a.available], ['Most transferred first', (a, b) => b.transferred - a.transferred]], cols: [
        { h: 'Recycler', html: true, v: (r) => `${coLink(r.name)}${addrLine(r)}`, cls: 'co' }, { h: 'Location', html: true, v: (r) => `${esc(r.state || '–')}<div class="muted">${esc(place(r.city))}</div>` },
        { h: 'Generated', num: true, html: true, v: (r) => num(r.generated, 1) + dd(r.dg) }, { h: 'Transferred', num: true, html: true, v: (r) => num(r.transferred, 1) + dd(r.dt) }, { h: 'Available', num: true, html: true, v: (r) => `<b>${num(r.available, 1)}</b>` },
        { h: 'Last change', html: true, v: (r) => (r.ch ? `<span class="nw">${dmy(r.ch)}</span>` : '–'), cls: 'sm' },
        { h: 'Last transfer', html: true, v: (r) => (r.lt ? `<span class="nw">${dmy(r.lt.d)}</span>${r.lt.q ? `<div class="small muted">${r.lt.q > 0 ? '+' : ''}${num(r.lt.q, 1)}</div>` : ''}` : '–'), cls: 'sm' }],
        total: (l) => `${num(l.reduce((t, r) => t + r.available, 0), 1)} MT available in this list`,
        note: `MT, at our last check on ${dmy(d)}${pd ? `; the small coloured figure is the change since ${dmy(pd)}` : ''}. Dates before 5 Dec 2026 come from the daily reports supplied on 18 Dec 2026. A balance below zero is the portal’s own figure.` };
    },
  };
  async function fillList(el) {
    el.dataset.ready = '1';
    let D; try { D = await LISTS[el.dataset.list](el.dataset.arg); } catch (e) { console.warn('list', el.dataset.list, e); }
    if (!D) { el.innerHTML = '<div class="na">The list could not be loaded.</div>'; return; }
    const named = D.cols.some((c) => c.cls === 'co'), fv = {};
    let per = 5, pg = 1, q = '', sort = 0;
    const opts = (k) => [...new Set(D.rows.map((r) => r[k]).filter(Boolean))].sort();
    el.innerHTML = (named ? `<div class="dir-bar">${(D.filters || []).map(([t, k]) => `<select data-k="${k}" aria-label="${t}"><option value="">${t}</option>${opts(k).map((x) => `<option>${esc(x)}</option>`).join('')}</select>`).join('')}${D.sorts ? `<select data-sort aria-label="Sort">${D.sorts.map(([t], i) => `<option value="${i}">${t}</option>`).join('')}</select>` : ''}<input type="search" placeholder="Search company" aria-label="Search company"></div>` : '') + '<div class="dir-out"></div>';
    const draw = () => {
      const w = nkey(q).split(' ').filter(Boolean);
      let list = D.rows.filter((r) => Object.entries(fv).every(([k, v]) => !v || r[k] === v) && (!w.length || w.every((x) => nkey(r.name).includes(x))));
      if (D.sorts?.[sort]?.[1]) list = list.slice().sort(D.sorts[sort][1]);
      const pages = Math.max(1, Math.ceil(list.length / per)), from = ((pg = Math.min(Math.max(1, pg), pages)) - 1) * per;
      el.querySelector('.dir-out').innerHTML = table(D.cols, list.slice(from, from + per), { from, empty: D.rows.length ? 'Nothing matches' : D.empty || 'Nothing recorded' })
        + pageFoot(list.length, pg, per, D.total && list.length ? D.total(list) : '') + hint(D.note);
    };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b && !b.disabled) { pg = +b.dataset.pg; draw(); el.querySelector('.pager [aria-current]')?.focus({ preventScroll: true }); } });
    el.addEventListener('change', (e) => {
      const t = e.target;
      if (t.matches('[data-per]')) { const f = (pg - 1) * per; per = +t.value; pg = Math.floor(f / per) + 1; }
      else if (t.matches('[data-k]')) { fv[t.dataset.k] = t.value; pg = 1; }
      else if (t.matches('[data-sort]')) { sort = +t.value; pg = 1; } else return;
      draw();
    });
    let tq; el.addEventListener('input', (e) => { if (e.target.type === 'search') { clearTimeout(tq); tq = setTimeout(() => { q = e.target.value; pg = 1; draw(); }, 150); } });
    draw();
  }

  // ---- the complete record of one company: every figure, when it was first read, every change, its value on any day ----
  const SEC_NAME = { batteryTarget: 'EPR target', battery: 'Credits received', batteryGenerated: 'Credits generated', batteryRecycler: 'Credits transferred', usedOilTarget: 'EPR target', usedOilBought: 'Certificates received', usedOilQualifying: 'Qualifying EPR' };
  const FIELD = { stage: 'Stage', date: 'Date', received: 'Received', info: 'Details', name: 'Name', address: 'Address', state: 'State', district: 'District', gst: 'GST number', avail: 'Available', target: 'Target', qual: 'Qualifying EPR', adj: 'Adjusted target' };
  async function companyRecord(key) {
    const out = [];
    await Promise.all([['', 'Used Oil'], ['ewaste/', 'E-Waste'], ['battery/', 'Battery'], ['credits/', '']].map(async ([dir, stream]) => {
      const [H, L] = await Promise.all([get(`/data/${dir}history.json`), get(`/data/${dir}latest.json`)]);
      if (!H || !L) return;
      const seen = new Set();
      const add = (k, s, n, i, now, rec) => {
        if (nkey(n) !== key || seen.has(k)) return; seen.add(k);
        if (s === 'usedOil' || s === 'usedOilGenerated') return;                  // the same certificates are in the Used Oil list, read since 5 Dec
        const from = H.from[s], h = rec ? rec.h : from && now ? [[from, now]] : null; if (!h) return;
        const base = { stream: stream || (s.startsWith('battery') ? 'Battery' : 'Used Oil'), s, item: i || '', h, from };
        if (s === 'Recycler Certificates') for (const f of ['generated', 'transferred', 'available']) out.push({ ...base, f, label: `Certificates ${f}` });
        else if (dir === 'credits/') out.push({ ...base, f: s === 'usedOilQualifying' ? 'qual' : 'value', label: SEC_NAME[s] || s });
        else out.push({ ...base, f: 'stage', label: `${s} registration`, reg: true });
      };
      const val = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''));
      for (const r of L.rows || []) add(r.key, r.section, r.name, r.item, val({ value: r.value, avail: r.avail }), H.rows[r.key]);
      for (const r of L.uoTargets || []) add(r.key, 'usedOilQualifying', r.name, `FY ${r.fy}`, val({ target: r.target, qual: r.qual, adj: r.adj }), H.rows[r.key]);
      for (const r of L.regs || []) add(r.key, r.category, r.name, '', val({ stage: r.status, info: r.info }), H.rows[r.key]);
      for (const r of L.apps || []) add(r.key, r.category, r.unit, '', val({ stage: r.status }), H.rows[r.key]);
      for (const r of L.certs || []) { const k = `CERT|${r.company.toUpperCase()}|${r.address.toUpperCase()}`; add(k, 'Recycler Certificates', r.company, '', val({ generated: r.generated, transferred: r.transferred, available: r.available }), H.rows[k]); }
      for (const [k, r] of Object.entries(H.rows)) add(k, r.s, r.n, r.i, null, r);
    }));
    const order = ['E-Waste', 'Battery', 'Used Oil'];
    return out.sort((a, b) => order.indexOf(a.stream) - order.indexOf(b.stream) || !!b.reg - !!a.reg || a.label.localeCompare(b.label) || a.item.localeCompare(b.item));
  }
  async function drawRecord(box, key, n) {
    const [recs, ob, oo] = await Promise.all([companyRecord(key), get('/data/older/battery.json'), get('/data/older/oil.json')]);
    if (coKey !== key || !box?.isConnected) return;
    const val = (r, v) => v && (v[r.f] ?? (r.reg ? 'Registered' : null));        // Battery lists only registered companies and gives no stage
    const show = (r, v) => (v == null ? '–' : r.reg ? stagePill(v) : num(v, 6, r.stream === 'Battery' ? 3 : 2));
    const fig = (r) => `${esc(r.label)}${r.item ? `<div class="muted">${esc(String(r.item).replace(/^Used oil ?/, '') || 'all years')}</div>` : ''}`;
    const plus = (q) => `<span class="${q > 0 ? 'up' : 'down'} nw">${q > 0 ? '+' : ''}${num(q, 6, 3)}</span>`, plain = (v) => esc(v == null ? '–' : typeof v === 'number' ? num(v, 6, 0) : v);
    const bat0 = (r) => !r.reg && r.s.startsWith('battery');                      // kept only while above 0: missing = 0, the company is still listed
    const changes = [];
    for (const r of recs) {
      let v = null;
      r.h.forEach(([at, x, p], i) => {
        const now = x === null ? null : { ...(v || {}), ...x }, a = val(r, v), b = val(r, now);
        if (!(i === 0 && at === r.from) && p !== 'p') {
          if (now === null) changes.push({ at, r, html: `${bat0(r) ? 'Back to 0 on the portal' : 'No longer on the portal list'}${a != null ? ` (was ${show(r, a)})` : ''}` });
          else if (v === null) changes.push({ at, r, html: `${bat0(r) ? (i ? 'Above 0 again' : 'Up from 0') : i ? 'Back on the portal list' : 'First time on the portal list'}: ${show(r, b)}` });
          else if (a !== b) changes.push({ at, r, html: `${show(r, a)} → ${show(r, b)}${r.reg ? '' : ` ${plus(r6((b ?? 0) - (a ?? 0)))}`}` });
          else if (r.s !== 'Recycler Certificates') {
            const f = Object.keys(x).filter((k) => FIELD[k] && k !== r.f);
            if (f.length) changes.push({ at, r, html: f.map((k) => `${FIELD[k]}: ${plain(v[k])} → ${plain(now[k])}`).join('<br>') });
          }
        }
        v = now;
      });
    }
    const OLD = { Target: 'EPR target', Procured: 'Credits received', Transferred: 'Credits transferred', Generated: 'Credits generated', Denominated: 'Balance changed' };
    for (const m of ob?.moves || []) if (nkey(m.name) === key) changes.push({ day: m.at, from: m.from, r: { stream: 'Battery', label: OLD[m.what], item: 'Lead' }, html: `${plus(m.q)} <span class="muted">daily report</span>` });
    for (const m of oo?.targets || []) if (nkey(m.name) === key) changes.push({ day: m.at, r: { stream: 'Used Oil', label: 'EPR target', item: '' }, html: `${plus(m.q)} <span class="muted">daily report</span>` });
    changes.sort((a, b) => moveKey(b).localeCompare(moveKey(a)));
    const max = istDay(new Date().toISOString()), min = '2026-12-05';
    const figures = (d) => {
      const end = dayEnd(d), start = new Date(Date.parse(end) - 864e5).toISOString();
      return table([
        { h: 'Portal', html: true, v: (r) => streamTag(r.stream) }, { h: 'Figure', html: true, v: fig, cls: 'co' },
        { h: 'First recorded', html: true, v: (r) => `${when(r.h[0][0])}<div class="muted">${r.h[0][0] === r.from ? 'already on the portal' : bat0(r) ? 'up from 0' : 'new on the portal'}: ${show(r, val(r, r.h[0][1]))}</div>`, cls: 'sm' },
        { h: `On ${dmy(d)}`, html: true, num: true, v: (r) => { const v = valueAt(r, end); return v === undefined ? `<span class="muted">${r.h[0][0] === r.from ? 'not yet read' : bat0(r) ? '0' : 'not listed'}</span>` : v === null ? bat0(r) ? '0' : '<span class="muted">not listed</span>' : show(r, val(r, v)); } },
        { h: 'Changed that day', html: true, v: (r) => (changes.some((c) => c.r === r && c.at > start && c.at <= end) ? '<b>Yes</b>' : valueAt(r, end) === undefined ? '–' : 'No') },
        { h: 'Last change', html: true, v: (r) => { const l = changes.find((c) => c.r === r); return l ? when(l.at) : '<span class="muted">none recorded</span>'; }, cls: 'sm' },
        { h: 'Now', html: true, num: true, v: (r) => { const v = valueAt(r, '9'); return v === null ? bat0(r) ? '<b>0</b>' : '<span class="pill r">Not listed</span>' : r.reg ? show(r, val(r, v)) : `<b>${show(r, val(r, v))}</b>`; } },
      ], recs, { empty: 'Nothing recorded by our own checks' });
    };
    const un = (ob?.unlisted || []).find((r) => nkey(r.name) === key && !recs.some((x) => x.s === 'batteryGenerated' && x.item === 'Lead'));
    box.innerHTML = h3(n++, 'Every figure on record', 'pick a day to see what it was then') + `<div class="dir-bar"><label class="co-rows">Figures on <input type="date" id="recday" min="${min}" max="${max}" value="${max}"></label></div><div id="recfig">${figures(max)}</div>`
      + hint('Our own checks began on 5 Dec 2026 (Used Oil), 7 Dec (E-Waste, Battery) and 8 Dec (targets and recycler credits). “Already on the portal” means the figure was there at our first check. CPCB publishes no date for it, so it can be older.')
      + (un ? hint(`The daily report of 18 Dec 2026 gives this recycler ${num(un.avail, 3)} t of Lead credits available. The portal’s list of recycler balances has not included it in any check of ours since 8 Dec 2026.`) : '')
      + h3(n++, 'Every recorded change', `${num(changes.length, 0)}, newest first`) + table([
        { h: 'Seen on', html: true, v: whenCell, cls: 'sm' }, { h: 'Portal', html: true, v: (c) => streamTag(c.r.stream) }, { h: 'Figure', html: true, v: (c) => fig(c.r), cls: 'co' }, { h: 'Change', html: true, v: (c) => c.html },
      ], changes, { empty: 'No changes recorded for this company since tracking began' });
    $('recday').onchange = (e) => { const d = e.target.value; if (d >= min && d <= max) $('recfig').innerHTML = figures(d); };
  }

  const STREAM_DOT = { 'E-Waste': '#a6ffa2', Battery: '#24fffd', 'Used Oil': '#f9f871' };
  const streamTag = (s) => `<span class="stag" style="--c:${STREAM_DOT[s] || '#9fb3b3'}"><span class="dot"></span>${esc(s)}</span>`;

  async function companyPage() {
    const body = $('company-body');
    if (!body.querySelector('.co-search')) {
      body.innerHTML = `<div class="co-search"><input id="coq" type="search" autocomplete="off" placeholder="Type a company name, e.g. Attero, Exide, Kirloskar" aria-label="Search companies"><div id="cores" class="co-res" role="listbox"></div></div><div id="coprof"></div>`;
      let tq;
      $('coq').oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => (coKey ? coSuggest(e.target.value) : coListDraw?.(e.target.value)), 120); };
      $('coq').onkeydown = (e) => { if (e.key === 'Enter') { const a = $('cores').querySelector('a') || (!coKey && $('coprof').querySelector('tbody a')); if (a) { e.preventDefault(); a.click(); } } };
    }
    $('cores').innerHTML = '<div class="na ld">Loading the company lists…</div>';
    const idx = await companyIndex();
    $('cores').innerHTML = '';
    if (coKey) await coProfile(coKey);
    else { coList(idx); $('coq').focus({ preventScroll: true }); }
  }

  // every company in one table; the search box above filters it
  let coListDraw = null;
  const listed = (e) => !!(e.regs.length || e.credits.length || e.certs);
  const streamsOf = (e) => [...new Set(listed(e) ? [...e.regs.map((r) => r.stream), ...e.credits.map((c) => (c.section.startsWith('battery') ? 'Battery' : 'Used Oil')), ...(e.certs ? ['Used Oil'] : [])] : e.past.map((r) => r.stream))];
  const rolesOf = (e) => [...new Set([...e.regs.map((r) => r.role), ...(e.regs.length ? [] : e.credits.map((c) => (/^(batteryRecycler|batteryGenerated|usedOil|usedOilGenerated)$/.test(c.section) ? 'Recycler' : 'Producer')))])].filter(Boolean);
  const STATE_FIX = { Gujrat: 'Gujarat', Chattisgarh: 'Chhattisgarh', Orissa: 'Odisha', Pondichery: 'Puducherry', Uttaranchal: 'Uttarakhand', 'Jammu And Kashmir': 'Jammu & Kashmir', 'Dadra & Nagar': 'Dadra & Nagar Haveli' };
  async function coList(idx) {
    const none = { name: '', contact: '', stream: '', role: '', state: '' };
    let st = { ...none }, pg = 1;
    const SIZES = [10, 20, 30, 50];
    let PER = 50; try { const v = +localStorage.getItem('mewepr-rows'); if (SIZES.includes(v)) PER = v; } catch { /* storage blocked */ }
    const all = idx.map((e) => ({ e, streams: streamsOf(e), roles: [...new Set(rolesOf(e).map((x) => x.replace(/\d+$/, '')))], states: [...new Set((listed(e) ? [...e.regs, ...e.credits] : e.past).map((r) => STATE_FIX[r.state] || r.state).filter(Boolean))] }))
      .sort((x, y) => /^\d/.test(x.e.key) - /^\d/.test(y.e.key) || x.e.key.localeCompare(y.e.key));
    const values = (k) => [...new Set(all.flatMap((r) => r[k]))].sort();
    const opts = (first, list) => `<option value="">${first}</option>` + list.map((x) => { const [v, t] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}">${esc(t)}</option>`; }).join('');
    $('coprof').innerHTML = '<div id="colock"></div><div id="colist"></div>';
    const C = (r) => CTS?.[r.e.key];
    const contact = (r) => {
      const c = C(r);
      if (!CTS) return `<span class="muted">${ctsFile ? 'Locked' : '–'}</span>`;
      if (!c) return '<span class="muted">–</span>';
      return `<div class="${c.person ? 'cc-n' : 'muted'}">${c.person ? esc(c.person) : 'No person named'}</div>${c.title ? `<div class="muted">${esc(c.title)}</div>` : ''}${c.mobile ? `<div>Mobile: ${esc(c.mobile)}</div>` : ''}${c.phone ? `<div>Office: ${esc(c.phone)}</div>` : ''}${c.email ? `<div><a class="colink" href="mailto:${esc(c.email)}">${esc(c.email)}</a></div>` : ''}`;
    };
    const cols = [
      { h: 'Company', html: true, v: (r) => coLink(r.e.name), cls: 'co' },
      { h: 'Contact', html: true, v: contact, cls: 'cc' },
      { h: 'Portals', html: true, v: (r) => r.streams.map(streamTag).join(' ') },
      { h: 'Role', v: (r) => r.roles.join(', ') || '–' },
      { h: 'State', v: (r) => (r.states.length > 2 && !st.state ? `${r.states.length} states` : r.states.join(', ') || '–') },
    ];
    const byContact = { yes: (c) => !!c, named: (c) => !!c?.person, mobile: (c) => !!c?.mobile, no: (c) => !c };
    const draw = (reset) => {
      if (reset != null) pg = 1;
      const box = $('colist'); if (!box) return;
      const typed = nkey($('coq').value), words = typed.split(' ').filter(Boolean), nameW = nkey(st.name).split(' ').filter(Boolean);
      const hit = (r) => { const hay = C(r) ? `${r.e.key} ${nkey(C(r).person)}` : r.e.key; return words.every((w) => hay.includes(w)); };
      const named = all.filter((r) => nameW.every((w) => r.e.key.includes(w)) && hit(r));
      // skip: the filter left out, so each option can show how many companies choosing it would give
      const pass = (r, skip) => (skip === 'stream' || !st.stream || r.streams.includes(st.stream)) && (skip === 'role' || !st.role || r.roles.includes(st.role))
        && (skip === 'state' || !st.state || r.states.includes(st.state)) && (skip === 'contact' || !st.contact || !CTS || byContact[st.contact](C(r)));
      const list = named.filter((r) => pass(r));
      // best name match first, then companies with a contact, then A to Z
      list.sort((x, y) => (typed ? y.e.key.startsWith(typed) - x.e.key.startsWith(typed) : 0) || !!C(y) - !!C(x));
      const pages = Math.max(1, Math.ceil(list.length / PER)), from = ((pg = Math.min(Math.max(1, pg), pages)) - 1) * PER;
      const t = document.createElement('template');
      t.innerHTML = table(cols, list.slice(from, from + PER), { empty: 'No company matches these filters' });
      if (!box.querySelector('table')) {
        // the headings and filters are built once, so typing in a filter keeps its place
        box.append(t.content);
        box.querySelector('thead').insertAdjacentHTML('beforeend', `<tr class="co-filters">
          <th data-h="Company"><input type="search" data-f="name" placeholder="Filter…" aria-label="Filter by company"></th>
          <th data-h="Contact"><select data-f="contact" aria-label="Filter by contact">${opts('All', [['yes', 'With a contact'], ['named', 'With a named person'], ['mobile', 'With a mobile'], ['no', 'No contact']])}</select></th>
          <th data-h="Portal"><select data-f="stream" aria-label="Filter by portal">${opts('All', Object.keys(STREAM_DOT))}</select></th>
          <th data-h="Role"><select data-f="role" aria-label="Filter by role">${opts('All', values('roles'))}</select></th>
          <th data-h="State"><select data-f="state" aria-label="Filter by state">${opts('All', values('states'))}</select></th></tr>`);
        box.insertAdjacentHTML('beforeend', '<div class="co-foot"></div>');
        let tq;
        box.querySelectorAll('[data-f]').forEach((i) => { i.oninput = () => { st[i.dataset.f] = i.value; clearTimeout(tq); tq = setTimeout(() => draw(''), i.tagName === 'INPUT' ? 150 : 0); }; });
        box.addEventListener('change', (ev) => {
          if (!ev.target.matches('.co-rows select')) return;
          const first = (pg - 1) * PER;                 // stay at the same companies
          PER = +ev.target.value; pg = Math.floor(first / PER) + 1;
          try { localStorage.setItem('mewepr-rows', PER); } catch { /* not remembered */ }
          draw(); box.querySelector('.co-rows select').focus({ preventScroll: true });
        });
        box.addEventListener('click', (ev) => {
          const go = ev.target.closest('[data-pg]');
          if (go) { pg = +go.dataset.pg; draw(); $('coq').scrollIntoView({ block: 'center' }); (box.querySelector('.pager [aria-current]') || box).focus?.({ preventScroll: true }); return; }
          if (ev.target.closest('.co-clear')) { st = { ...none }; $('coq').value = ''; box.querySelectorAll('[data-f]').forEach((i) => { i.value = ''; }); draw(''); }
        });
      } else box.querySelector('tbody').replaceWith(t.content.querySelector('tbody'));
      box.querySelector('[data-f="contact"]').disabled = !CTS;
      const has = { contact: (r, v) => byContact[v](C(r)), stream: (r, v) => r.streams.includes(v), role: (r, v) => r.roles.includes(v), state: (r, v) => r.states.includes(v) };
      box.querySelectorAll('select[data-f]').forEach((el) => {
        const k = el.dataset.f, rows = named.filter((r) => pass(r, k));
        [...el.options].forEach((o) => {
          o.dataset.t ??= o.textContent;
          o.textContent = k === 'contact' && !CTS ? o.dataset.t : `${o.dataset.t} (${num(o.value ? rows.filter((r) => has[k](r, o.value)).length : rows.length, 0)})`;
        });
      });
      const on = typed || Object.values(st).some(Boolean);
      // first, last and the pages around the current one
      const near = [...new Set([1, pg - 1, pg, pg + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((x, y) => x - y);
      const btn = (p, label, aria) => `<button type="button" data-pg="${p}" aria-label="${aria}"${p < 1 || p > pages ? ' disabled' : ''}>${label}</button>`;
      const nums = near.map((p, k) => (k && p - near[k - 1] > 1 ? '<span class="gap">…</span>' : '') + (p === pg ? `<button type="button" data-pg="${p}" aria-current="page" aria-label="Page ${p}">${num(p, 0)}</button>` : btn(p, num(p, 0), `Page ${p}`))).join('');
      box.querySelector('.co-foot').innerHTML = `<div class="dir-foot"><span class="muted">${list.length ? `${num(from + 1, 0)}–${num(Math.min(from + PER, list.length), 0)} of ${num(list.length, 0)} companies` : '0 companies'}</span><span class="co-tools">${on ? '<button type="button" class="co-clear">Clear filters</button>' : ''}<label class="co-rows">Show rows <select>${SIZES.map((n) => `<option${n === PER ? ' selected' : ''}>${n}</option>`).join('')}</select></label></span></div>`
        + (pages > 1 ? `<nav class="pager" aria-label="Pages">${btn(pg - 1, '‹', 'Previous page')}${nums}${btn(pg + 1, '›', 'Next page')}</nav>` : '');
    };
    coListDraw = draw;
    const lockBar = () => {
      const box = $('colock'); if (!box) return;
      if (ctsOpen || !ctsFile) box.innerHTML = '';
      else if (!CTS) { box.innerHTML = LOCK_FORM; wireLock(box, () => { lockBar(); draw(''); }); }
      else { box.innerHTML = '<p class="co-back"><button type="button" class="co-relock">Lock contacts</button></p>'; box.querySelector('button').onclick = () => { lockContacts(); lockBar(); draw(''); }; }
    };
    await loadContacts();
    if (coKey || !$('colist')) return;
    lockBar(); draw();
  }

  function coSuggest(q) {
    const k = nkey(q);
    if (k.length < 2) { $('cores').innerHTML = ''; return; }
    const words = k.split(' ');
    const hits = COIDX.filter((e) => words.every((w) => e.key.includes(w)))
      .sort((a, b) => (b.key.startsWith(k) - a.key.startsWith(k)) || (b.regs.length + b.credits.length) - (a.regs.length + a.credits.length) || a.key.localeCompare(b.key))
      .slice(0, 12);
    $('cores').innerHTML = hits.length
      ? hits.map((e) => {
          const streams = streamsOf(e);
          const st = e.regs[0]?.state || e.credits[0]?.state || e.past?.[0]?.state || '';
          return `<a href="/company?c=${encodeURIComponent(e.key)}" data-nav role="option"><span class="co-n">${esc(e.name)}</span><span class="co-m">${streams.map(streamTag).join('')}${st ? `<span class="muted">${esc(st)}</span>` : ''}</span></a>`;
        }).join('')
      : '<div class="na">No company matches</div>';
  }

  // ---- contacts: encrypted file, opened in the browser with the owner's password (see scripts/lock-contacts.mjs) ----
  let CTS = null, ctsFile = null, ctsOpen = false;                    // CTS: opened contacts, only in this tab's memory
  const b64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const CK = 'mewepr-contacts-key';
  async function openContacts(raw) {
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(ctsFile.iv) }, key, b64(ctsFile.ct));
    CTS = JSON.parse(new TextDecoder().decode(out)).companies;
  }
  async function contactKey(password) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(ctsFile.salt), iterations: ctsFile.iter }, base, 256));
  }
  // reads the encrypted file and, if this tab was unlocked before, opens it
  async function loadContacts() {
    if (ctsOpen) return;
    if (!CTS && !ctsFile) {
      try { const r = await fetch('/contacts.json', { cache: 'no-cache' }); if (r.ok) { CTS = (await r.json()).companies; ctsOpen = true; return; } } catch { /* not published openly */ }
    }
    if (!ctsFile) { try { const r = await fetch('/contacts.enc.json', { cache: 'no-cache' }); if (r.ok) ctsFile = await r.json(); } catch { /* no contacts file */ } }
    if (ctsFile && !CTS) {
      let k = ''; try { k = sessionStorage.getItem(CK) || ''; } catch { /* storage blocked */ }
      if (k) try { await openContacts(b64(k)); } catch { try { sessionStorage.removeItem(CK); } catch { /* */ } }
    }
  }
  const LOCK_FORM = `<form class="co-lock"><label for="copw">Contacts are locked</label><input id="copw" type="password" autocomplete="current-password" placeholder="Password" required><button type="submit">Unlock</button><span class="co-lock-msg" role="status"></span></form>`;
  function wireLock(box, done) {
    box.querySelector('form').onsubmit = async (ev) => {
      ev.preventDefault();
      const msg = box.querySelector('.co-lock-msg'), btn = box.querySelector('button'), pw = box.querySelector('input');
      btn.disabled = true; msg.textContent = 'Checking…';
      try {
        const raw = await contactKey(pw.value);
        await openContacts(raw);
        try { sessionStorage.setItem(CK, btoa(String.fromCharCode(...raw))); } catch { /* asks again next time */ }
      } catch { msg.textContent = 'Wrong password'; btn.disabled = false; pw.select(); return; }
      done();
    };
  }
  const lockContacts = () => { CTS = null; try { sessionStorage.removeItem(CK); } catch { /* */ } };
  async function coContact(key) {
    await loadContacts();
    const box = $('cocontact');
    if (!box || coKey !== key || !(ctsFile || CTS)) return;
    if (!CTS) { box.innerHTML = G('Contact') + LOCK_FORM; wireLock(box, () => coContact(coKey)); return; }
    const c = CTS[key];
    const link = (u) => (/^https:\/\//.test(u || '') ? `<a class="colink" href="${esc(u)}" target="_blank" rel="noopener noreferrer">Open</a>` : '–');
    box.innerHTML = G('Contact') + (c ? table([
      { h: 'Person', v: (r) => r.person || 'Not named', cls: 'co' },
      { h: 'Designation', v: (r) => r.title || '–' },
      { h: 'Mobile', v: (r) => r.mobile || '–' },
      { h: 'Office phone', v: (r) => r.phone || '–' },
      { h: 'Email', html: true, v: (r) => (r.email ? `<a class="colink" href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : '–') },
      { h: 'Source', html: true, v: (r) => link(r.source) },
    ], [c]) + hint(`${/^BRSR|annual report/i.test(c.asof || '') ? 'The person the company names for questions on its sustainability report. Ask them who handles EPR.' : c.person ? 'The contact person given in a pollution control board list.' : 'The number and email given for the company in a pollution control board list. The list does not name a person.'}${c.asof ? ` Source: ${esc(c.asof)}.` : ''}`) : '<div class="na">No named contact found for this company</div>')
      + (ctsOpen ? '' : '<p class="co-back"><button type="button" class="co-relock">Lock contacts</button></p>');
    if (!ctsOpen) box.querySelector('.co-relock').onclick = () => { lockContacts(); coContact(coKey); };
  }

  async function coProfile(key) {
    const e = COIDX.find((x) => x.key === key);
    $('cores').innerHTML = '';
    if (!e) { $('coprof').innerHTML = '<div class="na">This company is not in our record.</div>'; return; }
    $('coq').value = '';
    document.title = `${e.name} · MEW EPR`;
    $('title').textContent = e.name;
    const streams = streamsOf(e), off = !listed(e);
    $('sub').innerHTML = streams.map(streamTag).join('') + `<span class="muted"> · current figures from the latest portal check</span>`;
    let h = '', n = 1;
    // registrations
    h += G('Registrations') + h3(n++, 'Where it is registered') + table([
      { h: 'Portal', html: true, v: (r) => streamTag(r.stream) },
      { h: 'Role', v: (r) => r.role },
      { h: 'State', v: (r) => r.state || '–' },
      { h: 'District', v: (r) => place(r.place) },
      { h: 'Capacity (MTA)', num: true, v: (r) => (r.cap == null ? '–' : num(r.cap, 0)) },
      { h: 'Since', v: (r) => r.since || '–', cls: 'sm' },
      { h: 'Status', html: true, v: (r) => stagePill(r.status) },
    ], e.regs, { empty: off ? 'Not on the portal lists now' : 'Not on the registration lists (credits only)' });
    if (off) h += hint('The portal does not list this company under this name now. Everything recorded for it is below.');
    // battery credits
    const B = (s) => {
      const list = e.credits.filter((c) => c.section === s);
      if (!s.startsWith('battery')) return list;
      const by = new Map();                           // one company can hold several registrations: add them up per metal
      for (const c of list) {
        const m = by.get(c.item);
        if (!m) by.set(c.item, { ...c });
        else for (const f of ['value', 'target', 'credits', 'avail']) if (c[f] != null) m[f] = Math.round(((m[f] || 0) + c[f]) * 1e6) / 1e6;
      }
      return [...by.values()];
    };
    const metalsOf = (...lists) => [...new Set(lists.flat().map((c) => c.item))];
    const bt = B('batteryTarget'), bb = B('battery'), bg = B('batteryGenerated'), br = B('batteryRecycler');
    DP = [6, 6];
    if (bt.length || bb.length) {
      const rows = metalsOf(bt, bb).map((m) => ({ m, target: (bt.find((c) => c.item === m) || bb.find((c) => c.item === m))?.[bt.find((c) => c.item === m) ? 'value' : 'target'], got: (bb.find((c) => c.item === m) || {}).value ?? (bt.find((c) => c.item === m) || {}).credits }));
      h += G('Battery credits') + h3(n++, 'As a producer', 'EPR target and credits received, current year') + table([
        { h: 'Metal', v: (r) => r.m }, { h: 'EPR target', num: true, v: (r) => t3(r.target) }, { h: 'Credits received', num: true, v: (r) => t3(r.got) },
        { h: 'Covered', num: true, v: (r) => (r.target ? `${num(Math.min(999, (100 * (r.got || 0)) / r.target), 1)}%` : '–') },
      ], rows);
    }
    if (bg.length || br.length) {
      const rows = metalsOf(bg, br).map((m) => { const g = bg.find((c) => c.item === m), t = br.find((c) => c.item === m); return { m, gen: g?.value, used: t?.value, avail: (g || t)?.avail }; });
      h += (bt.length || bb.length ? '' : G('Battery credits')) + h3(n++, 'As a recycler', 'credits generated, transferred and available') + table([
        { h: 'Metal', v: (r) => r.m }, { h: 'Generated', num: true, v: (r) => t3(r.gen) }, { h: 'Transferred', num: true, v: (r) => t3(r.used) }, { h: 'Available', num: true, v: (r) => t3(r.avail) },
      ], rows);
    }
    // used oil
    const ut = B('usedOilTarget'), ub = B('usedOilBought');
    DP = [0, 6];
    if (e.certs || ut.length || ub.length) {
      h += G('Used Oil certificates');
      if (e.certs) h += h3(n++, 'As a recycler', 'certificates generated, transferred and available') + table([
        { h: 'Generated', num: true, v: (r) => t3(r.generated) }, { h: 'Transferred', num: true, v: (r) => t3(r.transferred) }, { h: 'Available', num: true, v: (r) => t3(r.available) },
      ], [e.certs]);
      if (ut.length || ub.length) h += h3(n++, 'As a producer', 'EPR targets by year and certificates received') + table([
        { h: 'Item', v: (r) => r.item }, { h: 'Target', num: true, v: (r) => t3(r.section === 'usedOilTarget' ? r.value : r.target) }, { h: 'Certificates received', num: true, v: (r) => (r.section === 'usedOilBought' ? t3(r.value) : '–') },
      ], [...ut, ...ub]);
    }
    const can = (await cancelledOf()).filter((c) => nkey(c.name) === key || (c.to && nkey(c.to.name) === key));
    if (COIDX.find((x) => x.key === coKey) !== e) return;   // another company was opened meanwhile
    if (can.length) h += G('Cancelled transfers') + h3(n++, 'Cancelled transfers', 'as seller or buyer') + cancelTable(can, { metal: can.some((c) => c.stream === 'Battery'), portal: true });
    h += G('History') + `<div id="cohist"><div class="na ld">Loading the full record…</div></div>`;
    $('coprof').innerHTML = `<p class="co-back"><a href="/company" data-nav>← Search another company</a></p><div id="cocontact"></div>` + h;
    coContact(key);
    await drawRecord($('cohist'), key, n);
  }

  // ---- the three tabs of every page ----
  const TABS = [['recycler', 'Recycler'], ['producer', 'Producer'], ['transfer', 'Transfer']];
  let tab = 'recycler';
  const panes = (P) => TABS.map(([k]) => `<div class="pane" data-tab="${k}"${k === tab ? '' : ' hidden'}>${P[k] || '<div class="na">Nothing here.</div>'}</div>`).join('');
  const G = (t) => `<div class="group">${esc(t)}</div>`;

  // ---- Battery ----
  const REC_FROM = '2026-12-08T06:16:00Z'; // recycler figures are saved from this check on: earlier purchases cannot be matched to a seller
  const BAT_SEC = { bought: 'Battery – credits bought (producers)', used: 'Battery – credits transferred (recyclers)', target: 'Battery – EPR targets generated (producers)', gen: 'Battery – credits generated (recyclers)' };
  async function battery(d) {
    const [data, regs, hist] = await Promise.all([get(`/data/credits/changes/${d}.json`), get(`/data/battery/changes/${d}.json`), get('/data/battery/cards-history.json')]);
    const all = (data?.changes || []).filter((c) => c.section.startsWith('Battery'));
    const metals = [...new Set(all.map((c) => c.item))];
    const order = ['Lead', 'Lithium', 'Nickel', 'Cobalt', 'Manganese', 'Cadmium', 'Iron', 'Aluminium', 'Copper', 'Zinc'];
    metals.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    if (metal !== 'All' && !metals.includes(metal)) metal = 'All';
    $('metals').innerHTML = ['All', ...metals].map((m) => `<button type="button" data-m="${esc(m)}" aria-pressed="${m === metal}">${m === 'All' ? 'All metals' : esc(m)}</button>`).join('');
    const rows = all.filter((c) => metal === 'All' || c.item === metal);

    const C = creditReport(rows, data?.runs || [], {
      sec: BAT_SEC, from: REC_FROM, word: 'Credit', unit: 'credits', dp: batDp(d),
      combine: true, day: d, cancelled: (await cancelledOf('Battery')).filter((c) => metal === 'All' || c.item === metal),
      transferCol: { h: 'Metal', v: (r) => r.item, cls: 'sm' },
      fromNote: 'Recycler figures are saved from 8 Dec 2026 (after 11:45 am IST) onwards, so recycler-side rows start from then.',
      pairNote: 'CPCB does not publish who sold to whom: a pair is shown when a recycler’s credits used and a producer’s credits received rose by exactly the same amount of the same metal on the same day.',
      upNote: 'Bought before recycler figures were saved (up to 11:45 am IST on 8 Dec 2026), so the seller cannot be identified.',
    });
    const rc = (regs?.changes || []).filter((c) => c.section && !['Dashboard', 'Summary'].includes(c.section));
    const dm = metal === 'All' ? 'Lead' : metal;                                  // tonnes of different metals are never added up
    $('battery-body').innerHTML = panes({
      recycler: G('Credits') + C.recycler + G('Balances') + listBlock('batAvail', 'Net available credits with recyclers', metal === 'All' ? 'all metals' : metal, `${metal}|${d}`) + G('Registrations') + regReport(rc, [['Recycler', 'Recyclers'], ['Refurbisher', 'Refurbishers']])
        + G('Dashboard figures') + dashTables(hist, d, (g, r) => g === 'Recycler Credits' || (g === 'Application Status' && r !== 'Producer'))
        + G('Day by day') + listBlock('batDays', `${dm} credits, day by day`, 'all recyclers together', `recycler|${dm}`),
      producer: G('Targets') + C.producer + topBlock() + G('Registrations') + regReport(rc, [['Producer', 'Producers']])
        + G('Dashboard figures') + dashTables(hist, d, (g, r) => g === 'EPR Targets' || (g === 'Application Status' && r === 'Producer'))
        + G('Day by day') + listBlock('batDays', `${dm} target and credits received, day by day`, 'all producers together', `producer|${dm}`),
      transfer: G('Credit transfers') + C.transfer + G('All movements') + listBlock('batMoves', 'Every movement on record', metal === 'All' ? 'all companies and metals' : `all companies, ${metal}`, metal),
    });
    initDirs();
  }

  // Battery annual-return (AR) notices: the portal does not publish who has filed, only deadlines and extensions
  async function returnNotices(d) {
    const news = await get('/data/news/posts.json');
    const fy = (t) => +((String(t).match(/FY\s*(\d{4})/i) || [])[1] || 0);
    const list = (news?.posts || [])
      .filter((p) => p.type === 'official' && (p.streams || []).includes('battery') && /annual return|return filing|filing AR\b|\bAR\b.*FY/i.test(p.title))
      .sort((a, b) => fy(b.title) - fy(a.title) || String(b.date).localeCompare(String(a.date)));
    if (!list.length) return '<div class="na">No return-filing notices on the Battery portal.</div>';
    const dayOf = (iso) => atDate(iso).split('-').reverse().join('-');
    const items = list.map((p, i) => {
      const isNew = !p.baseline && dayOf(p.date) === d;
      const badges = (i === 0 ? '<span class="pill g">Latest</span>' : '') + (isNew ? '<span class="pill y">New today</span>' : '');
      const when = p.baseline ? 'on the portal when tracking began' : `first seen ${atDate(p.date)} ${atTime(p.date)} IST`;
      return `<li><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title.replace(/\s+\.$/, ''))}</a> ${badges}<div class="muted sm-t">PDF · ${when}</div></li>`;
    }).join('');
    return `<ul class="notices">${items}</ul><p class="muted sm-t" style="margin:.5rem 0 0">The portal does not show which companies have filed; that is only visible in each company's own login.</p>`;
  }

  // ---- Used Oil ----
  const UO_SEC = { bought: 'Used Oil – certificates bought (producers)', used: 'Used Oil – certificates transferred (recyclers)', target: 'Used Oil – EPR targets generated (producers)', gen: 'Used Oil – certificates generated (recyclers)' };
  const UO_FROM = '2026-12-08T10:30:00Z';
  async function oil(d) {
    const [data, hist, cr] = await Promise.all([get(`/data/changes/${d}.json`), get('/data/cards-history.json'), get(`/data/credits/changes/${d}.json`)]);
    const ch = data?.changes || [];

    const C = creditReport((cr?.changes || []).filter((c) => c.section.startsWith('Used Oil')), cr?.runs || [], {
      sec: UO_SEC, from: UO_FROM, word: 'Certificate', unit: 'certificates', dp: [0, 6],
      day: d, cancelled: await cancelledOf('Used Oil'), noTarget: 'Not set', relisted: (cr?.relisted || []).filter((c) => c.section === UO_SEC.bought && c.value && (c.last == null || c.last === c.value)),
      yearCol: { h: 'Year', v: (r) => String(r.item).replace(/^Used oil /, ''), cls: 'sm' },
      fromNote: 'Producers’ certificates received are read from 8 Dec 2026 (about 4 pm IST) onwards; recycler sales before that cannot be matched to a buyer.',
      pairNote: 'CPCB does not publish who sold to whom: a pair is shown when a recycler’s certificates transferred and a producer’s certificates received rose by exactly the same amount on the same day.',
      upNote: '',
    });
    // the producer(s) on the other side of one recycler row: same recycler, same check; else any of its pairs that day
    const buyers = (r, n) => {
      if (!n) return '<span class="muted">–</span>';
      const own = (n < 0 ? C.undone : C.pairs).filter((p) => p.key === String(r.key).replace(/^CERT[|]/, 'UO|'));
      const same = own.filter((p) => Math.abs(Date.parse(p.at) - Date.parse(r.at)) < 120000);
      const list = same.length ? same : own;
      if (!list.length) return '<span class="muted">not matched</span>';
      const by = new Map();
      for (const p of list) by.set(p.to.name, (by.get(p.to.name) || 0) + (+p.delta || 0));
      return [...by].map(([name, q]) => `<div>${coLink(name)}${by.size > 1 ? ` <span class="muted">${num(q, 2)}</span>` : ''}</div>`).join('');
    };

    let h = '';
    // 1. change in certificate: end of previous tracked day vs end of this day
    const pd = prevDay(hist, d);
    const cur = hist?.[d];
    const old = pd ? hist[pd] : null;
    const certRows = ['Certificate Generated', 'Certificate Transferred', 'Certificate Available'].map((m) => {
      const a = toNum(old?.[`Recyclers|${m}`]);
      const b = toNum(cur?.[`Recyclers|${m}`]);
      return { m, a, b, diff: a != null && b != null ? +(b - a).toFixed(3) : null };
    });
    h += h3(1, 'Change in certificate', pd ? `${dmy(pd)} → ${dmy(d)}` : '');
    h += table([
      { h: 'Credit details', v: (r) => r.m, cls: 'co' },
      { h: pd ? dmy(pd) : 'Previous', num: true, v: (r) => num(r.a, 2) },
      { h: dmy(d), num: true, v: (r) => num(r.b, 2) },
      { h: 'Difference', num: true, html: true, v: (r) => signed(r.diff, 2) },
    ], cur ? certRows : [], { empty: 'No figures for this day' });
    const certs = ch.filter((x) => x.section === 'Recycler Certificates');
    if (certs.length) {
      const pick = (s, k) => toNum((String(s || '').match(new RegExp(`${k}:\\s*([0-9.,\\-]+)`)) || [])[1]);
      h += '<div style="height:.75rem"></div>';
      h += table([
        dateCol, ...co('Recycler behind the change'),
        { h: 'Generated', num: true, html: true, v: (r) => signed(+(pick(r.new, 'Generated') - (pick(r.old, 'Generated') || 0)).toFixed(3), 2) },
        { h: 'Available before transfer', num: true, v: (r) => num(pick(r.old, 'Available'), 2) },
        { h: 'Transferred', num: true, html: true, v: (r) => { const n = +(pick(r.new, 'Transferred') - (pick(r.old, 'Transferred') || 0)).toFixed(3); return n < 0 ? `<span class="down" style="white-space:nowrap">${num(-n, 2)} cancelled</span>` : signed(n, 2); } },
        { h: 'Available now', num: true, v: (r) => num(pick(r.new, 'Available'), 2) },
        { h: 'Transferred to', html: true, v: (r) => buyers(r, +(pick(r.new, 'Transferred') - (pick(r.old, 'Transferred') || 0)).toFixed(3)), cls: 'co' },
      ], certs);
      h += hint('“Transferred to” is matched by equal amounts: CPCB does not publish who sold to whom.');
      if (certs.some((r) => pick(r.new, 'Transferred') < pick(r.old, 'Transferred'))) h += hint('“Cancelled”: an earlier transfer was taken back on the portal, so the amount returns to the recycler’s available balance.');
    }
    const recHead = h;


    $('oil-body').innerHTML = panes({
      recycler: G('Certificates') + recHead + C.recycler.replace('<span class="n">1</span>', '<span class="n">2</span>')
        + G('Balances') + listBlock('oilCerts', 'Certificates with recyclers', 'every recycler', d)
        + G('Registrations') + regTables(regParts(ch, 'Recycler'), 'Recycler', 1)
        + G('Collection agents') + regReport(ch, [['Collection Agent', 'Collection Agents'], ['Collection Agent1', 'Collection Agent1']])
        + G('Day by day') + listBlock('oilDays', 'Certificates, day by day', 'all recyclers together'),
      producer: G('Targets') + C.producer + listBlock('oilTargets', 'Producers’ EPR targets', 'the portal’s full list') + G('Registrations') + regTables(regParts(ch, 'Producer'), 'Producer', 1)
        + G('Importers') + regReport(ch, [['Used Oil Importer', 'Used Oil Importers']]),
      transfer: G('Certificate transfers') + C.transfer + G('All movements') + listBlock('oilMoves', 'Every movement on record', 'all companies'),
    });
    initDirs();
  }

  // ---- E-Waste ----
  async function ewaste(d) {
    const [hist, regs] = await Promise.all([get('/data/ewaste/cards-history.json'), get(`/data/ewaste/changes/${d}.json`)]);
    const pd = prevDay(hist, d);
    const cur = hist?.[d];
    const old = pd ? hist[pd] : null;
    const tbl = Object.keys(cur || {}).map((k) => k.split('|')[0]).find((t) => /^EPR Targets & Credits FY/.test(t)) || '';
    const fy = (tbl.match(/FY (\d{4}-\d{4})/) || [])[1] || '';
    const v = (snap, k) => (snap && snap[k] != null ? +snap[k] : null);
    // figures saved before 8 Dec 2026 were rounded to 2 decimals (tonnes): shown that way, never padded with zeros
    const coarse = (snap) => !!snap && ['Iron', 'Copper', 'Aluminium'].every((m) => { const x = snap[`${tbl}|${m}|EPR Target`]; return x == null || Math.abs(x * 100 - Math.round(x * 100)) < 1e-7; });
    const cCur = coarse(cur), cOld = coarse(old);
    const span = pd ? `${dmy(pd)} → ${dmy(d)}` : '';
    const dayCols = (f) => [
      { h: pd ? dmy(pd) : 'Previous', num: true, html: true, v: (r) => f(r, 'a') },
      { h: dmy(d), num: true, html: true, v: (r) => f(r, 'b') },
    ];

    // registrations granted (dashboard), split by who it is about
    const regRows = (roles) => roles.map(([label, role]) => {
      const k = `Application Status|${role}|Registration Granted`, a = v(old, k), b = v(cur, k);
      return { label, a, b, d: a != null && b != null ? b - a : null };
    });
    const granted = (roles) => h3('#', 'Registrations granted', 'CPCB dashboard')
      + table([{ h: 'Registrations', v: (r) => r.label, cls: 'co' }, ...dayCols((r, k) => num(r[k], 0)), { h: 'Difference', num: true, html: true, v: (r) => (r.d == null ? '–' : r.d === 0 ? '0' : signed(r.d, 0)) }], cur ? regRows(roles) : [], { empty: 'No figures for this day' });
    const build = (col) => {
      let ta = 0, tb = 0, okA = !!old, okB = true;
      const rows = ['Iron', 'Gold', 'Copper', 'Aluminium'].map((m) => {
        const k = `${tbl}|${m}|${col}`, a = v(old, k), b = v(cur, k);
        if (a == null) okA = false; else ta += a;
        if (b == null) okB = false; else tb += b;
        const gold = m === 'Gold', mul = gold ? 1000 : 1;
        const dpA = cOld ? (gold ? 0 : 2) : 6, dpB = cCur ? (gold ? 0 : 2) : 6;
        const dd = a != null && b != null && !(gold && (cOld || cCur)) ? (b - a) * mul : null;   // Gold to 2 decimals of a tonne is only known to ±5 kg
        const show = (x, dp, c) => (x == null ? '–' : (c && gold ? '≈' : '') + num(x * mul, dp) + (c ? '*' : ''));
        return { label: `${m} (${gold ? 'Kg' : 'MT'})`, a: show(a, dpA, cOld), b: show(b, dpB, cCur), d: dd == null ? '–' : signed(+dd.toFixed(Math.min(dpA, dpB)), Math.min(dpA, dpB)) };
      });
      const dp = cOld || cCur ? 2 : 6;
      let t = table([{ h: 'End product', v: (r) => r.label, cls: 'co' }, ...dayCols((r, k) => r[k]), { h: 'Difference', num: true, html: true, v: (r) => r.d }], cur ? rows : [], { empty: 'No figures for this day' });
      if (cur) t = t.replace('</tbody>', `<tr class="total tm"><td data-h="" colspan="2">Total (MT)</td><td class="num" data-h="${pd ? dmy(pd) : 'Previous'}">${okA ? num(ta, cOld ? 2 : 6) : '–'}</td><td class="num" data-h="${dmy(d)}">${okB ? num(tb, cCur ? 2 : 6) : '–'}</td><td class="num" data-h="Difference">${okA && okB ? signed(+(tb - ta).toFixed(dp), dp) : '–'}</td></tr></tbody>`);
      return t + hint(cOld || cCur ? '* Saved to 2 decimals (tonnes) before 8 Dec 2026; exact figures (to the gram) from then on.' : '');
    };
    const fyNote = [fy && `FY ${fy}`, span].filter(Boolean).join(' · ');
    const rc = (regs?.changes || []).filter((c) => c.section && !['Dashboard', 'Summary'].includes(c.section));
    // recycler capacity from the saved company list (loaded only when recyclers changed that day)
    const latest = rc.some((c) => c.section === 'Recycler') ? await get('/data/ewaste/latest.json') : null;
    const capByKey = new Map((latest?.regs || []).filter((r) => r.category === 'Recycler').map((r) => [r.key, capOf(r.info)]));
    const capCol = { h: 'Capacity (MTA)', num: true, v: (r) => { const c = capByKey.get(r.key) ?? capOf(r.new); return c == null ? '–' : num(c, 0); } };
    $('ewaste-body').innerHTML = panes({
      recycler: G('Targets') + h3(1, 'Target achieved', fyNote) + build('Target Achieved') + listBlock('ewDays', 'Target achieved, day by day', 'all producers together', 'recycler')
        + G('Registrations') + granted([['Recyclers', 'Recycler'], ['Refurbishers', 'Refurbisher']]) + regReport(rc, [['Recycler', 'Recyclers'], ['Refurbisher', 'Refurbishers']], { Recycler: [capCol] }),
      producer: G('Targets') + h3(1, 'Recycling targets', fyNote) + build('EPR Target') + listBlock('ewDays', 'Recycling target, day by day', 'all producers together', 'producer')
        + G('Registrations') + granted([['Producers', 'Producer'], ['Manufacturers', 'Manufacturer']]) + regReport(rc, [['Producer', 'Producers'], ['Manufacturer', 'Manufacturers']]),
      transfer: '<div class="na">The E-Waste portal does not publish credit transfers between companies, so there is nothing to show here.</div>',
    });
    initDirs();
  }

  // ---- guide: every label and rule explained (guide-content.html), with a search box; /guide#<section> opens at that section ----
  let gKey = '', gJump = false;
  async function guidePage() {
    const body = $('guide-body');
    if (!body.querySelector('.gg')) {
      const t = await fetch('/guide-content.html', { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
      if (!t) { body.innerHTML = '<div class="na">The guide could not be loaded. Please try again.</div>'; return; }
      body.innerHTML = `<div class="co-search"><input id="gq" type="search" autocomplete="off" placeholder="Search a word, e.g. untraceable, not listed, Adds up" aria-label="Search the guide"></div><p class="na" id="gnone" hidden>Nothing in the guide matches. Try a shorter word.</p>${t}`;
      const items = [...body.querySelectorAll('.ge')].map((e) => [e, e.textContent.toLowerCase()]);
      let tq;
      $('gq').oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => {
        const w = e.target.value.toLowerCase().split(/\s+/).filter(Boolean);
        let n = 0;
        for (const [el, text] of items) { el.hidden = !w.every((x) => text.includes(x)); if (!el.hidden) n++; }
        for (const b of body.querySelectorAll('section, .gg')) b.hidden = !b.querySelector('.ge:not([hidden])');
        $('gnone').hidden = n > 0;
      }, 120); };
    }
    if (!gJump) return;
    gJump = false;
    const to = gKey ? document.getElementById(`g-${gKey}`) : null;
    if (to?.closest('[hidden]') || (to && $('gq').value)) { $('gq').value = ''; body.querySelectorAll('.gg, section, .ge').forEach((x) => { x.hidden = false; }); $('gnone').hidden = true; }
    if (to) scrollTo({ top: to.getBoundingClientRect().top + scrollY - document.querySelector('.top').offsetHeight - 16, behavior: 'instant' });
  }

  // ---- pages: one per portal, switched in place (no reload); the day is kept in the address after # ----
  const PAGES = {
    battery: { path: '/battery', label: 'Battery', render: (d) => battery(d) },
    oil: { path: '/used-oil', label: 'Used Oil', render: (d) => oil(d) },
    ewaste: { path: '/e-waste', label: 'E-Waste', render: (d) => ewaste(d) },
    company: { path: '/company', label: 'Company search', render: () => companyPage(), solo: true, sub: 'One company across the E-Waste, Battery and Used Oil portals' },
    guide: { path: '/guide', label: 'Guide', render: () => guidePage(), solo: true, sub: 'Every page, table, label and note on this site, explained' },
  };
  const seg = (path) => path.replace(/[/]+$/, '').split('/').filter(Boolean);
  const pageOf = (path) => Object.keys(PAGES).find((k) => PAGES[k].path === '/' + (seg(path)[0] || '')) || 'battery';
  const tabOf = (path) => (TABS.some(([k]) => k === seg(path)[1]) ? seg(path)[1] : 'recycler');
  const addr = () => (page === 'guide' ? `/guide${gKey ? `#${gKey}` : ''}` : PAGES[page].solo ? `/company${coKey ? `?c=${encodeURIComponent(coKey)}` : ''}` : `${PAGES[page].path}/${tab}#${day}`);
  tab = tabOf(location.pathname);
  let page = pageOf(location.pathname);
  document.documentElement.dataset.stream = page;
  let last = null;
  let ticket = 0;

  const sub = () => longDay(day);
  // the portals are read every 30 minutes from 10:00 to 19:00 IST and once at 23:30; same rules as scripts/schedule.mjs on the server
  const SLOT = (() => {
    const MIN = 60_000, DAY = 86_400_000, IST = 330 * MIN;
    const at = (now) => { const d = Math.floor((now + IST) / DAY) * DAY - IST; return [d, (now - d) / MIN]; };
    return {
      now(t) { const [d, m] = at(t); if (m >= 1410 && m < 1436) return d + 1410 * MIN; return m < 600 || m >= 1170 ? null : d + Math.floor(m / 30) * 30 * MIN; },
      next(t) { const [d, m] = at(t); const n = m < 600 ? 600 : (Math.floor(m / 30) + 1) * 30; return n <= 1140 ? d + n * MIN : m < 1410 ? d + 1410 * MIN : d + DAY + 600 * MIN; },
    };
  })();
  // "Last updated": the last time this page's portals were read without a problem
  let clock = 0;                                      // how far this device's clock is from the server's (ms)
  function updatedLine() {
    const g = lastGood(), now = Date.now() + clock, next = new Date(SLOT.next(now)).toISOString();
    const html = g ? `Last updated <b>${atDate(g) === atDate(new Date(now).toISOString()) ? 'today' : atDate(g)}, ${atTime(g)} IST</b> <span class="nw">· next ${atDate(next) === atDate(new Date(now).toISOString()) ? '' : 'on ' + atDate(next) + ', '}${atTime(next)}</span>` : '';
    const el = $('updated'); el.hidden = !html;
    if (el.innerHTML !== html) el.innerHTML = html;
  }
  async function show() {
    const my = ++ticket;
    const i = days.indexOf(day);
    $('date').value = day;
    $('datelabel').textContent = shortDay(day);
    $('prev').disabled = i >= days.length - 1;
    $('next').disabled = i <= 0;
    updatedLine();
    const P = PAGES[page];
    const TL = TABS.find(([k]) => k === tab)[1];
    document.body.classList.toggle('solo', !!P.solo);
    document.documentElement.dataset.stream = page;                                     // each stream has its own colours (report.css)
    barColour();
    document.title = P.solo ? `${P.label} · MEW EPR` : `${P.label} · ${TL} · ${dmy(day)} · MEW EPR`;
    $('title').textContent = P.solo ? P.label : `${P.label} · ${dmy(day).replace(/-/g, '\u2011')}`;
    $('crumb').textContent = P.solo ? P.label : `${P.label} · ${TL}`;
    $('sub').textContent = P.solo ? P.sub : sub();
    checksLine();
    for (const k of Object.keys(PAGES)) $(k).hidden = k !== page;
    document.querySelectorAll('#tabs a').forEach((a) => { a.href = `${P.path}/${a.dataset.tab}#${day}`; a.setAttribute('aria-selected', String(a.dataset.tab === tab)); });
    document.querySelectorAll('.side-nav a, .bnav a').forEach((a) => a.setAttribute('aria-current', a.dataset.page === page ? 'page' : 'false'));
    $('ghelp').href = `/guide#${page}-${tab}`;
    const want = addr();
    if (location.pathname + location.search + location.hash !== want) history.replaceState(null, '', want);
    document.documentElement.classList.add('busy');
    try { await P.render(day); } finally { if (my === ticket) document.documentElement.classList.remove('busy'); }
  }
  function navigate(to, push = true) {
    const u = new URL(to, location.origin);
    to = u.pathname;
    const next = pageOf(to), nt = tabOf(to);
    setMenu(false);
    if (PAGES[next].solo) {
      coKey = u.searchParams.get('c') || '';
      if (next === 'guide') { gKey = u.hash.slice(1); gJump = true; }
      page = next;
      if (push) history.pushState(null, '', addr());
      scrollTo(0, 0);
      show();
      return;
    }
    if (next === page && nt === tab) return;
    const samePage = next === page;
    page = next; tab = nt;
    if (push) history.pushState(null, '', addr());
    if (samePage) { switchTab(); return; }
    scrollTo(0, 0);
    show();
  }
  // same page, other tab: the tables are already built, just show the other pane
  function switchTab() {
    const P = PAGES[page], TL = TABS.find(([k]) => k === tab)[1];
    document.title = `${P.label} · ${TL} · ${dmy(day)} · MEW EPR`;
    $('crumb').textContent = `${P.label} · ${TL}`;
    $('ghelp').href = `/guide#${page}-${tab}`;
    document.querySelectorAll('#tabs a').forEach((a) => a.setAttribute('aria-selected', String(a.dataset.tab === tab)));
    document.querySelectorAll(`#${page} .pane`).forEach((p) => { p.hidden = p.dataset.tab !== tab; });
  }
  // back-to-top button (phones and long pages); Esc closes the menu
  const upBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'to-top', innerHTML: '↑', title: 'Back to top' });
  upBtn.setAttribute('aria-label', 'Back to top');
  upBtn.onclick = () => scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  document.body.append(upBtn);
  let upT = 0;
  addEventListener('scroll', () => { if (upT) return; upT = requestAnimationFrame(() => { upT = 0; upBtn.classList.toggle('show', scrollY > innerHeight * 1.2); }); }, { passive: true });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { setMenu(false); $('menu').focus(); } });
  // ---- light / dark: the reader's choice is remembered on this device; until then it follows the device ----
  const dark = () => document.documentElement.dataset.theme === 'dark';
  function barColour() { document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue(dark() ? '--ground' : '--a').trim()); }
  function setTheme(t) {
    const root = document.documentElement;
    root.classList.add('theming');                                           // switch at once, not element by element
    root.dataset.theme = t === 'dark' ? 'dark' : 'light';
    const say = dark() ? 'Switch to light mode' : 'Switch to dark mode';
    $('mode').title = say; $('mode').setAttribute('aria-label', say);
    barColour();
    void root.offsetWidth; setTimeout(() => root.classList.remove('theming'), 60);
  }
  {
    const saved = () => { try { return localStorage.getItem('mewepr-theme'); } catch { return null; } };
    const os = matchMedia('(prefers-color-scheme: dark)');
    $('mode').onclick = () => { const t = dark() ? 'light' : 'dark'; try { localStorage.setItem('mewepr-theme', t); } catch { /* not remembered */ } setTheme(t); };
    os.addEventListener('change', () => { if (!saved()) setTheme(os.matches ? 'dark' : 'light'); });
    addEventListener('storage', (e) => { if (e.key === 'mewepr-theme' && e.newValue) setTheme(e.newValue); });   // other open tabs follow
    setTheme(document.documentElement.dataset.theme);
  }
  // ---- outline: the sections of the open page, the one being read is marked: lines at the right edge that open into names on hover; on phones behind a button ----
  const OUTLINE = (() => {
    const nav = Object.assign(document.createElement('nav'), { id: 'outline', className: 'outline', hidden: true });
    nav.setAttribute('aria-label', 'On this page');
    nav.innerHTML = '<div class="side-label">On this page</div><div class="ol-list"></div>';
    document.body.append(nav);
    const list = nav.querySelector('.ol-list');
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'ol-btn', hidden: true, title: 'Sections of this page', innerHTML: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M8 12h12M8 18h12"/></svg>' });
    btn.setAttribute('aria-label', 'Sections of this page'); btn.setAttribute('aria-controls', 'outline'); btn.setAttribute('aria-expanded', 'false');
    document.body.append(btn);
    const small = matchMedia('(max-width: 900px)');
    let rt = 0, shut = 0, items = [], sig = '', cur = -1, held = 0, raf = 0;
    const name = (h) => (h.matches('.group') ? h.textContent : [...h.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('')).trim();
    function open(on) { nav.classList.toggle('open', on); btn.setAttribute('aria-expanded', String(on)); clearTimeout(rt); if (on) { mark(); reveal(); rt = setTimeout(reveal, 240); } else if (!small.matches) list.scrollTop = 0; }
    function reveal() {
      const a = list.children[cur]; if (!a || !nav.classList.contains('open')) return;
      const t = a.offsetTop - list.offsetTop;
      if (t < list.scrollTop + 8 || t + a.offsetHeight > list.scrollTop + list.clientHeight - 8) list.scrollTo({ top: t - list.clientHeight / 2 });
    }
    const line = () => document.querySelector('.top').offsetHeight + 24;
    function set(i) {
      if (i === cur) return;
      list.children[cur]?.removeAttribute('aria-current'); cur = i;
      list.children[cur]?.setAttribute('aria-current', 'true'); reveal();
    }
    function mark() {
      raf = 0;
      if (!items.length || Date.now() < held) return;
      const y = line() + 8; let i = 0;
      items.forEach((h, k) => { if (h.getBoundingClientRect().top <= y) i = k; });
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2 && scrollY > 0) i = items.length - 1;
      set(i);
    }
    function build() {
      const root = document.querySelector('.stream:not([hidden])');
      items = root ? [...root.querySelectorAll('.group, h3')].filter((h) => h.getClientRects().length && name(h)) : [];
      const s = items.map((h) => h.tagName + name(h)).join('|');
      if (s !== sig) {
        sig = s; cur = -1;
        list.replaceChildren(...items.map((h, i) => {
          const b = Object.assign(document.createElement('button'), { type: 'button' });
          b.append(Object.assign(document.createElement('span'), { textContent: name(h) }));
          if (h.tagName === 'H3') b.className = 'sub';
          b.onclick = () => {
            const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (small.matches) open(false);
            set(i); held = Date.now() + (calm ? 100 : 900);
            scrollTo({ top: items[i].getBoundingClientRect().top + scrollY - line(), behavior: calm ? 'auto' : 'smooth' });
          };
          return b;
        }));
      }
      nav.style.setProperty('--n', items.length);
      nav.hidden = btn.hidden = items.length < 2;
      mark();
    }
    let bt = 0;
    new MutationObserver(() => { clearTimeout(bt); bt = setTimeout(build, 120); }).observe(document.querySelector('main'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    addEventListener('scroll', () => { raf ||= requestAnimationFrame(mark); }, { passive: true });
    addEventListener('resize', () => { raf ||= requestAnimationFrame(mark); });
    // computers: open under the mouse or keyboard focus; a first tap on a touch screen only opens it
    nav.addEventListener('pointerenter', (e) => { clearTimeout(shut); if (!small.matches && e.pointerType === 'mouse') open(true); });
    nav.addEventListener('pointerleave', (e) => { if (!small.matches && e.pointerType === 'mouse') shut = setTimeout(() => open(false), 160); });
    nav.addEventListener('click', (e) => { if (!small.matches && !nav.classList.contains('open')) { e.stopPropagation(); e.preventDefault(); open(true); } }, true);
    nav.addEventListener('focusin', (e) => { if (!small.matches && e.target.matches(':focus-visible')) open(true); });
    nav.addEventListener('focusout', (e) => { if (!small.matches && !nav.contains(e.relatedTarget) && !nav.matches(':hover')) open(false); });
    btn.onclick = () => open(!nav.classList.contains('open'));
    document.addEventListener('click', (e) => { if (!nav.contains(e.target) && !btn.contains(e.target)) open(false); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) { open(false); btn.focus(); } });
    for (const t of ['wheel', 'touchmove']) addEventListener(t, () => { held = 0; }, { passive: true });   // the reader scrolls on: follow at once
    small.addEventListener('change', () => open(false)); build();
  })();
  function setMenu(open) {
    document.body.classList.toggle('menu-open', open);
    $('menu').setAttribute('aria-expanded', String(open));
  }

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const shortDay = (d) => { const [y, m, dd] = d.split('-'); const wd = new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }); return `${wd}, ${+dd} ${MON[m - 1]} ${y}`; };

  // ---- calendar: a month grid where only days with data can be picked ----
  let calMonth = null;   // 'YYYY-MM' shown in the popup
  function calOpen(open) {
    const c = $('cal');
    c.hidden = !open;
    $('datebtn').setAttribute('aria-expanded', String(open));
    if (open) { calMonth = day.slice(0, 7); calDraw(); c.querySelector('[aria-selected="true"], button.d:not(:disabled)')?.focus(); }
  }
  function calDraw() {
    const [y, m] = calMonth.split('-').map(Number);
    const have = new Set(days);
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();          // 0 = Sunday
    const lead = (first + 6) % 7;                                         // weeks start on Monday
    const len = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const today = days[0];
    const months = [...new Set(days.map((d) => d.slice(0, 7)))].sort();
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span></span>';
    for (let n = 1; n <= len; n++) {
      const d = `${calMonth}-${String(n).padStart(2, '0')}`;
      const cls = ['d', d === day ? 'sel' : '', d === today ? 'today' : ''].filter(Boolean).join(' ');
      cells += `<button type="button" class="${cls}" data-d="${d}" ${have.has(d) ? '' : 'disabled'} aria-selected="${d === day}" aria-label="${shortDay(d)}${have.has(d) ? '' : ', no data'}">${n}</button>`;
    }
    $('cal').innerHTML = `
      <div class="cal-head">
        <button type="button" class="cal-nav" data-step="-1" aria-label="Previous month" ${calMonth <= months[0] ? 'disabled' : ''}>‹</button>
        <div class="cal-title">${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}</div>
        <button type="button" class="cal-nav" data-step="1" aria-label="Next month" ${calMonth >= months[months.length - 1] ? 'disabled' : ''}>›</button>
      </div>
      <div class="cal-week">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
      <div class="cal-foot"><span><i class="dotk"></i>Data saved</span><button type="button" class="cal-latest" data-d="${today}">Latest day</button></div>`;
  }

  function toast(msg) {
    let t = document.getElementById('toast');
    if (!t) { t = Object.assign(document.createElement('div'), { id: 'toast', className: 'toast' }); t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 6000);
  }
  async function start() {
    last = await loadDays();
    if (!days.length) { $('sub').textContent = 'Could not load the data. Please refresh.'; return; }
    $('date').innerHTML = days.map((d) => `<option value="${d}">${dmy(d)}</option>`).join('');
    const want = location.hash.slice(1);
    day = days.includes(want) ? want : days[0];
    if (page === 'guide') { gKey = want; gJump = true; }
    await show();
    const go = (d) => { if (days.includes(d) && d !== day) { day = d; if (!PAGES[page].solo) show(); } };
    $('date').onchange = (e) => go(e.target.value);
    $('datebtn').onclick = (e) => { e.stopPropagation(); calOpen($('cal').hidden); };
    $('cal').addEventListener('click', (e) => {
      e.stopPropagation();
      const nav = e.target.closest('.cal-nav');
      if (nav) { const [y, m] = calMonth.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + +nav.dataset.step, 1)); calMonth = t.toISOString().slice(0, 7); calDraw(); return; }
      const b = e.target.closest('button[data-d]');
      if (b && !b.disabled) { calOpen(false); go(b.dataset.d); $('datebtn').focus(); }
    });
    document.addEventListener('click', () => { if (!$('cal').hidden) calOpen(false); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('cal').hidden) { calOpen(false); $('datebtn').focus(); } });
    $('prev').onclick = () => go(days[days.indexOf(day) + 1]);
    $('next').onclick = () => go(days[days.indexOf(day) - 1]);
    $('metals').onclick = (e) => { const b = e.target.closest('button[data-m]'); if (b) { metal = b.dataset.m; battery(day); } };
    // sidebar links switch the page in place; ctrl/cmd-click still opens a new tab
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-nav]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      const u = new URL(a.href);
      navigate(a.dataset.page && !PAGES[a.dataset.page].solo && !a.closest('#tabs') ? `${u.pathname}/${tab}` : u.pathname + u.search + u.hash);
    });
    addEventListener('popstate', () => {
      const d = location.hash.slice(1);
      const p = pageOf(location.pathname);
      tab = tabOf(location.pathname);
      coKey = new URLSearchParams(location.search).get('c') || '';
      if (PAGES[p].solo) { page = p; if (p === 'guide') { gKey = d; gJump = true; } show(); return; }
      if (days.includes(d)) day = d;
      if (p !== page) { page = p; scrollTo(0, 0); }
      show();
    });
    addEventListener('hashchange', () => go(location.hash.slice(1)));
    // ---- auto-refresh: look for a newer portal check every 5 minutes (and when the tab comes back into view) ----
    let checking = false;
    const rowName = (tr) => (tr.querySelector('td.co') || tr.cells[0]).textContent;
    const checkNew = async (silent) => {
      if (checking || document.hidden) return;
      checking = true;
      try {
        const idx = await Promise.all(['/data/credits/index.json', '/data/index.json', '/data/ewaste/index.json', '/data/battery/index.json']
          .map((u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
        const latest = idx.reduce((m, i) => (i?.lastRun?.at && (!m || i.lastRun.at > m) ? i.lastRun.at : m), null);
        if (!latest || (last && latest <= last)) {
          // no new data: only the time of the last check moves
          const log = await fetch('/data/checks.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
          if (log?.checks) { CHECKS = log.checks; updatedLine(); if (!PAGES[page].solo) { $('sub').textContent = sub(); checksLine(); } }
          return;
        }
        // keep what the reader has open: scroll, metal-wise toggles, expanded companies
        const y = scrollY;
        const onNewest = day === days[0];
        const pane = () => document.querySelector(`#${page} .pane:not([hidden])`);
        const blocks = () => [...(pane()?.querySelectorAll('.blk') || [])];
        const pressed = blocks().map((b) => b.querySelector('button.mw')?.getAttribute('aria-pressed') === 'true');
        const opened = blocks().map((b) => [...b.querySelectorAll('tr.xrow.open')].map(rowName));
        const pagesOpen = [...(pane()?.querySelectorAll('.pgx') || [])].map((x) => [x.closest('.blk')?.querySelector('h3')?.textContent, +x.dataset.cur, +x.dataset.size]);
        cache.clear();
        last = await loadDays();
        $('date').innerHTML = days.map((d) => `<option value="${d}">${dmy(d)}</option>`).join('');
        if (onNewest || !days.includes(day)) day = days[0];
        await show();
        blocks().forEach((b, i) => {
          if (pressed[i]) b.querySelector('button.mw')?.click();
          else b.querySelectorAll('tr.xrow').forEach((tr) => { if (opened[i]?.includes(rowName(tr))) tr.querySelector('.xt')?.click(); });
        });
        [...(pane()?.querySelectorAll('.pgx') || [])].forEach((x, i) => { const o = pagesOpen[i]; if (o && o[0] === x.closest('.blk')?.querySelector('h3')?.textContent && (o[1] > 1 || o[2] !== 5)) setPage(x, o[1], o[2]); });
        scrollTo(0, y);
        if (!silent) toast(`Updated with the ${atTime(last)} IST portal check`);
      } finally { checking = false; }
    };
    setInterval(() => checkNew(), 5 * 60 * 1000);
    setInterval(updatedLine, 20_000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkNew(); });
    // ---- live portal check: an animation while it runs, then one ending for new data and another for none ----
    // /live says whether a check is running (written by api/run.mjs at its start and end)
    const LIVE = (() => {
      // ---- the screen while a portal check runs: a calm scanning light in the stream's own colours ----
      // No words and nothing to click; the page stays usable under it. Off when the device asks for reduced motion.
      const FX = (() => {
        const off = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden;
        const fx = Object.assign(document.createElement('div'), { className: 'fx', hidden: true });
        fx.setAttribute('aria-hidden', 'true');
        fx.innerHTML = '<div class="fx-frame"></div><div class="fx-glow"></div><i class="fx-l t"></i><i class="fx-l r"></i><i class="fx-l b"></i><i class="fx-l l"></i>';
        document.body.append(fx);
        let t = 0;
        const set = (cls, ms) => {
          clearTimeout(t); fx.hidden = false; fx.className = 'fx'; void fx.offsetWidth; fx.className = `fx ${cls}`;
          if (ms) t = setTimeout(() => { fx.className = 'fx'; fx.hidden = true; }, ms);
        };
        const stop = () => { clearTimeout(t); fx.className = 'fx'; fx.hidden = true; };
        return {
          run() { if (!off()) set('run'); },
          // new figures: the border lights up once and the updated page brightens softly
          fresh() {
            if (off()) return stop();
            const H = innerHeight;
            set('fresh', 1250);
            const seen = [...document.querySelectorAll('.hero, .tabbar, .stream:not([hidden]) .stream-head, .stream:not([hidden]) .pane:not([hidden]) > *')].filter((e) => { const q = e.getBoundingClientRect(); return q.height && q.bottom > 0 && q.top < H; });
            seen.forEach((e) => e.animate([{ opacity: .6 }, { opacity: 1 }], { duration: 450, easing: 'cubic-bezier(.2, .7, .2, 1)', fill: 'backwards' }));
          },
          // nothing new: the light comes to rest in the middle, closes to a point and is gone
          quiet() { if (off()) return stop(); set('quiet', 700); },
          fail() { if (off()) return stop(); set('fail', 1700); },
        };
      })();
      const NAMES = { battery: 'Battery', credits: 'Transfers', usedOil: 'Used Oil', ewaste: 'E-Waste' };   // what this site shows
      // the words are only for screen readers; on screen the button, the line in the header and FX show the state
      const el = Object.assign(document.createElement('div'), { id: 'live', className: 'live', hidden: true });
      el.innerHTML = '<b role="status"></b><small></small>';
      const bar = Object.assign(document.createElement('div'), { className: 'live-bar', hidden: true });
      bar.setAttribute('aria-hidden', 'true');
      document.querySelector('.top').append(bar); document.body.append(el);
      const head = el.querySelector('b'), note = el.querySelector('small');
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const btn = $('refresh'), btnT = btn.querySelector('span');
      const busy = (on) => { btn.disabled = on; btn.classList.toggle('on', on); btnT.textContent = on ? 'Refreshing…' : 'Refresh data'; };
      let asked = 0;                                  // when this page's button was pressed, until its own check shows up
      let running = '', ended = null, offset = 0, hideT = 0, polls = 0;
      const text = (h, n) => { if (head.textContent !== h) head.textContent = h; note.textContent = n; };
      function begin(at, loud = true) {
        if (loud && !running) FX.run();
        clearTimeout(hideT); running = at; busy(true);
        el.hidden = bar.hidden = false; el.dataset.s = bar.dataset.s = 'run';
        text('Checking the CPCB portals', '');
      }
      function finish(kind, h, n) {
        FX[kind]();
        clearTimeout(hideT); running = ''; asked = 0; busy(false);
        el.hidden = bar.hidden = false; el.dataset.s = bar.dataset.s = kind; text(h, n);
        hideT = setTimeout(() => { el.dataset.s += ' out'; hideT = setTimeout(() => { el.hidden = bar.hidden = true; }, 600); }, kind === 'fresh' ? 9000 : 5000);
      }
      async function end(s) {
        const found = Object.entries(NAMES).map(([k, t]) => [t, s.found?.[k] || 0]).filter(([, n]) => n);
        const total = found.reduce((a, [, n]) => a + n, 0);
        if (!s.ok) return finish('fail', 'This check did not finish', 'The next one runs by itself');
        if (!total) { caughtUp(s.startedAt); return finish('quiet', 'Nothing new', `Checked ${atTime(s.finishedAt)} IST · same as the last check`); }
        // the new files take some seconds to reach the site: keep moving until they are on the page
        if (!running) begin(s.startedAt, false);
        text('New data found', 'Adding it to this page');
        const until = Date.now() + 180_000;
        while (last < s.startedAt && Date.now() < until) { await checkNew(true); if (last < s.startedAt) await wait(6000); }
        for (let i = 0; i < 40 && [...document.querySelectorAll('.ld')].some((x) => { const q = x.getBoundingClientRect(); return q.height && q.top < innerHeight && q.bottom > 0; }); i++) await wait(100);
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60)));
        finish('fresh', `${total} new change${total > 1 ? 's' : ''}`, found.map(([t, n]) => `${t} ${n}`).join(' · '));
      }
      // nothing new: only the time in "Last updated" moves, once the record of this check has reached the site
      async function caughtUp(at) {
        for (let i = 0; i < 20 && !(CHECKS[0]?.at >= at); i++) { await wait(8000); await checkNew(true); }
      }
      // at every half hour of the working day an open page asks for the check; the server lets one through and skips the rest
      let tried = 0;
      const slotJitter = 2000 + Math.random() * 18_000;
      setInterval(async () => {
        const now = Date.now() + offset, slot = SLOT.now(now);
        if (slot == null || running || now < slot + slotJitter || now - tried < 120_000) return;
        tried = now;
        const s = await fetch('/live').then((r) => (r.ok ? r.json() : null)).catch(() => null);
        if (!s || s.state === 'running' || (Date.parse(s.startedAt) >= slot && s.ok !== false)) return;
        fetch('/refresh?auto=1', { method: 'POST' }).catch(() => null);
        if (!document.hidden) { clearTimeout(timer); timer = setTimeout(poll, 4000); }
      }, 5000);
      async function poll() {
        if (!document.hidden) {
          const s = await fetch('/live').then((r) => (r.ok ? r.json() : null)).catch(() => null);
          if (s?.now) { offset = clock = Date.parse(s.now) - Date.now(); updatedLine(); }
          if (asked && Date.now() - asked > 340_000) finish('fail', 'This check did not finish', 'Please try again');
          if (asked && s && !(Date.parse(s.startedAt) > asked + offset - 5000)) { /* still the previous check's answer */ }
          else if (s?.state === 'running') { asked = 0; if (running !== s.startedAt && s.startedAt !== ended) begin(s.startedAt); }
          else if (s?.state === 'done') {
            // an ending is shown only for a check this page saw running, or one that came and went between two looks
            if (ended !== s.startedAt && (running || polls)) { ended = s.startedAt; await end(s); }
            ended = s.startedAt;
          }
          if (s) polls++;
        }
        timer = setTimeout(poll, running ? 5000 : 20000);
      }
      let timer = setTimeout(poll, 300);
      document.addEventListener('visibilitychange', () => { if (!document.hidden && !running) { clearTimeout(timer); timer = setTimeout(poll, 100); } });
      // "Refresh data": start a check now. The request itself can outlive the connection, so the ending comes from /live.
      btn.onclick = async () => {
        if (running) return;
        asked = Date.now(); begin(new Date(asked + offset).toISOString());
        const next = (ms) => { clearTimeout(timer); timer = setTimeout(poll, ms); };
        next(4000);
        const res = await fetch('/refresh', { method: 'POST' }).catch(() => null);
        const code = res?.status;
        if (code === 409) { asked = 0; next(100); }                                   // one is running already: follow that one
        else if (code === 429) finish('quiet', 'Already up to date', 'A check ended less than a minute ago');
        else if (code === 403 || code === 404 || code === 405 || code === 500) finish('fail', 'The check could not be started', 'The automatic check still runs by itself');
        else if (running) next(100);
      };
    })();
    $('menu').onclick = () => setMenu(!document.body.classList.contains('menu-open'));
    $('backdrop').onclick = () => setMenu(false);
    addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  }
  start();
})();
