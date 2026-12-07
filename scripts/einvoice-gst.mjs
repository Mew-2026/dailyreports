// GSTINs from the GST e-invoice portal's public "List of GSTINs generating IRN" (GSTN / NIC):
//   https://einvoice1.gst.gov.in/Others/GSTINsGeneratingIRN -> Documents/gstingenirn.zip (~23 MB, CSVs:
//   state_code,state_name,GSTIN,legal/trade name ; ~1.2 million rows, refreshed by NIC every few months).
// Only names that also appear on this site's portals are kept, in public/data/gst-einvoice.json
// ({ listDate, names: { coreName: [[gstin, exactName], ...] } }), which the pages use like the other name index.
//
//   node scripts/einvoice-gst.mjs [--force]     (downloads only when the list on the portal changed)
//
import zlib from 'node:zlib';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import '../public/gst-match.js';
import { loadRows } from './site-rows.mjs';
import { cleanGst } from './stream-core.mjs';

const G = globalThis.GSTMatch;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EINV_PATH = 'public/data/gst-einvoice.json';
const ZIP_URL = 'https://einvoice1.gst.gov.in/Documents/gstingenirn.zip';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';
const readJson = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : null);

// CSV texts inside a zip (stored or deflated entries), read from the central directory
export function unzipTexts(b) {
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('not a zip file');
  let p = b.readUInt32LE(end + 16);
  const out = [];
  while (b.readUInt32LE(p) === 0x02014b50) {
    const method = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lho = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nl).toString();
    p += 46 + nl + xl + cl;
    if (!/\.csv$/i.test(name)) continue;
    const start = lho + 30 + b.readUInt16LE(lho + 26) + b.readUInt16LE(lho + 28);
    const data = b.subarray(start, start + size);
    out.push((method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8').replace(/^﻿/, ''));
  }
  return out;
}
// "1,JAMMU AND KASHMIR,01AAAAG5588Q1ZA,GUJARAT CO OPERATIVE ..." (name may contain commas / quotes)
export function* rowsOf(text) {
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*\d+\s*,[^,]*,\s*([0-9A-Z]{15})\s*,(.*)$/i);
    if (!m) continue;
    const gst = cleanGst(m[1]);
    if (gst) yield { gst, name: m[2].trim().replace(/^"|"$/g, '').replace(/""/g, '"') };
  }
}

export async function refreshEinvoice({ force = false, log = console.log, zipFile = null } = {}) {
  const file = path.join(ROOT, EINV_PATH);
  const prev = await readJson(file);
  // the zip is kept on this PC (.cache/, not published) so new site companies can be matched daily without re-downloading
  const cacheZip = path.join(ROOT, '.cache', 'gstingenirn.zip');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  let buf, listDate;
  if (zipFile) { buf = await readFile(zipFile); listDate = prev?.listDate || ''; }
  else {
    const head = await fetch(ZIP_URL, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) });
    listDate = head.headers.get('last-modified') || '';
    const same = prev && listDate && prev.listDate === listDate && existsSync(cacheZip);
    if (!force && same && prev.builtOn === today) { log('e-invoice GST list: unchanged'); return false; }
    if (same && !force) buf = await readFile(cacheZip);              // same list, new day: re-match from the saved copy
    else {
      const res = await fetch(ZIP_URL, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(600_000) });
      if (!res.ok) throw new Error(`download HTTP ${res.status}`);
      buf = Buffer.from(await res.arrayBuffer());
      await mkdir(path.dirname(cacheZip), { recursive: true });
      await writeFile(cacheZip, buf);
    }
  }
  // keep only names that companies on this site have
  // name -> state codes its companies are in ('*' = state unknown), so only GSTINs of those states are kept
  const wanted = new Map();
  for (const r of await loadRows()) {
    if (r.gst) continue;                                      // portal already gives this company's GST
    const k = G.coreKey(r.name);
    if (k.length < 5) continue;
    const codes = G.stateCode(r.state);
    const set = wanted.get(k) || wanted.set(k, new Set()).get(k);
    for (const c of codes.length ? codes : ['*']) set.add(c);
  }
  const records = [];
  let total = 0;
  for (const text of unzipTexts(buf)) for (const r of rowsOf(text)) {
    total++;
    const set = wanted.get(G.coreKey(r.name));
    if (set && (set.has('*') || set.has(r.gst.slice(0, 2)))) records.push(r);
  }
  if (total < 100_000) throw new Error(`only ${total} rows read - list format changed?`);
  const names = G.buildIndex(records);
  await writeFile(file, JSON.stringify({ source: 'GST e-invoice portal: List of GSTINs generating IRN', listDate, builtOn: today, rows: total, count: Object.keys(names).length, names: G.pack(names) }) + '\n');
  log(`e-invoice GST list: ${total} rows read, ${Object.keys(names).length} site names found`);
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const zip = process.argv.find((a) => a.endsWith('.zip'));
  await refreshEinvoice({ force: process.argv.includes('--force'), zipFile: zip || null });
}
