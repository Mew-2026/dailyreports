// Hourly updater (office PC): fetch the portal, compare with public/data and write the changed files.
// Nothing is written when nothing changed (so nothing is committed or redeployed).
//
//   node scripts/update.mjs
//
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchCurrent, buildUpdate, istDay, toJson } from './tracker.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public', 'data');
const readJson = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : null);

async function main() {
  await mkdir(path.join(DATA, 'changes'), { recursive: true });
  const fetched = await fetchCurrent();
  const { cur } = fetched;
  console.log(`fetched: ${cur.cards.length} cards, ${cur.apps.length} applications, ${cur.certs.length} recycler certificate rows`);

  const day = istDay(new Date(fetched.at));
  const state = {
    latest: await readJson(path.join(DATA, 'latest.json')),
    dayData: await readJson(path.join(DATA, 'changes', `${day}.json`)),
    hist: await readJson(path.join(DATA, 'cards-history.json')),
    idx: await readJson(path.join(DATA, 'index.json')),
  };
  const r = buildUpdate(fetched, state, { source: process.argv[2] || 'hourly' });
  if (!r.files) { console.log(`no changes on ${day} - nothing to publish`); return; }

  for (const [rel, obj] of Object.entries(r.files)) await writeFile(path.join(DATA, rel), toJson(obj), 'utf8');
  console.log(r.baseline ? 'baseline saved' : `${r.changes.length} change(s) on ${day}`);
  if (r.warnings.length) console.warn('WARNING: ' + r.warnings.join('; '));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
