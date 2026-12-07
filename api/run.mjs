// POST /api/run - the website's "Check portal now" button.
// Runs in Vercel's Mumbai region (the CPCB portals block most foreign servers), fetches the Used Oil and Battery EPR
// portals, compares with the data in the GitHub repo and, if anything changed, commits the new data files in one
// commit -> Vercel redeploys the site.
// Needs the env var GITHUB_TOKEN (fine-grained token, this repo only, Contents: read and write).
import * as usedOil from '../scripts/tracker.mjs';
import * as battery from '../scripts/battery.mjs';

const REPO = process.env.GITHUB_REPO || 'Mew-2026/dailyreports';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const TOKEN = process.env.GITHUB_TOKEN || process.env.Git_hub_token || process.env.GIT_HUB_TOKEN;
const COOLDOWN_MS = 60_000;
const PORTALS = [
  { id: 'usedOil', name: 'Used Oil', mod: usedOil, dir: 'public/data' },
  { id: 'battery', name: 'Battery',  mod: battery, dir: 'public/data/battery' },
];
let lastStart = 0;                                   // per instance; enough to stop accidental double clicks

const istDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const toJson = (v) => JSON.stringify(v, null, 1) + '\n';

async function gh(pathPart, { method = 'GET', body, raw = false } = {}) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/${pathPart}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'dailyreports-run-button',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw && res.status === 404) return null;
  if (!res.ok) {
    const err = new Error(`GitHub ${method} ${pathPart.split('?')[0]}: HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return raw ? JSON.parse(await res.text()) : res.json();
}
const repoFile = (p, sha) => gh(`contents/${p}?ref=${sha}`, { raw: true });

async function checkPortal(p, head) {
  const fetched = await p.mod.fetchCurrent();
  const day = istDay(new Date(fetched.at));
  const [latest, dayData, hist, idx] = await Promise.all([
    repoFile(`${p.dir}/latest.json`, head), repoFile(`${p.dir}/changes/${day}.json`, head),
    repoFile(`${p.dir}/cards-history.json`, head), repoFile(`${p.dir}/index.json`, head),
  ]);
  const r = p.mod.buildUpdate(fetched, { latest, dayData, hist, idx }, { source: 'manual' });
  return { at: fetched.at, r };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST' });
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) return res.status(403).json({ ok: false, error: 'Not allowed' });
  if (!TOKEN) return res.status(500).json({ ok: false, error: 'GITHUB_TOKEN is not set in Vercel' });
  if (Date.now() - lastStart < COOLDOWN_MS) return res.status(429).json({ ok: false, error: 'A check just ran - try again in a minute' });
  lastStart = Date.now();

  try {
    const head = (await gh(`git/ref/heads/${BRANCH}`)).object.sha;
    const results = await Promise.all(PORTALS.map((p) => checkPortal(p, head).then((x) => ({ p, ...x }), (e) => ({ p, error: e.message }))));
    if (results.every((x) => x.error)) throw new Error(results.map((x) => `${x.p.name}: ${x.error}`).join('; '));

    const portals = {};
    const tree = [];
    let changes = 0, checkedAt = '', publishedAt = '';
    for (const x of results) {
      if (x.error) { portals[x.p.id] = { ok: false, error: x.error }; continue; }
      portals[x.p.id] = { ok: true, changes: x.r.changes.length, warnings: x.r.warnings, published: !!x.r.files };
      changes += x.r.changes.length;
      if (x.at > checkedAt) checkedAt = x.at;
      if (x.r.files && x.at > publishedAt) publishedAt = x.at;
      if (x.r.files) for (const [rel, obj] of Object.entries(x.r.files)) tree.push({ path: `${x.p.dir}/${rel}`, mode: '100644', type: 'blob', content: toJson(obj) });
    }
    const summary = { ok: true, checkedAt, changes, portals };
    if (!tree.length) return res.status(200).json({ ...summary, published: false });

    // one commit with all changed files
    const baseTree = (await gh(`git/commits/${head}`)).tree.sha;
    const newTree = await gh('git/trees', { method: 'POST', body: { base_tree: baseTree, tree } });
    const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(checkedAt));
    const commit = await gh('git/commits', {
      method: 'POST',
      body: { message: `Portal data refresh ${stamp} IST (manual, from website)`, tree: newTree.sha, parents: [head] },
    });
    try {
      await gh(`git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
    } catch (e) {
      if (e.status === 422) return res.status(409).json({ ok: false, error: 'The data was updated by another check at the same moment - try again' });
      throw e;
    }
    return res.status(200).json({ ...summary, published: true, publishedAt });
  } catch (e) {
    lastStart = 0;
    return res.status(502).json({ ok: false, error: e.message });
  }
}
