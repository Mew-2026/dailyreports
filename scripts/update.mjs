// Hourly updater (office PC): fetch both portals, compare with public/data and write the changed files.
//   streams are listed in scripts/streams.mjs (Used Oil -> public/data/*, others -> public/data/<stream>/*)
// Nothing is written for a portal that did not change (so nothing is committed or redeployed).
// Exit code 1 only when every portal failed; a single failure is reported as "FAILED <portal>: …".
//
//   node scripts/update.mjs [source]
//
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STREAMS } from './streams.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORTALS = STREAMS.map((s) => ({ name: s.name, mod: s.mod, dir: path.join(ROOT, s.dir) }));
const readJson = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : null);
const istDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
import { toJson } from './stream-core.mjs';
import { advance, historyText } from './history.mjs';
import { buildGstIndex, GST_SOURCES, INDEX_PATH } from './gst-index.mjs';
import { verify } from './gst-verify.mjs';
import { refreshEinvoice } from './einvoice-gst.mjs';

async function runPortal({ name, mod, dir }, source) {
  await mkdir(path.join(dir, 'changes'), { recursive: true });
  const fetched = await mod.fetchCurrent();
  const day = istDay(new Date(fetched.at));
  const state = {
    latest: await readJson(path.join(dir, 'latest.json')),
    dayData: await readJson(path.join(dir, 'changes', `${day}.json`)),
    hist: await readJson(path.join(dir, 'cards-history.json')),
    idx: await readJson(path.join(dir, 'index.json')),
    archive: await readJson(path.join(dir, 'archive.json')),
    ledger: await readJson(path.join(dir, 'ledger.json')),                // credits: every transfer movement
    cancelled: await readJson(path.join(dir, 'cancelled.json')),          // credits: every cancelled transfer
  };
  const r = mod.buildUpdate(fetched, state, { source });
  if (!r.files) { console.log(`${name}: no changes on ${day} - nothing to publish`); return 0; }
  for (const [rel, obj] of Object.entries(r.files)) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), toJson(obj), 'utf8'); }
  // the complete record of every value (scripts/history.mjs)
  const hf = path.join(dir, 'history.json'), before = await readJson(hf);
  if (before) await writeFile(hf, historyText(advance(before, state.latest, r.files['latest.json'])), 'utf8');
  else console.log(`${name}: WARNING history.json missing - run scripts/backfill-history.mjs`);
  console.log(`${name}: ${r.baseline ? 'baseline saved' : `${r.changes.length} change(s) on ${day}`}`);
  if (r.warnings.length) console.log(`${name}: WARNING ${r.warnings.join('; ')}`);
  return r.changes.length;
}

const source = process.argv[2] || 'hourly';
let total = 0, failed = 0;
for (const p of PORTALS) {
  try { total += await runPortal(p, source); }
  catch (e) { failed++; console.log(`FAILED ${p.name}: ${e.message.replace(/\s+/g, ' ').slice(0, 300)}`); }
}
// name -> GST index for the streams whose portals publish no GST (rewritten only when it changes)
if (!process.env.SKIP_GST) try {
  const latests = {};
  for (const id of GST_SOURCES) latests[id] = await readJson(path.join(ROOT, STREAMS.find((s) => s.id === id).dir, 'latest.json'));
  const out = `${JSON.stringify(buildGstIndex(latests))}
`;
  const f = path.join(ROOT, INDEX_PATH);
  if (!existsSync(f) || (await readFile(f, 'utf8')) !== out) { await writeFile(f, out, 'utf8'); console.log('GST index updated'); }
} catch (e) { console.log(`FAILED GST index: ${e.message}`); }
// confirm a few new PAN-built GSTINs against official GST records each hour (paced; answers are cached)
if (!process.env.SKIP_GST) try { await verify({ maxCalls: 40 }); } catch (e) { console.log(`FAILED GST verify: ${e.message}`); }
// GST e-invoice list: re-downloaded only when NIC publishes a new one; re-matched once a day
if (!process.env.SKIP_GST) try { await refreshEinvoice(); } catch (e) { console.log(`FAILED e-invoice GST list: ${e.message}`); }
console.log(`TOTAL ${total} change(s)`);
if (failed === PORTALS.length) process.exit(1);
