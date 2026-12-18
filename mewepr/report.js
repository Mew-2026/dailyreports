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
  function table(cols, rows, { total, empty = 'Nothing today', group, expand } = {}) {
    const head = cols.map((c) => `<th class="${c.num ? 'num' : ''}">${esc(c.h)}</th>`).join('');
    const cell = (c, r, extra = '') => `<td class="${c.cls || (c.num ? 'num' : '')}" data-h="${esc(c.h)}"${extra}>${c.html ? c.v(r) : esc(c.v(r))}</td>`;
    let list = rows;
    const span = new Map();
    if (group && rows.length) {
      const order = [];
      const by = new Map();
      for (const r of rows) { const k = group.key(r); if (!by.has(k)) { by.set(k, []); order.push(k); } by.get(k).push(r); }
      list = order.flatMap((k) => by.get(k));
      for (const k of order) span.set(by.get(k)[0], by.get(k).length);
    }
    let left = 0;
    const body = list.length
      ? list.map((r) => {
          if (expand && r.parts && r.parts.length > 1) {
            // company row (metals added up) + hidden metal-wise rows under it
            const id = 'x' + (++xid);
            const main = `<tr class="xrow" data-x="${id}">${cols.map((c, i) => (i === 0
              ? `<td class="${c.cls || ''}" data-h="${esc(c.h)}"><button type="button" class="xt" aria-expanded="false" aria-label="Show metal-wise">▸</button>${c.html ? c.v(r) : esc(c.v(r))}</td>`
              : i === cols.length - 1   // name the metals under the total while the row is closed
                ? cell(c, r).slice(0, -5) + `<span class="mtag xmt">${esc([...new Set(r.parts.map((p) => p.item))].join(' · '))}</span></td>`
                : cell(c, r))).join('')}</tr>`;
            const subs = r.parts.map((p) => `<tr class="xsub" data-of="${id}" hidden>${cols.map((c, i) => (i === 0
              ? `<td class="xm">↳ ${esc(p.item)}</td>`
              : i < expand.lead ? '<td></td>' : cell(c, p))).join('')}</tr>`).join('');
            return main + subs;
          }
          if (expand && r.parts?.length === 1) {
            // a single metal: name it next to the figure
            const tds = cols.map((c, i) => (i === cols.length - 1
              ? cell(c, r).slice(0, -5) + `<span class="mtag">${esc(r.parts[0].item)}</span></td>`
              : cell(c, r)));
            return `<tr>${tds.join('')}</tr>`;
          }
          if (!group) return `<tr>${cols.map((c) => cell(c, r)).join('')}</tr>`;
          const n = span.get(r);
          if (n) left = n;
          left--;
          const cls = [n ? 'g-start' : 'g-cont', left > 0 ? 'g-more' : ''].filter(Boolean).join(' ');
          return `<tr class="${cls}">${cols.map((c, i) => (i < group.cols ? (n ? cell(c, r, n > 1 ? ` rowspan="${n}"` : '') : '') : cell(c, r))).join('')}</tr>`;
        }).join('')
      : `<tr class="empty"><td colspan="${cols.length}">${esc(empty)}</td></tr>`;
    const foot = total && rows.length ? `<tr class="total"><td colspan="${Math.max(1, cols.length - 2)}">${esc(total.label)}</td><td class="num" colspan="${cols.length > 2 ? 2 : 1}">${total.value}</td></tr>` : '';
    return `<div class="tw"><table><thead><tr>${head}</tr></thead><tbody>${body}${foot}</tbody></table></div>`;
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
    for (const p of parts) { const c = p.cloneNode(true); c.querySelectorAll('.cap, .mw, .xt').forEach((x) => x.remove()); c.querySelectorAll('.dir').forEach((x) => { const b = x.closest('.blk'); const g = b?.previousElementSibling; if (g?.matches('.group')) g.remove(); b?.remove(); }); c.hidden = false; box.appendChild(c); }
    box.insertAdjacentHTML('beforeend', '<div class="cap-foot">MEW EPR · from the CPCB EPR portals</div>');
    document.body.appendChild(box);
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
    const BY = { timer: 'automatic', backup: 'backup timer', button: 'button on the site' };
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
  const co = (h, f = (r) => r) => [
    { h, html: true, v: (r) => coLink(f(r).name), cls: 'co' },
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
    const merge = (list, key) => {
      if (!K.combine) return list;
      const by = new Map();
      for (const c of list) {
        const k = key(c);
        const m = by.get(k);
        if (!m) { by.set(k, { ...c, to: c.to ? { ...c.to } : c.to, parts: [c], metals: [c.item] }); continue; }
        m.parts.push(c); if (!m.metals.includes(c.item)) m.metals.push(c.item);
        for (const f of ['delta', 'new', 'old', 'avail', 'target']) m[f] = sumN(m[f], c[f]);
        if (m.to && c.to) m.to.target = sumN(m.to.target, c.to.target);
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
    T.transfer += blk(h3(1, `${K.word} transfer`, 'between companies') +
      table([...coL('Recycler'), ...coL('Producer', (r) => r.to), ...(K.transferCol ? [K.transferCol] : ic),
        { h: 'Recycler net available', num: true, v: (r) => t3(r.avail) },
        { h: 'Producer target', num: true, v: (r) => (r.to ? tgt(r.to.target) : '–') },
        credit(`${K.word}s transferred`),
        ...(byDay.length ? [{ h: 'Matched by', html: true, v: (r) => (r.byDay ? '<span class="pill y nw">Adds up</span>' : '<span class="pill g nw">Exact</span>') }] : []),
        ...(pairs.some(later) ? [{ h: 'Cancelled later', html: true, v: (r) => { const c = later(r); return c ? `<span class="pill r nw">Cancelled ${atDate(c.at)}</span>` : '–'; } }] : [])], pairs,
      { total: { label: `Total ${K.word.toLowerCase()} transfer`, value: creditTotal(pairs) }, empty: `No ${K.word.toLowerCase()} transfers`, group: { key: (r) => r.name + '|' + r.to?.name, cols: 4 } }) +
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
        hint('CPCB publishes no dates for transfers. “Transfer made” is the hourly check that saw the same quantity move; “On or before” means it was already on the portal when our tracking began. “Cancelled on” is the check that saw it taken back, and “after” is the check before it. Recycler and producer are matched because both totals fell by exactly the same quantity in the same check. A balance below zero means the recycler had transferred more than it had generated.'));
    }
    return T;
  }

  // ---- registration changes (same rules as the main site's Daily Reports) ----
  const statusOf = (c, side) => String((side === 'old' ? (c.oldStatus || c.old) : (c.status || c.new)) || '').replace(/^Status:\s*/, '').split(' | ')[0].trim();
  const isGranted = (st) => /^(registration\s+)?(granted|issued)|^approved|^registered/i.test(st);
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
    if (!groups.size) return '';
    let s = '';
    for (const [g, G] of groups) {
      s += `<h4 class="sub">${esc(g)}</h4>` + table([{ h: '', v: (r) => r, cls: 'co' }, ...G.cols.map((c) => ({ h: c, num: true, html: true, v: (r) => {
        const k = `${g}|${r}|${c}`, b = cur[k], a = old?.[k], dd = a != null && b != null ? Math.round((b - a) * 1e6) / 1e6 : null;
        return `${b == null ? '–' : fmtv(b)}${dd ? `<div class="small ${dd > 0 ? 'up' : 'down'}">${dd > 0 ? '+' : ''}${Number.isInteger(dd) ? num(dd, 0) : num(dd, 3)}</div>` : ''}`;
      } }))], G.rows);
    }
    return s + hint(`Latest figures on ${dmy(d)}; the small number under a figure is the change since ${pd ? dmy(pd) : 'the previous tracked day'} (none shown when unchanged).`);
  }


  // ---- E-Waste: full list of registered companies, with search and filters ----
  const capOf = (info) => { const m = String(info || '').match(/Capacity ([0-9][0-9,.]*) MTA/); return m ? +m[1].replace(/,/g, '') : null; };
  const dirBlock = (cats, title) => blk(`<h3><span class="n">≡</span>${esc(title)}<span class="note">every company on the CPCB portal list, refreshed hourly</span></h3><div class="dir" data-cats="${cats.join(',')}"><div class="na ld">Loading the list…</div></div>`);
  const STATUS_ORDER = ['Authorized', 'Pending at CPCB', 'Pending at Applicant'];
  let dirObs = null;
  function initDirs() {
    dirObs?.disconnect();
    dirObs = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { dirObs.unobserve(e.target); (e.target.dataset.top ? fillTop : fillDir)(e.target); } }), { rootMargin: '400px' });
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
    const SIZES = [5, 10, 20, 50, 100];
    let PER = 5, pg = 1; try { const v = +localStorage.getItem('mewepr-top-rows'); if (SIZES.includes(v)) PER = v; } catch { /* storage blocked */ }
    const draw = () => {
      const pages = Math.max(1, Math.ceil(top.length / PER)), from = ((pg = Math.min(Math.max(1, pg), pages)) - 1) * PER;
      const near = [...new Set([1, pg - 1, pg, pg + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((x, y) => x - y);
      const btn = (p, label, aria) => `<button type="button" data-pg="${p}" aria-label="${aria}"${p < 1 || p > pages ? ' disabled' : ''}>${label}</button>`;
      const nums = near.map((p, k) => (k && p - near[k - 1] > 1 ? '<span class="gap">…</span>' : '') + (p === pg ? `<button type="button" data-pg="${p}" aria-current="page" aria-label="Page ${p}">${p}</button>` : btn(p, p, `Page ${p}`))).join('');
      el.innerHTML = table([
        { h: '#', num: true, v: (r) => r.n },
        { h: 'Company', html: true, v: (r) => coLink(r.name), cls: 'co' },
        { h: 'State', v: (r) => (r.states.size > 2 ? `${r.states.size} states` : [...r.states].join(', ') || '–') },
        { h: 'Still to buy', num: true, v: (r) => num(r.need, 3) },
        { h: 'Target', num: true, v: (r) => num(r.target, 3) },
        { h: 'Received', num: true, v: (r) => num(r.got, 3) },
      ], top.slice(from, from + PER), { empty: 'No company still has credits to buy' })
        + `<div class="dir-foot"><span class="muted">${top.length ? `${num(from + 1, 0)}–${num(Math.min(from + PER, top.length), 0)} of ${num(top.length, 0)}` : '0'} · ${num(list.length, 0)} producers still have credits to buy</span><span class="co-tools"><label class="co-rows">Rows per page <select class="top-rows">${SIZES.map((n) => `<option${n === PER ? ' selected' : ''}>${n}</option>`).join('')}</select></label></span></div>`
        + (pages > 1 ? `<nav class="pager" aria-label="Pages">${btn(pg - 1, '‹', 'Previous page')}${nums}${btn(pg + 1, '›', 'Next page')}</nav>` : '')
        + hint(`Tonnes, current year${data.updatedAt ? `, as of ${atDate(data.updatedAt)} ${atTime(data.updatedAt)} IST` : ''}, whichever day is selected above. Still to buy is the target minus credits received, counted for each metal and registration, so extra credits in one do not reduce another.${skipped ? ` ${skipped === 1 ? 'One entry is' : `${skipped} entries are`} left out: the portal lists the same GST number under another company name.` : ''}`);
    };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b && !b.disabled) { pg = +b.dataset.pg; draw(); el.querySelector('.pager [aria-current]')?.focus({ preventScroll: true }); } });
    el.addEventListener('change', (e) => {
      if (!e.target.matches('.top-rows')) return;
      const first = (pg - 1) * PER; PER = +e.target.value; pg = Math.floor(first / PER) + 1;   // stay at the same companies
      try { localStorage.setItem('mewepr-top-rows', PER); } catch { /* not remembered */ }
      draw(); el.querySelector('.top-rows').focus({ preventScroll: true });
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
    const st = { cat: cats[0], status: 'Authorized', q: '', sort: hasCap ? 'cap' : 'name', shown: 50 };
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
      el.querySelector('.dir-out').innerHTML = table(cols, list.slice(0, st.shown), { empty: 'No company matches' })
        + `<div class="dir-foot"><span class="muted">Showing ${num(Math.min(st.shown, total), 0)} of ${num(total, 0)}${capCol && total ? ` · total capacity ${num(capSum, 0)} MTA` : ''}</span>${total > st.shown ? '<button type="button" class="dir-more">Show 50 more</button>' : ''}</div>`;
    };
    el.addEventListener('click', (e) => {
      const c = e.target.closest('.dir-cats button'); if (c) { st.cat = c.dataset.cat; st.shown = 50; draw(); return; }
      if (e.target.closest('.dir-more')) { st.shown += 50; draw(); }
    });
    el.querySelector('.dir-status').onchange = (e) => { st.status = e.target.value; st.shown = 50; draw(); };
    if (hasCap) el.querySelector('.dir-sort').onchange = (e) => { st.sort = e.target.value; draw(); };
    let tq; el.querySelector('.dir-q').oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => { st.q = e.target.value; st.shown = 50; draw(); }, 150); };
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
    const [ew, bt, cr, uo] = await Promise.all(['/data/ewaste/latest.json', '/data/battery/latest.json', '/data/credits/latest.json', '/data/latest.json'].map(get));
    const idx = new Map();
    const at = (name) => { const k = nkey(name); if (!k) return null; if (!idx.has(k)) idx.set(k, { key: k, name: String(name).trim(), regs: [], credits: [] }); return idx.get(k); };
    for (const r of ew?.regs || []) at(r.name)?.regs.push({ stream: 'E-Waste', role: r.category, state: r.state, place: r.district, status: r.status, cap: capOf(r.info), info: String(r.info || '').split('|')[0].trim() });
    for (const r of bt?.regs || []) at(r.name)?.regs.push({ stream: 'Battery', role: r.category, state: r.state, place: '', status: r.status || 'Registered', since: r.date, info: r.info || '' });
    for (const r of uo?.apps || []) at(r.unit)?.regs.push({ stream: 'Used Oil', role: r.category, state: r.state, place: r.district, status: r.status, since: r.date });
    for (const r of uo?.certs || []) { const e = at(r.company); if (e) e.certs = r; }
    for (const r of cr?.rows || []) at(r.name)?.credits.push(r);
    // a readable display name: prefer the one written in capitals by the portal lists, else the first seen
    COIDX = [...idx.values()].filter((e) => e.regs.length || e.credits.length);
    return COIDX;
  }

  // every saved change for one company, newest first, from all streams' day files
  async function companyHistory(key) {
    const srcs = [
      ['E-Waste', '/data/ewaste/index.json', (d) => `/data/ewaste/changes/${d}.json`],
      ['Battery', '/data/battery/index.json', (d) => `/data/battery/changes/${d}.json`],
      ['Used Oil', '/data/index.json', (d) => `/data/changes/${d}.json`],
      ['Credits', '/data/credits/index.json', (d) => `/data/credits/changes/${d}.json`],
    ];
    const out = [];
    await Promise.all(srcs.map(async ([stream, ix, file]) => {
      const i = await get(ix);
      const files = await Promise.all((i?.days || []).map((d) => get(file(d.date))));
      for (const f of files) for (const c of f?.changes || []) {
        if (!c.name || ['Dashboard', 'Summary'].includes(c.section) || nkey(c.name) !== key) continue;
        const s = stream === 'Credits' ? (String(c.section).startsWith('Battery') ? 'Battery' : 'Used Oil') : stream;
        out.push({ ...c, stream: s, credit: stream === 'Credits' });
      }
    }));
    const seen = new Set();
    return out.filter((c) => { const k = c.at + c.section + c.item + c.type + c.new; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }

  const STREAM_DOT = { 'E-Waste': '#7048e8', Battery: '#f59f00', 'Used Oil': '#0ca678' };
  const streamTag = (s) => `<span class="stag"><span class="dot" style="--c:${STREAM_DOT[s] || '#999'}"></span>${esc(s)}</span>`;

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
  const streamsOf = (e) => [...new Set([...e.regs.map((r) => r.stream), ...e.credits.map((c) => (c.section.startsWith('battery') ? 'Battery' : 'Used Oil'))])];
  const rolesOf = (e) => [...new Set([...e.regs.map((r) => r.role), ...(e.regs.length ? [] : e.credits.map((c) => (/^(batteryRecycler|batteryGenerated|usedOil|usedOilGenerated)$/.test(c.section) ? 'Recycler' : 'Producer')))])].filter(Boolean);
  const STATE_FIX = { Gujrat: 'Gujarat', Chattisgarh: 'Chhattisgarh', Orissa: 'Odisha', Pondichery: 'Puducherry', Uttaranchal: 'Uttarakhand', 'Jammu And Kashmir': 'Jammu & Kashmir', 'Dadra & Nagar': 'Dadra & Nagar Haveli' };
  async function coList(idx) {
    const none = { name: '', contact: '', stream: '', role: '', state: '' };
    let st = { ...none }, pg = 1;
    const SIZES = [10, 20, 30, 50];
    let PER = 50; try { const v = +localStorage.getItem('mewepr-rows'); if (SIZES.includes(v)) PER = v; } catch { /* storage blocked */ }
    const all = idx.map((e) => ({ e, streams: streamsOf(e), roles: [...new Set(rolesOf(e).map((x) => x.replace(/\d+$/, '')))], states: [...new Set([...e.regs, ...e.credits].map((r) => STATE_FIX[r.state] || r.state).filter(Boolean))] }))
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
          const streams = [...new Set([...e.regs.map((r) => r.stream), ...e.credits.map((c) => (c.section.startsWith('battery') ? 'Battery' : 'Used Oil'))])];
          const st = e.regs[0]?.state || e.credits[0]?.state || '';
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
    if (!e) { $('coprof').innerHTML = '<div class="na">This company is not on the current portal lists.</div>'; return; }
    $('coq').value = '';
    document.title = `${e.name} · MEW EPR`;
    $('title').textContent = e.name;
    const streams = [...new Set([...e.regs.map((r) => r.stream), ...e.credits.map((c) => (c.section.startsWith('battery') ? 'Battery' : 'Used Oil'))])];
    $('sub').innerHTML = streams.map(streamTag).join('') + `<span class="muted"> · current figures from the latest portal check${last ? ` (${atTime(last)} IST)` : ''}</span>`;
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
    ], e.regs, { empty: 'Not on the registration lists (credits only)' });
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
    h += G('History') + `<div id="cohist"><div class="na ld">Loading the change history…</div></div>`;
    $('coprof').innerHTML = `<p class="co-back"><a href="/company" data-nav>← Search another company</a></p><div id="cocontact"></div>` + h;
    coContact(key);
    const hist = await companyHistory(key);
    if (COIDX.find((x) => x.key === coKey) !== e) return;   // another company was opened meanwhile
    const what = (c) => {
      if (c.credit) { DP = c.stream !== 'Battery' ? [0, 6] : c.at < SIX_FROM ? [3, 3] : [6, 6]; return `${esc(c.item)}: ${t3(c.old)} → ${t3(c.new)} <span class="${+c.delta >= 0 ? 'up' : 'down'}">(${+c.delta >= 0 ? '+' : ''}${t3(c.delta)})</span>`; }
      const so = statusOf(c, 'old'), sn = statusOf(c, 'new');
      if (c.type === 'STATUS CHANGED' && so && sn) return `${stagePill(so)} → ${stagePill(sn)}`;
      if (c.type === 'NEW ENTRY' || c.type === 'NEW REGISTRATION') return `Added to the list ${sn ? stagePill(sn) : ''}`;
      if (isBack(c)) return `Back on the portal list ${sn ? stagePill(sn) : ''}`;
      if (c.type === 'REMOVED') return `Removed from the list ${so ? `(was ${stagePill(so)})` : ''}`;
      return `${esc(String(c.old || '').slice(0, 80))} → ${esc(String(c.new || '').slice(0, 80))}`;
    };
    $('cohist').innerHTML = h3(n++, 'Every recorded change', 'since tracking began, newest first') + table([
      dateCol,
      { h: 'Portal', html: true, v: (r) => streamTag(r.stream) },
      { h: 'Section', v: (r) => String(r.section).replace(/^(Battery|Used Oil) – /, ''), cls: 'sm' },
      { h: 'Change', html: true, v: what },
    ], hist, { empty: 'No changes recorded for this company since tracking began' });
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
    $('battery-body').innerHTML = panes({
      recycler: G('Credits') + C.recycler + G('Registrations') + regReport(rc, [['Recycler', 'Recyclers'], ['Refurbisher', 'Refurbishers']])
        + G('Dashboard figures') + dashTables(hist, d, (g, r) => g === 'Recycler Credits' || (g === 'Application Status' && r !== 'Producer')),
      producer: G('Targets') + C.producer + topBlock() + G('Registrations') + regReport(rc, [['Producer', 'Producers']])
        + G('Dashboard figures') + dashTables(hist, d, (g, r) => g === 'EPR Targets' || (g === 'Application Status' && r === 'Producer')),
      transfer: G('Credit transfers') + C.transfer,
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
        + G('Registrations') + regTables(regParts(ch, 'Recycler'), 'Recycler', 1)
        + G('Collection agents') + regReport(ch, [['Collection Agent', 'Collection Agents'], ['Collection Agent1', 'Collection Agent1']]),
      producer: G('Targets') + C.producer + G('Registrations') + regTables(regParts(ch, 'Producer'), 'Producer', 1)
        + G('Importers') + regReport(ch, [['Used Oil Importer', 'Used Oil Importers']]),
      transfer: G('Certificate transfers') + C.transfer,
    });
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
      if (cur) t = t.replace('</tbody>', `<tr class="total tm"><td data-h="">Total (MT)</td><td class="num" data-h="${pd ? dmy(pd) : 'Previous'}">${okA ? num(ta, cOld ? 2 : 6) : '–'}</td><td class="num" data-h="${dmy(d)}">${okB ? num(tb, cCur ? 2 : 6) : '–'}</td><td class="num" data-h="Difference">${okA && okB ? signed(+(tb - ta).toFixed(dp), dp) : '–'}</td></tr></tbody>`);
      return t + hint(cOld || cCur ? '* Saved to 2 decimals (tonnes) before 8 Dec 2026; exact figures (to the gram) from then on.' : '');
    };
    const fyNote = [fy && `FY ${fy}`, span].filter(Boolean).join(' · ');
    const rc = (regs?.changes || []).filter((c) => c.section && !['Dashboard', 'Summary'].includes(c.section));
    // recycler capacity from the saved company list (loaded only when recyclers changed that day)
    const latest = rc.some((c) => c.section === 'Recycler') ? await get('/data/ewaste/latest.json') : null;
    const capByKey = new Map((latest?.regs || []).filter((r) => r.category === 'Recycler').map((r) => [r.key, capOf(r.info)]));
    const capCol = { h: 'Capacity (MTA)', num: true, v: (r) => { const c = capByKey.get(r.key) ?? capOf(r.new); return c == null ? '–' : num(c, 0); } };
    $('ewaste-body').innerHTML = panes({
      recycler: G('Targets') + h3(1, 'Target achieved', fyNote) + build('Target Achieved')
        + G('Registrations') + granted([['Recyclers', 'Recycler'], ['Refurbishers', 'Refurbisher']]) + regReport(rc, [['Recycler', 'Recyclers'], ['Refurbisher', 'Refurbishers']], { Recycler: [capCol] }),
      producer: G('Targets') + h3(1, 'Recycling targets', fyNote) + build('EPR Target')
        + G('Registrations') + granted([['Producers', 'Producer'], ['Manufacturers', 'Manufacturer']]) + regReport(rc, [['Producer', 'Producers'], ['Manufacturer', 'Manufacturers']]),
      transfer: '<div class="na">The E-Waste portal does not publish credit transfers between companies, so there is nothing to show here.</div>',
    });
    initDirs();
  }

  // ---- pages: one per portal, switched in place (no reload); the day is kept in the address after # ----
  const PAGES = {
    battery: { path: '/battery', label: 'Battery', render: (d) => battery(d) },
    oil: { path: '/used-oil', label: 'Used Oil', render: (d) => oil(d) },
    ewaste: { path: '/e-waste', label: 'E-Waste', render: (d) => ewaste(d) },
    company: { path: '/company', label: 'Company search', render: () => companyPage(), solo: true },
  };
  const seg = (path) => path.replace(/[/]+$/, '').split('/').filter(Boolean);
  const pageOf = (path) => Object.keys(PAGES).find((k) => PAGES[k].path === '/' + (seg(path)[0] || '')) || 'battery';
  const tabOf = (path) => (TABS.some(([k]) => k === seg(path)[1]) ? seg(path)[1] : 'recycler');
  const addr = () => (PAGES[page].solo ? `/company${coKey ? `?c=${encodeURIComponent(coKey)}` : ''}` : `${PAGES[page].path}/${tab}#${day}`);
  tab = tabOf(location.pathname);
  let page = pageOf(location.pathname);
  let last = null;
  let ticket = 0;

  const sub = () => { const g = lastGood(); return `${longDay(day)}${g ? ` · last portal check ${atTime(g)} IST${atDate(g) !== dmy(day) ? ` on ${atDate(g)}` : ''}` : ''}`; };
  async function show() {
    const my = ++ticket;
    const i = days.indexOf(day);
    $('date').value = day;
    $('datelabel').textContent = shortDay(day);
    $('prev').disabled = i >= days.length - 1;
    $('next').disabled = i <= 0;
    const P = PAGES[page];
    const TL = TABS.find(([k]) => k === tab)[1];
    document.body.classList.toggle('solo', !!P.solo);
    document.title = P.solo ? 'Company search · MEW EPR' : `${P.label} · ${TL} · ${dmy(day)} · MEW EPR`;
    $('title').textContent = P.solo ? 'Company search' : `${P.label} · ${dmy(day)}`;
    $('crumb').textContent = P.solo ? P.label : `${P.label} · ${TL}`;
    $('sub').textContent = P.solo ? 'One company across the E-Waste, Battery and Used Oil portals' : sub();
    checksLine();
    for (const k of Object.keys(PAGES)) $(k).hidden = k !== page;
    document.querySelectorAll('#tabs a').forEach((a) => { a.href = `${P.path}/${a.dataset.tab}#${day}`; a.setAttribute('aria-selected', String(a.dataset.tab === tab)); });
    document.querySelectorAll('.side-nav a, .bnav a').forEach((a) => a.setAttribute('aria-current', a.dataset.page === page ? 'page' : 'false'));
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
    await show();
    const go = (d) => { if (d && d !== day) { day = d; if (!PAGES[page].solo) show(); } };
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
      navigate(a.dataset.page && a.dataset.page !== 'company' && !a.closest('#tabs') ? `${u.pathname}/${tab}` : u.pathname + u.search);
    });
    addEventListener('popstate', () => {
      const d = location.hash.slice(1);
      const p = pageOf(location.pathname);
      tab = tabOf(location.pathname);
      coKey = new URLSearchParams(location.search).get('c') || '';
      if (PAGES[p].solo) { page = p; show(); return; }
      if (days.includes(d)) day = d;
      if (p !== page) { page = p; scrollTo(0, 0); }
      show();
    });
    addEventListener('hashchange', () => go(location.hash.slice(1)));
    // ---- auto-refresh: look for a newer portal check every 5 minutes (and when the tab comes back into view) ----
    let checking = false;
    const checkNew = async () => {
      if (checking || document.hidden) return;
      checking = true;
      try {
        const idx = await Promise.all(['/data/credits/index.json', '/data/index.json', '/data/ewaste/index.json', '/data/battery/index.json']
          .map((u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
        const latest = idx.reduce((m, i) => (i?.lastRun?.at && (!m || i.lastRun.at > m) ? i.lastRun.at : m), null);
        if (!latest || (last && latest <= last)) {
          // no new data: only the time of the last check moves
          const log = await fetch('/data/checks.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
          if (log?.checks) { CHECKS = log.checks; if (!PAGES[page].solo) { $('sub').textContent = sub(); checksLine(); } }
          return;
        }
        // keep what the reader has open: scroll, metal-wise toggles, expanded companies
        const y = scrollY;
        const onNewest = day === days[0];
        const pane = () => document.querySelector(`#${page} .pane:not([hidden])`);
        const blocks = () => [...(pane()?.querySelectorAll('.blk') || [])];
        const pressed = blocks().map((b) => b.querySelector('button.mw')?.getAttribute('aria-pressed') === 'true');
        const opened = blocks().map((b) => [...b.querySelectorAll('tr.xrow.open')].map((tr) => tr.cells[0].textContent));
        cache.clear();
        last = await loadDays();
        $('date').innerHTML = days.map((d) => `<option value="${d}">${dmy(d)}</option>`).join('');
        if (onNewest || !days.includes(day)) day = days[0];
        await show();
        blocks().forEach((b, i) => {
          if (pressed[i]) b.querySelector('button.mw')?.click();
          else b.querySelectorAll('tr.xrow').forEach((tr) => { if (opened[i]?.includes(tr.cells[0].textContent)) tr.querySelector('.xt')?.click(); });
        });
        scrollTo(0, y);
        toast(`Updated with the ${atTime(last)} IST portal check`);
      } finally { checking = false; }
    };
    setInterval(checkNew, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkNew(); });
    $('menu').onclick = () => setMenu(!document.body.classList.contains('menu-open'));
    $('backdrop').onclick = () => setMenu(false);
    addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  }
  start();
})();
