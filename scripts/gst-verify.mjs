// Verifies GSTINs built from a PAN (company known by GST in another state) against official GST records,
// using the public GST lookup of the CPCB Tyre portal's registration form (POST /getgstData -> legal name + status).
// Every answer is cached in public/data/gst-verified.json, so a GSTIN is looked up only once. Calls are paced.
//
//   node scripts/gst-verify.mjs [maxCalls]      (default 1500)
//
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import '../public/gst-match.js';
import { STREAMS } from './streams.mjs';

const G = globalThis.GSTMatch;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERIFIED_PATH = 'public/data/gst-verified.json';
const TYRE = 'https://eprtyres.cpcb.gov.in';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';
const PACE_MS = 1500;
const ENTITIES = ['1'];                            // number 2 never existed where number 1 did not (0 of 375 tried)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : null);

// rows (all streams) that have no portal GST and no name match, but whose name points to exactly one PAN
export function candidates(idx, rows) {
  const out = new Map();                           // gstin -> company name it is meant for
  for (const r of rows) {
    if (r.gst || G.match(idx, r.name, r.state)) continue;
    const base = G.fromPan(idx, r.name, r.state);  // ss + PAN + '1Z' + check
    if (!base) continue;
    for (const e of ENTITIES) { const g14 = base.slice(0, 12) + e + 'Z'; const g = g14 + G.checkDigit(g14); if (!out.has(g)) out.set(g, r.name); }
  }
  return out;
}

async function session() {
  const res = await fetch(`${TYRE}/proregister`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) });
  const html = await res.text();
  const token = (html.match(/_token:\s*"([^"]+)"/) || [])[1];
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!token || !cookie) throw new Error('could not open the GST lookup session');
  return { token, cookie };
}
// -> {n: legal name, t: trade name, s: status} | 0 (no such GSTIN) | null (lookup failed, try again later)
async function lookup(sess, gst) {
  const res = await fetch(`${TYRE}/getgstData`, {
    method: 'POST',
    headers: { 'User-Agent': UA, Cookie: sess.cookie, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: `${TYRE}/proregister` },
    body: new URLSearchParams({ _token: sess.token, gst_no: gst }), signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  if (/Invalid GSTIN|No records found/i.test(text)) return 0;
  try {
    const j = JSON.parse(text); const d = j.data?.data || j.data;
    if (d?.gstin || d?.lgnm) return { n: d.lgnm || '', t: d.tradeNam || '', s: d.sts || '' };
  } catch { }
  return null;
}

export async function loadRows() {
  const rows = [];
  for (const s of STREAMS.filter((x) => x.id !== 'credits')) {
    const l = await readJson(path.join(ROOT, s.dir, 'latest.json'));
    if (l?.regs) rows.push(...l.regs.map((r) => ({ name: r.name, state: r.state, gst: r.gst })));
    if (l?.apps) rows.push(...l.apps.map((a) => ({ name: a.unit, state: a.state, gst: a.gst })));
  }
  return rows;
}

export async function verify({ maxCalls = 1500, log = console.log } = {}) {
  const idx = (await readJson(path.join(ROOT, 'public/data/gst-index.json')))?.names || {};
  const file = path.join(ROOT, VERIFIED_PATH);
  const cache = (await readJson(file)) || { note: 'GSTINs checked against official GST records (via the CPCB Tyre portal GST lookup). 0 = no such GSTIN.', checked: {} };
  // registration number 1 first; number 2 only where number 1 does not exist
  const todo = [...candidates(idx, await loadRows()).keys()].filter((g) => !(g in cache.checked)).sort((a, b) => a[12].localeCompare(b[12]));
  log(`GST verify: ${todo.length} GSTIN(s) to check, up to ${maxCalls} this run`);
  if (!todo.length) return 0;
  let sess = await session(), calls = 0, found = 0, fails = 0;
  for (const g of todo) {
    if (calls >= maxCalls) break;
    const first = g.slice(0, 12) + '1Z'; if (g[12] !== '1' && cache.checked[first + G.checkDigit(first)]) continue;
    calls++;
    let r = null;
    try { r = await lookup(sess, g); } catch { }
    if (r === null) { if (++fails >= 5) { log('GST verify: lookup keeps failing - stopping for now'); break; } sess = await session().catch(() => sess); await sleep(PACE_MS * 3); continue; }
    fails = 0;
    cache.checked[g] = r;
    if (r) found++;
    if (calls % 50 === 0) { cache.updatedAt = new Date().toISOString(); await writeFile(file, JSON.stringify(cache) + '\n'); log(`GST verify: ${calls} checked, ${found} real`); }
    await sleep(PACE_MS);
  }
  cache.updatedAt = new Date().toISOString();
  await writeFile(file, JSON.stringify(cache) + '\n');
  log(`GST verify: ${calls} checked, ${found} real GSTIN(s) found`);
  return calls;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await verify({ maxCalls: +process.argv[2] || 1500 });
