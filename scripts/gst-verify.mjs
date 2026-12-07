// Finds GSTINs for companies that no list gives directly, and confirms them against official GST records using the
// public GST lookup of the CPCB Tyre portal's registration form (POST /getgstData -> legal name, status, PIN code).
//   1. company known by GST only in other states (CPCB portals or the GST e-invoice list) and by one PAN:
//      build the GSTIN for its own state from that PAN (registration number 1) and check it exists, is active and
//      has the same company name.
//   2. several different businesses with the same name in the company's state (GST e-invoice list): look each one
//      up and keep the one whose registered PIN code is the company's PIN code.
// Every answer is cached in public/data/gst-verified.json (a GSTIN is looked up only once; calls are paced) and the
// results are written there as match: { "<name>|<state code>[|<PIN>]": gstin } for the pages.
//
//   node scripts/gst-verify.mjs [maxCalls]      (default 1500)
//
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import '../public/gst-match.js';
import { loadRows } from './site-rows.mjs';
export { loadRows };

const G = globalThis.GSTMatch;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERIFIED_PATH = 'public/data/gst-verified.json';
const EINV_ZIP = path.join(ROOT, '.cache', 'gstingenirn.zip');       // saved by scripts/einvoice-gst.mjs
const TYRE = 'https://eprtyres.cpcb.gov.in';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';
const PACE_MS = 1500;
const MAX_SAME_NAME = 4;                           // look up at most this many same-name businesses per company
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : null);
const pinOf = (addr) => { const m = String(addr || '').match(/\b[1-9]\d{5}\b/g); return m ? m[m.length - 1] : ''; };
const build = (code, pan) => { const g14 = code + pan + '1Z'; return g14 + G.checkDigit(g14); };

// GST e-invoice list (full, all states) for the given core names: core -> [gstin, ...]
async function einvoiceByName(cores) {
  if (!existsSync(EINV_ZIP) || !cores.size) return new Map();
  const { unzipTexts, rowsOf } = await import('./einvoice-gst.mjs');
  const out = new Map();
  for (const text of unzipTexts(await readFile(EINV_ZIP))) for (const r of rowsOf(text)) {
    const k = G.coreKey(r.name);
    if (cores.has(k)) (out.get(k) || out.set(k, []).get(k)).push(r.gst);
  }
  return out;
}

// plans: [{ key, kind: 'pan' | 'pin', name, pin, gsts }] for companies still without a GST number
export async function plans(rows) {
  const J = async (p) => (await readJson(path.join(ROOT, 'public/data', p))) || {};
  const idx = G.unpack((await J('gst-index.json')).names), ev = G.unpack((await J('gst-einvoice.json')).names);
  const open = rows.filter((r) => !r.gst && !G.match(idx, r.name, r.state) && !G.match(ev, r.name, r.state)
    && G.coreKey(r.name).length >= 5 && G.stateCode(r.state).length === 1);
  const full = await einvoiceByName(new Set(open.map((r) => G.coreKey(r.name))));
  const out = new Map();
  for (const r of open) {
    const core = G.coreKey(r.name), code = G.stateCode(r.state)[0];
    const known = [...(idx[core] || []).map(([g]) => g), ...(full.get(core) || [])];
    const inState = [...new Set(known.filter((g) => g.slice(0, 2) === code))];
    const pin = pinOf(r.address);
    if (inState.length > 1) {                                        // same name, different businesses here
      const pans = new Set(inState.map((g) => g.slice(2, 12)));
      if (pans.size > 1 && pin && inState.length <= MAX_SAME_NAME) out.set(`${core}|${code}|${pin}`, { kind: 'pin', name: r.name, pin, gsts: inState });
    } else if (!inState.length) {                                    // known only in other states
      const pans = [...new Set(known.map((g) => g.slice(2, 12)))];
      if (pans.length === 1) out.set(`${core}|${code}`, { kind: 'pan', name: r.name, gsts: [build(code, pans[0])] });
    }
  }
  return [...out].map(([key, p]) => ({ key, ...p }));
}

async function session() {
  const res = await fetch(`${TYRE}/proregister`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) });
  const html = await res.text();
  const token = (html.match(/_token:\s*"([^"]+)"/) || [])[1];
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!token || !cookie) throw new Error('could not open the GST lookup session');
  return { token, cookie };
}
// -> {n: legal name, t: trade name, s: status, p: PIN} | 0 (no such GSTIN) | null (lookup failed, try again later)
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
    if (d?.gstin || d?.lgnm) return { n: d.lgnm || '', t: d.tradeNam || '', s: d.sts || '', p: String(d.pradr?.addr?.pncd || '') };
  } catch { }
  return null;
}

// which planned GSTIN each company gets, from the answers so far
function resolve(list, checked) {
  const match = {};
  for (const p of list) {
    const ok = p.gsts.filter((g) => { const r = checked[g]; return r && /active/i.test(r.s) && (p.kind === 'pin' ? r.p === p.pin : G.nameOk(p.name, r)); });
    if (ok.length === 1) match[p.key] = ok[0];
  }
  return match;
}

export async function verify({ maxCalls = 1500, log = console.log } = {}) {
  const file = path.join(ROOT, VERIFIED_PATH);
  const cache = (await readJson(file)) || { checked: {} };
  cache.note = 'GSTINs checked against official GST records (via the CPCB Tyre portal GST lookup). 0 = no such GSTIN. match = company name|state code[|PIN] -> confirmed GSTIN.';
  const list = await plans(await loadRows());
  // PIN-code plans need the PIN of GSTINs looked up before PINs were saved -> look those up again
  const need = (g, kind) => !(g in cache.checked) || (kind === 'pin' && cache.checked[g] && cache.checked[g].p === undefined);
  const todo = [...new Set([...list.filter((p) => p.kind === 'pan'), ...list.filter((p) => p.kind === 'pin')].flatMap((p) => p.gsts.filter((g) => need(g, p.kind))))];
  log(`GST verify: ${list.length} companies planned, ${todo.length} GSTIN(s) to check, up to ${maxCalls} this run`);
  let calls = 0, found = 0;
  const save = async () => { cache.match = resolve(list, cache.checked); cache.updatedAt = new Date().toISOString(); await writeFile(file, JSON.stringify(cache) + '\n'); };
  if (todo.length && maxCalls > 0) {
    let sess = await session(), fails = 0;
    for (const g of todo) {
      if (calls >= maxCalls) break;
      calls++;
      let r = null;
      try { r = await lookup(sess, g); } catch { }
      if (r === null) { if (++fails >= 5) { log('GST verify: lookup keeps failing - stopping for now'); break; } sess = await session().catch(() => sess); await sleep(PACE_MS * 3); continue; }
      fails = 0;
      cache.checked[g] = r;
      if (r) found++;
      if (calls % 50 === 0) { await save(); log(`GST verify: ${calls} checked, ${found} real, ${Object.keys(cache.match).length} companies matched`); }
      await sleep(PACE_MS);
    }
  }
  await save();
  log(`GST verify: ${calls} checked, ${found} real; ${Object.keys(cache.match).length} companies have a confirmed GSTIN`);
  return calls;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await verify({ maxCalls: process.argv[2] === undefined ? 1500 : +process.argv[2] });
