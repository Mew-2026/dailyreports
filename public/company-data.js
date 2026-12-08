// Shared loader for the company reports: every waste stream's company list (latest.json) and the changes the hourly
// checks recorded (changes/<day>.json), turned into one shape:
//   entry  { sid, stream, role, name, status, group, state, city, gst, date, dateLabel, info, capacity, cid, key, address }
//   change { sid, stream, role, type, at, day, name, state, city, key, from, to }
// group: 'granted' | 'applicant' (waiting on the company) | 'cpcb' (waiting on CPCB) | 'rejected' | 'other'
(function () {
  const S = window.STREAMS || {};
  const IDS = Object.keys(S).filter((k) => k !== 'credits');          // waste streams only
  const dirOf = (sid) => S[sid].dir || 'data/';
  const getJson = async (p) => { const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };
  const ymd = (dmy) => { const m = String(dmy || '').match(/^(\d{2})-(\d{2})-(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const istDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts));
  const title = (s) => String(s || '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

  function group(status) {
    const s = String(status || '').toLowerCase();
    if (/reject|not approved|discard/.test(s)) return 'rejected';
    if (/incomplete|pending at applicant/.test(s)) return 'applicant';
    if (/process|progress|pending/.test(s)) return 'cpcb';
    if (/grant|registered|authori|issued|approved/.test(s)) return 'granted';
    return 'other';
  }
  const GROUP_LABEL = { granted: 'Registered', applicant: 'Waiting on the company', cpcb: 'Waiting on CPCB', rejected: 'Rejected', other: 'Other' };

  // city from an address when the portal gives no district: the last part that is not a PIN / state / "India"
  function cityOf(addr, state) {
    const st = String(state || '').toLowerCase();
    const parts = String(addr || '').split(/[,\n]/).map((p) => p.replace(/\d{6}/g, '').replace(/[-.\s]+$/, '').trim()).filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (/^india$/i.test(p) || p.toLowerCase() === st || /^\d+$/.test(p) || p.length < 3) continue;
      const w = p.replace(/^(dist(rict)?|taluk|tal)\.?\s*[:-]?\s*/i, '').split(/\s+/);
      return title((w.length > 4 ? w.slice(-3) : w).join(' '));
    }
    return '';
  }
  const fixState = (s) => title(String(s || '').replace(/^gujrat$/i, 'Gujarat').replace(/^ut of /i, '').trim());
  const capOf = (info) => { const m = String(info || '').match(/Capacity\s*([\d,.]+)\s*(MTA|TPA|MT|T)?/i); return m ? +m[1].replace(/,/g, '') : null; };

  function entry(sid, r) {
    const uo = sid === 'usedOil';
    const name = uo ? r.unit : r.name;
    const status = r.status || (sid === 'battery' ? 'Registration Issued' : '');
    const state = fixState(r.state);
    return {
      sid, stream: S[sid].label, role: String(r.category || '').replace(/^Collection Agent1$/, 'Collection Agent (2)'), name, status, group: group(status),
      state, city: r.district || cityOf(r.address, r.state), gst: r.gst || '', date: r.date || r.received || '',
      dateLabel: r.dateLabel || (r.received ? 'Latest application' : sid === 'battery' ? 'Registered' : sid === 'usedOil' ? 'Applied' : ''),
      info: r.info || '', capacity: capOf(r.info), cid: r.cid || '', key: r.key, address: r.address || '',
    };
  }

  const cache = {};
  // all companies of one stream
  function latest(sid) {
    return cache['L' + sid] ||= getJson(`${dirOf(sid)}latest.json`).then((l) => (sid === 'usedOil' ? l.apps || [] : l.regs || []).map((r) => entry(sid, r)), () => []);
  }
  const allLatest = (sids = IDS) => Promise.all(sids.map(latest)).then((a) => a.flat());
  function index(sid) { return cache['I' + sid] ||= getJson(`${dirOf(sid)}index.json`).catch(() => ({ days: [] })); }

  // company changes of one stream on the tracked days in [from, to] (YYYY-MM-DD)
  async function changes(sid, from = '0000', to = '9999') {
    const idx = await index(sid);
    const days = idx.days.map((d) => d.date).filter((d) => d >= from && d <= to);
    const files = await Promise.all(days.map((d) => (cache[`C${sid}${d}`] ||= getJson(`${dirOf(sid)}changes/${d}.json`).catch(() => ({ changes: [] })))));
    const out = [];
    for (const f of files) for (const c of f.changes || []) {
      if (!c.key || /^(Dashboard|Summary)$/.test(c.section) || String(c.key).startsWith('METRIC|')) continue;
      const st = (w) => String(w || '').split(' | ')[0].replace(/^Status:\s*/, '');
      out.push({ sid, stream: S[sid].label, role: String(c.section || '').replace(/^Collection Agent1$/, 'Collection Agent (2)'), type: c.type, at: c.at, day: istDay(c.at),
        name: c.name, state: fixState(c.state), city: c.city || '', key: c.key, from: c.oldStatus || st(c.old), to: c.status || st(c.new) });
    }
    return out;
  }
  const allChanges = (from, to, sids = IDS) => Promise.all(sids.map((s) => changes(s, from, to))).then((a) => a.flat());
  async function firstTracked() { const all = await Promise.all(IDS.map(index)); return all.flatMap((i) => i.days.map((d) => d.date)).sort()[0] || ''; }

  // same company across portals: PAN (GST characters 3-12) when there is a GST number, else the name without legal-form words
  // '&' and 'and' are dropped too, so 'ENERGY & MOBILITY' and 'ENERGY MOBILITY' match
const nameKey = (n) => (window.GSTMatch ? GSTMatch.coreKey(n) : String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, '')).replace(/AND/g, '');
  const companyKey = (e) => (e.gst && e.gst.length === 15 ? 'PAN:' + e.gst.slice(2, 12) : 'NAME:' + nameKey(e.name));

  // watchlist: kept in this browser
  const WKEY = 'epr-watchlist';
  const watch = {
    list: () => { try { return JSON.parse(localStorage.getItem(WKEY)) || []; } catch { return []; } },
    has: (k) => watch.list().some((w) => w.k === k),
    toggle: (k, label) => { const l = watch.list(); const i = l.findIndex((w) => w.k === k); if (i >= 0) l.splice(i, 1); else l.push({ k, label, added: new Date().toISOString() }); localStorage.setItem(WKEY, JSON.stringify(l)); return i < 0; },
    remove: (k) => localStorage.setItem(WKEY, JSON.stringify(watch.list().filter((w) => w.k !== k))),
  };

  window.CompanyData = { IDS, latest, allLatest, changes, allChanges, index, firstTracked, group, GROUP_LABEL, ymd, istDay, companyKey, nameKey, cityOf, watch, getJson };
})();
