// Rebuilds every history.json (scripts/history.mjs) from all versions of latest.json in git, then checks it:
// the record must give back every row of every version exactly.   node scripts/backfill-history.mjs [stream ...]
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { STREAMS } from './streams.mjs';
import { advance, rowsOf, valueAt, historyText } from './history.mjs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1e9 });
const only = process.argv.slice(2);
for (const s of STREAMS.filter((x) => !only.length || only.includes(x.id))) {
  const f = `${s.dir}/latest.json`, commits = git('log', '--reverse', '--format=%H', '--', f).trim().split('\n');
  let H = null, prev = null, n = 0, bad = 0, checked = 0;
  const step = [], still = new Map();
  for (const c of commits) {
    let cur; try { cur = JSON.parse(git('show', `${c}:${f}`)); } catch { continue; }
    if (prev && cur.updatedAt <= prev.updatedAt) { if (cur.updatedAt === prev.updatedAt) prev = cur; continue; }   // same check edited by hand, or a revert
    const size = H ? Object.values(H.rows).reduce((t, r) => t + r.h.length, 0) : 0;
    H = advance(H, prev, cur); n++;
    const add = Object.values(H.rows).reduce((t, r) => t + r.h.length, 0) - size;
    step.push([add, cur.updatedAt, c.slice(0, 7)]);
    for (const r of rowsOf(cur).rows) {                                  // give-back test
      const rec = H.rows[r.key]; checked++;
      if (!rec) {                                                        // no events: it must look the same in every version
        const now = [r.f.stage, r.f.value].map((x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x)).join('|');
        if (still.has(r.key) && still.get(r.key) !== now && ++bad < 4) console.log('  CHANGED WITHOUT AN EVENT', cur.updatedAt, r.key, still.get(r.key), now);
        still.set(r.key, now); continue;
      }
      const v = valueAt(rec, cur.updatedAt);
      for (const k of ['value', 'avail', 'stage', 'generated', 'transferred', 'available']) if ((v?.[k] ?? null) !== (r.f[k] ?? null)) { bad++; if (bad < 4) console.log('  MISMATCH', cur.updatedAt, r.key, k, v?.[k], r.f[k]); }
    }
    prev = cur;
  }
  const text = historyText(H);
  writeFileSync(`${s.dir}/history.json`, text);
  console.log(`${s.name}: ${n} checks, ${Object.keys(H.rows).length} companies' rows with events, ${Object.keys(H.metrics).length} figures, ${(text.length / 1e3).toFixed(0)} KB, gaps ${(H.gaps || []).length}, give-back ${checked} compared, ${bad} wrong`);
  console.log('  biggest steps', JSON.stringify(step.sort((a, b) => b[0] - a[0]).slice(0, 5)), '\n  from', JSON.stringify(H.from));
}
