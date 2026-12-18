// The complete record: every value of every company and every dashboard figure, with the check that saw it.
//   <stream folder>/history.json
//     upTo      updatedAt of the last latest.json that was added
//     from      section -> first check that read it. A row of latest.json that is not under rows was already on the
//               portal at that check and has not changed since.
//     rows      key -> { s: section, n: name, st: state, c: city, i: item, h: [[at, {field: value}], ...] }
//               first entry = all fields, later entries = only the fields that changed; null = not on the portal list.
//               A third element 'p' marks the same figure stored with more decimals, which is not a change.
//     metrics   dashboard figure -> [[at, value], ...]
//     gaps      [from, to] when a check could not be added (scripts/backfill-history.mjs repairs it from git)
// Nothing is ever deleted from it. Kept up by api/run.mjs and scripts/update.mjs; rebuilt by backfill-history.mjs.

const put = (o, k, v) => { if (v != null && v !== '') o[k] = v; };
const fieldsOf = (o) => { const f = {}; for (const [k, v] of Object.entries(o)) put(f, k, v); return f; };

// any stream's latest.json -> one list of rows + dashboard figures
export function rowsOf(latest) {
  const rows = [], metrics = {};
  for (const r of latest.rows || []) rows.push({ key: r.key, s: r.section, n: r.name, st: r.state, c: r.city, i: r.item, f: fieldsOf({ value: r.value, avail: r.avail }) });
  for (const r of latest.uoTargets || []) rows.push({ key: r.key, s: 'usedOilQualifying', n: r.name, st: r.state, i: `Used oil FY ${r.fy}`, f: fieldsOf({ target: r.target, qual: r.qual, adj: r.adj }) });
  for (const [k, v] of Object.entries(latest.rows ? latest.national || {} : {})) metrics[`National credits procured|${k}`] = v;
  for (const r of latest.regs || []) rows.push({ key: r.key, s: r.category, n: r.name, st: r.state, c: r.district, f: fieldsOf({ stage: r.status, date: r.date, received: r.received, info: r.info, name: r.name, address: r.address, state: r.state, district: r.district, gst: r.gst }) });
  for (const m of latest.metrics || []) metrics[`${m.table}|${m.row}|${m.col}`] = m.value ?? m.display;
  for (const r of latest.apps || []) rows.push({ key: r.key, s: r.category, n: r.unit, st: r.state, c: r.district, f: fieldsOf({ stage: r.status, date: r.date, name: r.unit, address: r.address, state: r.state, district: r.district, gst: r.gst }) });
  // early files keyed certificates by a person's user name: use the address, as the tracker does now
  for (const r of latest.certs || []) rows.push({ key: `CERT|${String(r.company).toUpperCase()}|${String(r.address).toUpperCase()}`, s: 'Recycler Certificates', n: r.company, st: r.state, c: r.district, f: fieldsOf({ generated: r.generated, transferred: r.transferred, available: r.available }) });
  for (const m of latest.cards || []) metrics[`${m.tab}|${m.card}`] = m.value ?? m.display;
  // the same key twice: numbered in a fixed order, so a reordered portal list is not a change
  const by = new Map();
  for (const r of rows) (by.get(r.key) || by.set(r.key, []).get(r.key)).push(r);
  for (const g of by.values()) if (g.length > 1) g.map((r) => [JSON.stringify(r.f), r]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).forEach(([, r], i) => { if (i) r.key += `#${i + 1}`; });
  return { rows, metrics };
}

const ENRICHED = new Set(['gst', 'district', 'received', 'state', 'address']);   // filled in by us or the portal later: the first value is not a change
const head = (r) => fieldsOf({ s: r.s, n: r.n, st: r.st, c: r.c, i: r.i });

// adds one check: prev / cur = latest.json before and after it. Returns the new record (the old one is not touched).
export function advance(before, prev, cur) {
  const at = cur.updatedAt, now = rowsOf(cur);
  const H = before ? structuredClone(before) : { upTo: null, from: {}, rows: {}, metrics: {} };
  if (before && (!prev || prev.updatedAt !== before.upTo)) (H.gaps ??= []).push([before.upTo, prev?.updatedAt || at]);
  H.upTo = at;
  const was = prev ? rowsOf(prev) : { rows: [], metrics: {} };
  const pm = new Map(was.rows.map((r) => [r.key, r])), cm = new Map(now.rows.map((r) => [r.key, r]));
  const known = {};                                                      // section -> fields the previous file held
  for (const r of was.rows) { const k = (known[r.s] ??= new Set()); for (const f in r.f) k.add(f); }
  for (const s of Object.keys(known)) H.from[s] ??= prev.updatedAt;
  for (const r of now.rows) H.from[r.s] ??= at;
  const finer = !!cur.rows && prev?.precision !== 6 && cur.precision === 6;
  const open = (r) => (H.rows[r.key] ??= { ...head(r), h: [[H.from[r.s], r.f]] });
  for (const r of now.rows) {
    const p = pm.get(r.key), rec = H.rows[r.key];
    if (!known[r.s] && !rec) continue;                                   // first time this section is read
    if (!p) {                                                            // new, or back on the list
      if (rec) { Object.assign(rec, head(r)); rec.h.push([at, r.f]); } else H.rows[r.key] = { ...head(r), h: [[at, r.f]] };
      continue;
    }
    const d = {};
    for (const f of new Set([...Object.keys(p.f), ...Object.keys(r.f)])) {
      if (p.f[f] === r.f[f] || !known[r.s].has(f)) continue;
      if (ENRICHED.has(f) && (p.f[f] == null || r.f[f] == null)) continue;
      d[f] = r.f[f] ?? null;
    }
    if (!Object.keys(d).length) continue;
    const same = finer && /^battery/.test(r.s) && Object.entries(d).every(([f, v]) => Math.abs(v - (p.f[f] ?? 0)) <= 0.000501);
    if (same && !rec) continue;                                          // nothing happened: the finer figure simply stands for the old one
    Object.assign(open(p), head(r)).h.push(same ? [at, d, 'p'] : [at, d]);
  }
  for (const p of was.rows) if (!cm.has(p.key)) open(p).h.push([at, null]);
  for (const [k, v] of Object.entries(now.metrics)) {
    const m = (H.metrics[k] ??= []);
    if (!m.length || m[m.length - 1][1] !== v) m.push([at, v]);
  }
  for (const k of Object.keys(was.metrics)) if (!(k in now.metrics) && H.metrics[k]?.at(-1)[1] !== null) (H.metrics[k] ??= []).push([at, null]);
  return H;
}

// the fields of one row as they stood at a moment; undefined = before it was first seen, null = not on the list
export function valueAt(rec, iso) {
  let v;
  for (const [at, f] of rec.h) { if (at > iso) break; v = f === null ? null : { ...(v || {}), ...f }; }
  return v;
}

// one line per company, so git stores each check as a small diff
export function historyText(H) {
  const map = (o) => `{\n${Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}`;
  return `{"upTo":${JSON.stringify(H.upTo)},"gaps":${JSON.stringify(H.gaps || [])},"from":${JSON.stringify(H.from)},\n"metrics":${map(H.metrics)},\n"rows":${map(H.rows)}}\n`;
}

// ---------- every portal check, kept for good (checks.json holds only the last 14 days) ----------
export const checksPath = (at) => `public/data/checks/${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(at)).slice(0, 7)}.json`;
export const addToMonth = (file, rec) => `{"checks":[\n${[rec, ...(file?.checks || []).filter((c) => c.at !== rec.at)].sort((a, b) => b.at.localeCompare(a.at)).map((c) => JSON.stringify(c)).join(',\n')}\n]}\n`;
