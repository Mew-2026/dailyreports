// GST matching by company name, shared by the browser pages and scripts/gst-index.mjs (same file, both places).
// Only Battery and E-Waste publish GST numbers. For the other streams a company gets a GST number when its name
// matches one of those companies AND the GST number's state code agrees with the company's state. If the
// company's state is unknown, only an unambiguous name (one GST number) is accepted. Matches are labelled.
(function (root) {
  const STATE_CODES = {
    'jammu and kashmir': '01', 'himachal pradesh': '02', 'punjab': '03', 'chandigarh': '04', 'uttarakhand': '05', 'haryana': '06',
    'delhi': '07', 'rajasthan': '08', 'uttar pradesh': '09', 'bihar': '10', 'sikkim': '11', 'arunachal pradesh': '12', 'nagaland': '13',
    'manipur': '14', 'mizoram': '15', 'tripura': '16', 'meghalaya': '17', 'assam': '18', 'west bengal': '19', 'jharkhand': '20',
    'odisha': '21', 'chhattisgarh': '22', 'madhya pradesh': '23', 'gujarat': '24', 'daman and diu': '25', 'dadra and nagar haveli': '26',
    'maharashtra': '27', 'karnataka': '29', 'goa': '30', 'lakshadweep': '31', 'kerala': '32', 'tamil nadu': '33', 'puducherry': '34',
    'andaman and nicobar': '35', 'telangana': '36', 'andhra pradesh': '37', 'ladakh': '38',
  };
  const ALIAS = { orissa: 'odisha', pondicherry: 'puducherry', uttaranchal: 'uttarakhand', 'new delhi': 'delhi', gujrat: 'gujarat', 'tamilnadu': 'tamil nadu',
    'nct of delhi': 'delhi', 'andaman and nicobar islands': 'andaman and nicobar', 'dadra and nagar haveli and daman and diu': 'dadra and nagar haveli', 'chattisgarh': 'chhattisgarh' };
  function stateCode(state) {
    let s = String(state || '').toLowerCase().replace(/&/g, ' and ').replace(/^ut of /, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    s = ALIAS[s] || s;
    if (s === 'dadra and nagar haveli' || s === 'daman and diu') return ['25', '26'];   // merged UT: either code
    return STATE_CODES[s] ? [STATE_CODES[s]] : [];
  }
  // exact key: punctuation-free upper case with common abbreviations spelled out
  function exactKey(name) {
    return String(name || '').toUpperCase().replace(/&/g, ' AND ').replace(/\bM\/S\.?|\bMESSRS\.?/g, ' ')
      .replace(/\bPVT\b\.?/g, 'PRIVATE').replace(/\bLTD\b\.?/g, 'LIMITED').replace(/\bCO\b\.?/g, 'COMPANY').replace(/\bCORP\b\.?/g, 'CORPORATION')
      .replace(/\(.*?\)/g, ' ').replace(/[^A-Z0-9]/g, '');
  }
  // core key: also without legal-form words, so "ABC INDIA PRIVATE LIMITED" ~ "ABC INDIA PVT LTD" ~ "ABC INDIA LIMITED"
  function coreKey(name) {
    return exactKey(name).replace(/(PRIVATELIMITED|LIMITED|PRIVATE|LLP|OPC|THE)/g, '');
  }
  // index: { core: [[gst, exactKey], ...] } built from records that have a portal GST number
  function buildIndex(records) {
    const idx = {};
    for (const r of records) {
      if (!r.gst || !r.name) continue;
      for (const nm of [r.name, ...(r.aka || [])]) {   // listed name + legal / trade names
        const c = coreKey(nm);
        if (c.length < 5) continue;                     // too short to trust
        const list = idx[c] || (idx[c] = []);
        if (!list.some(([g]) => g === r.gst)) list.push([r.gst, exactKey(nm)]);
      }
    }
    return idx;
  }
  // files keep name keys in lower case: squashed upper-case names such as "ASIAN..." look like AWS keys to secret scanners
  const lc = (s) => String(s).toLowerCase(), uc = (s) => String(s).toUpperCase();
  const recase = (idx, f) => { const o = {}; for (const [k, l] of Object.entries(idx || {})) o[f(k)] = l.map(([g, e]) => [g, f(e)]); return o; };
  const pack = (idx) => recase(idx, lc), unpack = (idx) => recase(idx, uc);
  // -> GST number or '' ; exact-name candidates win over core-name ones; state must agree when known
  function match(idx, name, state) {
    const list = idx && idx[coreKey(name)];
    if (!list) return '';
    const ex = exactKey(name);
    const exact = list.filter(([, n]) => n === ex);
    const pool = exact.length ? exact : list;
    const codes = stateCode(state);
    const inState = codes.length ? pool.filter(([g]) => codes.includes(g.slice(0, 2))) : pool;
    const gsts = [...new Set(inState.map(([g]) => g))].sort();
    if (gsts.length === 1) return gsts[0];
    // several registrations of one company (same PAN) in this state: take the lowest registration number
    return gsts.length > 1 && new Set(gsts.map((g) => g.slice(2, 12))).size === 1 ? gsts.sort((a, b) => a[12].localeCompare(b[12]))[0] : '';
  }
  // GSTIN check digit (the 15th character)
  const CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function checkDigit(g14) {
    let sum = 0;
    for (let i = 0; i < 14; i++) { const p = CH.indexOf(g14[i]) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + (p % 36); }
    return CH[(36 - (sum % 36)) % 36];
  }
  const validGst = (g) => /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g) && checkDigit(g.slice(0, 14)) === g[14];
  // same company known only in other states: build the GSTIN for this state from its PAN (entity number 1).
  // Most companies' first registration in a state is number 1, but it is not certain -> labelled "built from PAN".
  function fromPan(idx, name, state) {
    const list = idx && idx[coreKey(name)];
    const codes = stateCode(state);
    if (!list || codes.length !== 1) return '';
    const ex = exactKey(name);
    const exact = list.filter(([, n]) => n === ex);
    const pans = [...new Set((exact.length ? exact : list).map(([g]) => g.slice(2, 12)))];
    if (pans.length !== 1) return '';
    const g14 = codes[0] + pans[0] + '1Z';
    return g14 + checkDigit(g14);
  }
  // browser: fill in GST numbers for rows without one; matched rows get gstSrc = 'name' or 'pan'. Resolves to how many were filled.
  // a GSTIN record from official GST records belongs to the company when its legal or trade name is the same name
  function nameOk(name, rec) {
    const c = coreKey(name);
    return [rec.n, rec.t].some((x) => { const k = coreKey(x || ''); return k && (k === c || (Math.min(k.length, c.length) >= 6 && (k.startsWith(c) || c.startsWith(k)))); });
  }
  // PAN-built GSTIN that official GST records confirmed (active, same company name): number 1 or 2 in that state
  function verifiedFromPan(idx, checked, name, state, vm = {}, address = '') {
    const code = stateCode(state);
    if (code.length === 1) {                            // confirmed by scripts/gst-verify.mjs (PAN or PIN code)
      const pins = String(address || '').match(/\b[1-9]\d{5}\b/g) || [], k = `${coreKey(name)}|${code[0]}`;
      const g = (pins && vm[`${k}|${pins[pins.length - 1]}`]) || vm[k];
      if (g) return g;
    }
    const base = fromPan(idx, name, state);
    if (!base) return '';
    for (const e of ['1', '2']) {
      const g14 = base.slice(0, 12) + e + 'Z', g = g14 + checkDigit(g14), rec = checked[g];
      if (rec && /active/i.test(rec.s) && nameOk(name, rec)) return g;
    }
    return '';
  }
  const getJ = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  let loading = null;
  async function fill(rows, nameOf = (r) => r.name, stateOf = (r) => r.state) {
    loading = loading || Promise.all([getJ('data/gst-index.json'), getJ('data/gst-verified.json'), getJ('data/gst-einvoice.json')]);
    const [ix, ver, einv] = await loading;
    const idx = unpack(ix.names), checked = ver.checked || {}, vm = ver.match || {}, ev = unpack(einv.names);
    let n = 0;
    for (const r of rows) {
      if (r.gst) { if (!r.gstSrc) r.gstSrc = 'portal'; continue; }
      const g = match(idx, nameOf(r), stateOf(r));
      if (g) { r.gst = g; r.gstSrc = 'name'; n++; continue; }
      const p = verifiedFromPan(idx, checked, nameOf(r), stateOf(r), vm, r.address);
      if (p) { r.gst = p; r.gstSrc = 'pan'; n++; continue; }
      const e = match(ev, nameOf(r), stateOf(r));        // GST e-invoice list: same name, same state, one GSTIN
      if (e) { r.gst = e; r.gstSrc = 'einv'; n++; }
    }
    const lg = typeof document !== 'undefined' && document.getElementById('gstlegend');
    if (lg && rows.some((r) => r.gst)) {
      lg.hidden = false;
      lg.innerHTML = 'GST No: plain = published on the portal · <sup>≈</sup> matched by name on another CPCB portal · '
        + '<i class="ti ti-circle-check text-green"></i> built from PAN and confirmed in GST records · <sup>e</sup> from the GST e-invoice list (name + state). Marked ones: please verify.';
    }
    return n;
  }
  // table cell: portal GST plain, name-matched GST lighter with a marker and an explanation on hover
  function cell(r, esc) {
    if (!r.gst) return '';
    if (r.gstSrc === 'name') return `<span class="font-monospace small text-nowrap text-secondary" title="Matched by company name and state to a registration on another CPCB portal - not published on this portal, please verify">${esc(r.gst)}<sup class="ms-1">≈</sup></span>`;
    if (r.gstSrc === 'pan') return `<span class="font-monospace small text-nowrap text-secondary" title="Confirmed in official GST records: built from the company's PAN (known from its GST in another state), or picked among same-name businesses by its PIN code">${esc(r.gst)}<i class="ti ti-circle-check text-green ms-1"></i></span>`;
    if (r.gstSrc === 'einv') return `<span class="font-monospace small text-nowrap text-secondary" title="Found in the GST e-invoice portal's list of GSTINs (GSTN): same company name, same state - please verify">${esc(r.gst)}<sup class="ms-1">e</sup></span>`;
    return `<span class="font-monospace small text-nowrap">${esc(r.gst)}</span>`;
  }
  const srcLabel = (r) => (!r.gst ? '' : r.gstSrc === 'name' ? 'Matched by name (verify)' : r.gstSrc === 'pan' ? 'Built from PAN, confirmed in GST records' : r.gstSrc === 'einv' ? 'GST e-invoice list, name + state (verify)' : 'Portal');
  const api = { stateCode, exactKey, coreKey, buildIndex, pack, unpack, match, fromPan, verifiedFromPan, nameOk, checkDigit, validGst, fill, cell, srcLabel };
  root.GSTMatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
