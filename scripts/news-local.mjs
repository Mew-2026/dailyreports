// Local run of the EPR updates collector: node scripts/news-local.mjs  (writes public/data/news/)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fetchNews, buildNewsUpdate, NEWS_DIR } from './news.mjs';

const read = async (f) => { try { return JSON.parse(await readFile(`${NEWS_DIR}/${f}`, 'utf8')); } catch { return null; } };
const fetched = await fetchNews();
const r = buildNewsUpdate(fetched, { posts: await read('posts.json'), seen: await read('seen.json') });
console.log('official:', fetched.official.portals.map((p) => `${p.name} ${p.docs ? p.docs.length : 'ERR'}`).join(', '));
console.log('news items fetched:', fetched.news.items.length, '| new posts:', r.added.length, '| errors:', r.errors);
if (r.files) {
  await mkdir(NEWS_DIR, { recursive: true });
  for (const [f, c] of Object.entries(r.files)) await writeFile(`${NEWS_DIR}/${f}`, c);
  console.log('written', Object.keys(r.files).join(', '));
}
