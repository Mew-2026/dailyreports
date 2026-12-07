// Hourly updater (office PC): fetch both portals, compare with public/data and write the changed files.
//   Used Oil EPR -> public/data/*          Battery EPR -> public/data/battery/*
// Nothing is written for a portal that did not change (so nothing is committed or redeployed).
// Exit code 1 only when every portal failed; a single failure is reported as "FAILED <portal>: …".
//
//   node scripts/update.mjs [source]
//
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as usedOil from './tracker.mjs';
import * as battery from './battery.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public', 'data');
const PORTALS = [
  { name: 'used oil', mod: usedOil, dir: DATA },
  { name: 'battery',  mod: battery, dir: path.join(DATA, 'battery') },
];
const readJson = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : null);
const istDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const toJson = (v) => JSON.stringify(v, null, 1) + '\n';

async function runPortal({ name, mod, dir }, source) {
  await mkdir(path.join(dir, 'changes'), { recursive: true });
  const fetched = await mod.fetchCurrent();
  const day = istDay(new Date(fetched.at));
  const state = {
    latest: await readJson(path.join(dir, 'latest.json')),
    dayData: await readJson(path.join(dir, 'changes', `${day}.json`)),
    hist: await readJson(path.join(dir, 'cards-history.json')),
    idx: await readJson(path.join(dir, 'index.json')),
  };
  const r = mod.buildUpdate(fetched, state, { source });
  if (!r.files) { console.log(`${name}: no changes on ${day} - nothing to publish`); return 0; }
  for (const [rel, obj] of Object.entries(r.files)) await writeFile(path.join(dir, rel), toJson(obj), 'utf8');
  console.log(`${name}: ${r.baseline ? 'baseline saved' : `${r.changes.length} change(s) on ${day}`}`);
  if (r.warnings.length) console.log(`${name}: WARNING ${r.warnings.join('; ')}`);
  return r.changes.length;
}

const source = process.argv[2] || 'hourly';
let total = 0, failed = 0;
for (const p of PORTALS) {
  try { total += await runPortal(p, source); }
  catch (e) { failed++; console.log(`FAILED ${p.name}: ${e.message}`); }
}
console.log(`TOTAL ${total} change(s)`);
if (failed === PORTALS.length) process.exit(1);
