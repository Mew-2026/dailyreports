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
  function table(cols, rows, { total, empty = 'Nothing today' } = {}) {
    const head = cols.map((c) => `<th class="${c.num ? 'num' : ''}">${esc(c.h)}</th>`).join('');
    const body = rows.length
      ? rows.map((r) => `<tr>${cols.map((c) => `<td class="${c.cls || (c.num ? 'num' : '')}">${c.html ? c.v(r) : esc(c.v(r))}</td>`).join('')}</tr>`).join('')
      : `<tr class="empty"><td colspan="${cols.length}">${esc(empty)}</td></tr>`;
    const foot = total && rows.length ? `<tr class="total"><td colspan="${Math.max(1, cols.length - 2)}">${esc(total.label)}</td><td class="num" colspan="${cols.length > 2 ? 2 : 1}">${total.value}</td></tr>` : '';
    return `<div class="tw"><table><thead><tr>${head}</tr></thead><tbody>${body}${foot}</tbody></table></div>`;
  }
  const h3 = (n, text, note = '') => `<h3><span class="n">${n}</span>${esc(text)}${note ? `<span class="note">${esc(note)}</span>` : ''}<button type="button" class="cap" title="Copy this table as an image">Copy image</button></h3>`;

  // ---- copy a table (with its heading) as a PNG, for WhatsApp / email ----
  const LIB = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.13/dist/html-to-image.js';
  let libP = null;
  const lib = () => (libP ||= new Promise((ok, bad) => document.head.appendChild(Object.assign(document.createElement('script'), { src: LIB, onload: () => ok(window.htmlToImage), onerror: () => bad(new Error('library')) }))));
  function partsOf(h) {
    const b = h.closest('.blk');
    if (b) return [b];
    const out = [h];
    for (let n = h.nextElementSibling; n && !n.matches('h3, .group, .blk, .pair'); n = n.nextElementSibling) out.push(n);
    return out;
  }
  async function copyImage(btn) {
    const h = btn.closest('h3');
    const label = btn.textContent;
    const say = (t, ms) => { btn.textContent = t; if (ms) setTimeout(() => { btn.textContent = label; btn.disabled = false; }, ms); };
    btn.disabled = true; say('Copying…');
    const parts = partsOf(h);
    const stream = h.closest('.stream')?.querySelector('h2')?.textContent.trim() || '';
    const box = document.createElement('div');
    box.className = 'cap-box';
    box.style.width = Math.ceil(Math.max(...parts.map((p) => p.scrollWidth), 360) + 40) + 'px';
    box.innerHTML = `<div class="cap-top">${esc(stream)} · ${esc(dmy(day))}</div>`;
    for (const p of parts) { const c = p.cloneNode(true); c.querySelectorAll('.cap').forEach((x) => x.remove()); box.appendChild(c); }
    box.insertAdjacentHTML('beforeend', '<div class="cap-foot">MEW EPR · from the CPCB EPR portals</div>');
    document.body.appendChild(box);
    try {
      const h2i = await lib();
      const blobP = h2i.toBlob(box, { pixelRatio: 2, backgroundColor: '#ffffff', skipFonts: true });
      if (navigator.clipboard?.write && window.ClipboardItem) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobP.then((b) => b || Promise.reject(new Error('empty'))) })]);
          return say('Copied', 1800);
        } catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'SecurityError') throw e; }
      }
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await blobP), download: `MEW-EPR-${day}.png` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      say('Saved as PNG', 2200);
    } catch (e) {
      console.warn('Copy image failed', e); say('Could not copy', 2500);
    } finally { box.remove(); }
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('button.cap'); if (b) copyImage(b); });

  // total of credits; when several metals are mixed, total each metal separately
  function creditTotal(rows) {
    const by = new Map();
    for (const r of rows) by.set(r.item, (by.get(r.item) || 0) + (+r.delta || 0));
    if (by.size === 1) return num([...by.values()][0]);
    return [...by].map(([m, v]) => `<span class="mt">${esc(m)} ${num(v)}</span>`).join('');
  }

  // ---- state ----
  let days = [];
  let day = null;
  let metal = 'All';

  async function loadDays() {
    const idx = await Promise.all(['/data/credits/index.json', '/data/index.json', '/data/ewaste/index.json'].map(get));
    const set = new Set();
    let last = null;
    for (const i of idx) {
      for (const d of i?.days || []) set.add(d.date);
      const at = i?.lastRun?.at;
      if (at && (!last || at > last)) last = at;
    }
    days = [...set].sort().reverse();
    return last;
  }

  // ---- Battery ----
  const REC_FROM = '2026-12-08T06:16:00Z'; // recycler figures are saved from this check on: earlier purchases cannot be matched to a seller
  async function battery(d) {
    const data = await get(`/data/credits/changes/${d}.json`);
    const all = (data?.changes || []).filter((c) => c.section.startsWith('Battery'));
    const metals = [...new Set(all.map((c) => c.item))];
    const order = ['Lead', 'Lithium', 'Nickel', 'Cobalt', 'Manganese', 'Cadmium', 'Iron', 'Aluminium', 'Copper', 'Zinc'];
    metals.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    if (metal !== 'All' && !metals.includes(metal)) metal = 'All';
    $('metals').innerHTML = ['All', ...metals].map((m) => `<button type="button" data-m="${esc(m)}" aria-pressed="${m === metal}">${m === 'All' ? 'All metals' : esc(m)}</button>`).join('');

    const rows = all.filter((c) => metal === 'All' || c.item === metal);
    const bought = rows.filter((c) => /credits bought/.test(c.section));
    const transferred = rows.filter((c) => /credits transferred/.test(c.section));
    const transfers = bought.filter((c) => c.from);
    const targets = rows.filter((c) => /EPR targets generated/.test(c.section));
    const generated = rows.filter((c) => /credits generated/.test(c.section));
    const lostRec = transferred.filter((c) => !c.to);
    const lostProd = bought.filter((c) => !c.from);

    const one = metal !== 'All';
    const metalCol = one ? [] : [{ h: 'Metal', v: (r) => r.item, cls: 'sm' }];
    const t3 = (v) => (v == null ? '–' : num(v));
    const credit = (h = 'Credits (t)') => ({ h, num: true, v: (r) => num(r.delta) });
    const co = (h, f = (r) => r) => [
      { h, v: (r) => f(r).name, cls: 'co' },
      { h: 'State', v: (r) => f(r).state || '–' },
      { h: 'City', v: (r) => place(f(r).city) },
    ];
    // side-by-side tables: state and city share one column so the table fits half the width
    const coS = (h) => [
      { h, v: (r) => r.name, cls: 'co' },
      { h: 'Location', html: true, v: (r) => { const c = place(r.city); return esc(r.state || '–') + (c !== '–' ? `<div class="muted">${esc(c)}</div>` : ''); } },
    ];
    const blk = (inner) => `<div class="blk">${inner}</div>`;

    let h = '';
    h += blk(h3(1, 'Credit transfer', 'between companies') +
      table([...co('Recycler', (r) => r.from), ...co('Producer'), ...metalCol,
        { h: 'Recycler net available', num: true, v: (r) => t3(r.from?.avail) },
        { h: 'Producer target', num: true, v: (r) => t3(r.target) },
        credit('Credits transferred')], transfers,
      { total: { label: 'Total credit transfer', value: creditTotal(transfers) }, empty: 'No credit transfers' }) +
      '<p class="hint">CPCB does not publish who sold to whom: a pair is shown when a recycler’s credits used and a producer’s credits received rose by exactly the same amount of the same metal in the same hourly check.</p>');

    h += '<div class="pair">';
    h += blk(h3(2, 'Target generated', 'producer companies') +
      table([...coS('Producer'), ...metalCol, { h: 'Target now', num: true, v: (r) => t3(r.new) }, credit('New target')], targets,
        { total: { label: 'Total target generated', value: creditTotal(targets) }, empty: 'No new targets' }));
    h += blk(h3(3, 'Credit generated', 'recycler companies') +
      table([...coS('Recycler'), ...metalCol, { h: 'Net available', num: true, v: (r) => t3(r.avail) }, credit('New credits')], generated,
        { total: { label: 'Total credit generated', value: creditTotal(generated) }, empty: 'No credits generated' }));
    h += '</div><div class="pair">';
    h += blk(h3(4, 'Untraceable transfer – recyclers', 'credits used, buyer not matched') +
      table([...coS('Recycler'), ...metalCol, { h: 'Net available', num: true, v: (r) => t3(r.avail) }, credit('Transferred')], lostRec,
        { total: { label: 'Total', value: creditTotal(lostRec) }, empty: 'No untraceable transfers' }));
    h += blk(h3(4, 'Untraceable transfer – producers', 'credits received, seller not matched') +
      table([...coS('Producer'), ...metalCol, { h: 'Target', num: true, v: (r) => t3(r.target) }, credit('Received')], lostProd,
        { total: { label: 'Total', value: creditTotal(lostProd) }, empty: 'No untraceable purchases' }) +
      (lostProd.some((c) => c.at < REC_FROM) ? '<p class="hint">Bought before recycler figures were saved (up to 11:45 am IST on 8 Dec 2026), so the seller cannot be identified.</p>' : ''));
    h += '</div>';

    h += blk(h3(5, 'Return filing', 'deadline notices from the Battery portal') + await returnNotices(d));
    $('battery-body').innerHTML = h;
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
  const stagePill = (s) => {
    const t = String(s || '–');
    const cls = /granted/i.test(t) ? 'g' : /reject|removed/i.test(t) ? 'r' : '';
    return `<span class="pill ${cls}">${esc(t)}</span>`;
  };

  function prevDay(hist, d) {
    return Object.keys(hist || {}).filter((k) => k < d).sort().pop() || null;
  }

  async function oil(d) {
    const [data, hist] = await Promise.all([get(`/data/changes/${d}.json`), get('/data/cards-history.json')]);
    const ch = data?.changes || [];
    const parts = (role) => {
      const c = ch.filter((x) => x.section === role);
      return {
        fresh: c.filter((x) => x.type === 'NEW ENTRY'),
        granted: c.filter((x) => x.type === 'STATUS CHANGED' && /granted/i.test(x.new)),
        stage: c.filter((x) => (x.type === 'STATUS CHANGED' && !/granted/i.test(x.new)) || x.type === 'REMOVED'),
      };
    };
    const dateCol = { h: 'Date', v: (r) => `${atDate(r.at)} <span class="muted">${atTime(r.at)}</span>`, html: true, cls: 'sm' };
    const who = (h) => [{ h, v: (r) => r.name, cls: 'co' }, { h: 'State', v: (r) => r.state || '–' }, { h: 'City', v: (r) => place(r.city) }];
    const stageCol = { h: 'Stage', v: (r) => stagePill(r.new), html: true };
    const prevCol = { h: 'Previous stage', v: (r) => stagePill(r.old), html: true };
    const curCol = { h: 'Current stage', v: (r) => stagePill(r.type === 'REMOVED' ? 'Removed from list' : r.new), html: true };

    const block = (role, label, p, start) => {
      let n = start;
      let s = '';
      s += h3(n++, 'New registration');
      s += table([dateCol, ...who(label), stageCol], p.fresh, { empty: 'No new registration' });
      s += h3(n++, 'New granted');
      s += table([dateCol, ...who(label), prevCol, curCol], p.granted, { empty: 'No new granted' });
      s += h3(n++, 'Stage change');
      s += table([dateCol, ...who(label), prevCol, curCol], p.stage, { empty: 'No stage changes' });
      return s;
    };

    let h = '<div class="group">Producers</div>';
    h += block('Producer', 'Producer', parts('Producer'), 1);

    h += '<div class="group">Recyclers</div>';
    // 1. change in certificate: end of previous tracked day vs end of this day
    const pd = prevDay(hist, d);
    const cur = hist?.[d];
    const old = pd ? hist[pd] : null;
    const metrics = ['Certificate Generated', 'Certificate Transferred', 'Certificate Available'];
    const certRows = metrics.map((m) => {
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
        dateCol, ...who('Recycler behind the change'),
        { h: 'Generated', num: true, html: true, v: (r) => signed(+(pick(r.new, 'Generated') - (pick(r.old, 'Generated') || 0)).toFixed(3), 2) },
        { h: 'Transferred', num: true, html: true, v: (r) => signed(+(pick(r.new, 'Transferred') - (pick(r.old, 'Transferred') || 0)).toFixed(3), 2) },
        { h: 'Available now', num: true, v: (r) => num(pick(r.new, 'Available'), 2) },
      ], certs);
    }
    h += block('Recycler', 'Recycler', parts('Recycler'), 2);
    $('oil-body').innerHTML = h;
  }

  // ---- E-Waste ----
  async function ewaste(d) {
    const hist = await get('/data/ewaste/cards-history.json');
    const pd = prevDay(hist, d);
    const cur = hist?.[d];
    const old = pd ? hist[pd] : null;
    const metals = [['Iron', 'MT', 1], ['Gold', 'Kg', 1000], ['Copper', 'MT', 1], ['Aluminium', 'MT', 1]];
    const val = (obj, m, what) => {
      if (!obj) return null;
      const k = Object.keys(obj).find((x) => x.endsWith(`|${m}|${what}`));
      return k ? +obj[k] : null;
    };
    const build = (what) => {
      const rows = metals.map(([m, unit, f]) => {
        const a = val(old, m, what);
        const b = val(cur, m, what);
        return { label: `${m} (${unit})`, a: a == null ? null : a * f, b: b == null ? null : b * f, ta: a, tb: b };
      });
      const sum = (k) => (rows.every((r) => r[k] != null) ? rows.reduce((s, r) => s + r[k], 0) : null);
      const A = sum('ta'), B = sum('tb');
      const cols = [
        { h: 'End product', v: (r) => r.label, cls: 'co' },
        { h: pd ? dmy(pd) : 'Previous', num: true, v: (r) => num(r.a, 6, 0) },
        { h: dmy(d), num: true, v: (r) => num(r.b, 6, 0) },
        { h: 'Difference', num: true, html: true, v: (r) => signed(r.a != null && r.b != null ? +(r.b - r.a).toFixed(6) : null, 6) },
      ];
      let t = table(cols, cur ? rows : [], { empty: 'No figures for this day' });
      if (cur && A != null && B != null) {
        t = t.replace('</tbody>', `<tr class="total"><td>Total (MT)</td><td class="num">${num(A, 5, 0)}</td><td class="num">${num(B, 5, 0)}</td><td class="num">${signed(+(B - A).toFixed(5), 5)}</td></tr></tbody>`);
      }
      return t;
    };
    let h = '<div class="group">Producers</div>';
    h += h3(1, 'Recycling targets', pd ? `${dmy(pd)} → ${dmy(d)}` : '');
    h += build('EPR Target');
    h += '<div class="group">Recyclers</div>';
    h += h3(1, 'Target achieved', pd ? `${dmy(pd)} → ${dmy(d)}` : '');
    h += build('Target Achieved');
    $('ewaste-body').innerHTML = h;
  }

  // ---- page ----
  async function show(d) {
    day = d;
    const i = days.indexOf(d);
    $('date').value = d;
    $('prev').disabled = i >= days.length - 1;
    $('next').disabled = i <= 0;
    $('title').textContent = `Daily report · ${dmy(d)}`;
    if (location.hash.slice(1) !== d) history.replaceState(null, '', '#' + d);
    await Promise.all([battery(d), oil(d), ewaste(d)]);
  }

  async function start() {
    const last = await loadDays();
    if (!days.length) { $('sub').textContent = 'Could not load the data. Please refresh.'; return; }
    $('date').innerHTML = days.map((d) => `<option value="${d}">${dmy(d)}</option>`).join('');
    const want = location.hash.slice(1);
    await show(days.includes(want) ? want : days[0]);
    const sub = () => `${longDay(day)}${last ? ` · last portal check ${atTime(last)} IST${atDate(last) !== dmy(day) ? ` on ${atDate(last)}` : ''}` : ''}`;
    $('sub').textContent = sub();
    const go = async (d) => { await show(d); $('sub').textContent = sub(); };
    $('date').onchange = (e) => go(e.target.value);
    $('prev').onclick = () => go(days[days.indexOf(day) + 1]);
    $('next').onclick = () => go(days[days.indexOf(day) - 1]);
    $('metals').onclick = (e) => { const b = e.target.closest('button[data-m]'); if (b) { metal = b.dataset.m; battery(day); } };
    addEventListener('hashchange', () => { const d = location.hash.slice(1); if (days.includes(d) && d !== day) go(d); });
  }
  start();
})();
