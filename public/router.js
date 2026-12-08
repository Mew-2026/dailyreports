// Moves between the site's pages without reloading, like an app.
// A link to another page is fetched, its .page (top bar + content) replaces the current one, the sidebar is rebuilt,
// and that page's own script runs again. The shared scripts (streams-config, nav, copy-image, …) load once.
// Page scripts are marked <script type="text/x-page" src="…"> and are run by this file, each inside a { } block,
// so their top-level const/let do not clash with the previous page's. Listeners and timers a page script adds on
// window/document are removed when you leave that page. If anything goes wrong, it falls back to a normal page load.
(function () {
  if (window.Router) return;
  const PAGE_TAG = '?page';                       // marks page-script code in stack traces (sourceURL)
  const loaded = new Set([...document.querySelectorAll('script[src]:not([type="text/x-page"])')].map((s) => new URL(s.src, location.href).pathname));
  const htmlCache = new Map(), codeCache = new Map();
  let owned = [];                                 // [kind, a, b, c] registered by the current page's scripts
  let curKey = location.pathname + location.search;
  let busy = 0;

  // ---------- track what page scripts add to window/document ----------
  const fromPage = () => {
    const lim = Error.stackTraceLimit; Error.stackTraceLimit = 60;
    const st = new Error().stack || ''; Error.stackTraceLimit = lim;
    return st.includes(PAGE_TAG);
  };
  for (const T of [window, document]) {
    const add = T.addEventListener;
    T.addEventListener = function (type, fn, opts) { if (fromPage()) owned.push(['ev', T, type, fn, opts]); return add.call(this, type, fn, opts); };
  }
  const st = window.setTimeout, si = window.setInterval;
  window.setTimeout = function (...a) { const id = st.apply(window, a); if (fromPage()) owned.push(['to', id]); return id; };
  window.setInterval = function (...a) { const id = si.apply(window, a); if (fromPage()) owned.push(['iv', id]); return id; };
  const cleanup = () => {
    for (const [k, a, b, c, d] of owned) {
      if (k === 'ev') a.removeEventListener(b, c, d);
      else if (k === 'to') clearTimeout(a);
      else clearInterval(a);
    }
    owned = [];
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    document.querySelectorAll('.cap-preview, .tt-menu').forEach((n) => n.remove());
    document.body.classList.remove('sb-open');
  };

  // ---------- running scripts ----------
  const getCode = (path) => codeCache.get(path) || codeCache.set(path, fetch(path).then((r) => { if (!r.ok) throw new Error(path + ' ' + r.status); return r.text(); })).get(path);
  const loadShared = (path) => new Promise((ok, bad) => {
    if (loaded.has(path)) return ok();
    const s = document.createElement('script'); s.src = path; s.onload = () => { loaded.add(path); ok(); }; s.onerror = bad;
    document.body.appendChild(s);
  });
  const runPage = async (path) => {
    const code = await getCode(path);
    const s = document.createElement('script');
    s.textContent = `{\n${code}\n}\n//# sourceURL=${location.origin}${path}${PAGE_TAG}`;
    document.body.appendChild(s); s.remove();
  };
  // scripts in document order: shared ones load once, page ones run every time
  const runScripts = async (list) => {
    for (const s of list) {
      const path = new URL(s.getAttribute('src'), location.href).pathname;
      if (s.type === 'text/x-page') await runPage(path); else await loadShared(path);
    }
  };

  // ---------- fetching and swapping pages ----------
  const getHtml = (url) => {
    const key = url.pathname + url.search;
    if (!htmlCache.has(key)) htmlCache.set(key, fetch(key, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }).catch((e) => { htmlCache.delete(key); throw e; }));
    return htmlCache.get(key);
  };
  const samePage = (u) => u.pathname + u.search === curKey;
  const isOurs = (u) => u.origin === location.origin && (/\.html$/.test(u.pathname) || u.pathname.endsWith('/')) && !/battery\.html$/.test(u.pathname);

  async function go(href, { push = true } = {}) {
    const url = new URL(href, location.href);
    if (!isOurs(url)) { location.href = url.href; return; }
    const ticket = ++busy;
    document.documentElement.classList.add('is-routing');
    try {
      const doc = new DOMParser().parseFromString(await getHtml(url), 'text/html');
      if (ticket !== busy) return;                 // a newer click won
      const next = doc.querySelector('body > .page');
      if (!next) throw new Error('no .page');
      const swap = () => {
        cleanup();
        document.querySelector('body > .page').replaceWith(document.importNode(next, true));
        for (const { name } of [...document.body.attributes]) if (name !== 'class') document.body.removeAttribute(name);
        for (const { name, value } of [...doc.body.attributes]) if (name !== 'class') document.body.setAttribute(name, value);
        document.body.className = doc.body.className + ' has-sidebar';
        document.title = doc.title;
        if (push) history.pushState({ r: 1 }, '', url.href);
        curKey = url.pathname + url.search;
        window.NavBuild?.();
        if (!url.hash) window.scrollTo(0, 0);
      };
      if (document.startViewTransition && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const t = document.startViewTransition(swap);
        t.ready.catch(() => {}); t.finished.catch(() => {});
        await t.updateCallbackDone;
      } else swap();
      await runScripts([...doc.body.querySelectorAll('script[src]')]);
      if (url.hash) document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
    } catch (e) {
      console.warn('router: falling back to a normal load', e);
      location.href = url.href;
    } finally {
      if (ticket === busy) document.documentElement.classList.remove('is-routing');
    }
  }

  // ---------- links, back/forward, prefetch ----------
  const linkOf = (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || a.target && a.target !== '_self' || a.hasAttribute('download')) return null;
    const u = new URL(a.href, location.href);
    return isOurs(u) && !samePage(u) ? u : null;
  };
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const u = linkOf(e); if (!u) return;
    e.preventDefault(); go(u.href);
  });
  const prefetch = (e) => { const u = linkOf(e); if (u) getHtml(u).catch(() => {}); };
  document.addEventListener('pointerover', prefetch, { passive: true });
  document.addEventListener('touchstart', prefetch, { passive: true });
  window.addEventListener('popstate', () => { if (!samePage(location)) go(location.href, { push: false }); });
  history.replaceState({ r: 1 }, '');

  window.Router = { go };

  // first load: run this page's own scripts
  runScripts([...document.querySelectorAll('script[type="text/x-page"]')]).catch((e) => console.error(e));
})();
