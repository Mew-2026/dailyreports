// Every company row on the site (all streams) as { name, state, gst, address } - used by the GST scripts.
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STREAMS } from './streams.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : null);

export async function loadRows() {
  const rows = [];
  for (const s of STREAMS.filter((x) => x.id !== 'credits')) {
    const l = await readJson(path.join(ROOT, s.dir, 'latest.json'));
    if (l?.regs) rows.push(...l.regs.map((r) => ({ name: r.name, state: r.state, gst: r.gst, address: r.address })));
    if (l?.apps) rows.push(...l.apps.map((a) => ({ name: a.unit, state: a.state, gst: a.gst, address: a.address })));
  }
  return rows;
}
