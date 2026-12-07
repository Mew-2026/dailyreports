// Local run of the notice summaries: node scripts/summaries-local.mjs [max]  (updates public/data/news/summaries.json)
import { readFile, writeFile } from 'node:fs/promises';
import { summarizePending, closeOcr, SUMMARIES_PATH } from './notice-summary.mjs';

const posts = JSON.parse(await readFile('public/data/news/posts.json', 'utf8')).posts;
let summaries = {};
try { summaries = JSON.parse(await readFile(SUMMARIES_PATH, 'utf8')); } catch {}
const r = await summarizePending(posts, summaries, { budgetMs: 15 * 60_000, max: +(process.argv[2] || 200), log: console.log });
await closeOcr();
await writeFile(SUMMARIES_PATH, `${JSON.stringify(summaries)}\n`);
console.log(`done ${r.done}, left ${r.left}`);
