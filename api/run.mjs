// POST /api/run - the website's "Check portal now" button.
// Runs in Vercel's Mumbai region (the portal blocks most foreign servers), fetches the portal, compares with the
// data in the GitHub repo and, if anything changed, commits the new data files -> Vercel redeploys the site.
// Needs the env var GITHUB_TOKEN (fine-grained token, this repo only, Contents: read and write).
import { fetchCurrent, buildUpdate, istDay, toJson } from '../scripts/tracker.mjs';

const REPO = process.env.GITHUB_REPO || 'Mew-2026/dailyreports';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const TOKEN = process.env.GITHUB_TOKEN || process.env.Git_hub_token || process.env.GIT_HUB_TOKEN;
const COOLDOWN_MS = 60_000;
let lastStart = 0;                                   // per instance; enough to stop accidental double clicks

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
const dataFile = (rel, sha) => gh(`contents/public/data/${rel}?ref=${sha}`, { raw: true });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST' });
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) return res.status(403).json({ ok: false, error: 'Not allowed' });
  if (!TOKEN) return res.status(500).json({ ok: false, error: 'GITHUB_TOKEN is not set in Vercel' });
  if (Date.now() - lastStart < COOLDOWN_MS) return res.status(429).json({ ok: false, error: 'A check just ran - try again in a minute' });
  lastStart = Date.now();

  try {
    const fetched = await fetchCurrent();
    const day = istDay(new Date(fetched.at));

    const head = (await gh(`git/ref/heads/${BRANCH}`)).object.sha;
    const [latest, dayData, hist, idx] = await Promise.all([
      dataFile('latest.json', head), dataFile(`changes/${day}.json`, head),
      dataFile('cards-history.json', head), dataFile('index.json', head),
    ]);
    const r = buildUpdate(fetched, { latest, dayData, hist, idx }, { source: 'manual' });
    const summary = { ok: true, checkedAt: fetched.at, changes: r.changes.length, warnings: r.warnings, baseline: r.baseline };
    if (!r.files) return res.status(200).json({ ...summary, published: false });

    // one commit with all changed files
    const baseTree = (await gh(`git/commits/${head}`)).tree.sha;
    const tree = await gh('git/trees', {
      method: 'POST',
      body: { base_tree: baseTree, tree: Object.entries(r.files).map(([rel, obj]) => ({ path: `public/data/${rel}`, mode: '100644', type: 'blob', content: toJson(obj) })) },
    });
    const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(fetched.at));
    const commit = await gh('git/commits', {
      method: 'POST',
      body: { message: `Portal data refresh ${stamp} IST (manual, from website)`, tree: tree.sha, parents: [head] },
    });
    try {
      await gh(`git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
    } catch (e) {
      if (e.status === 422) return res.status(409).json({ ok: false, error: 'The data was updated by another check at the same moment - try again' });
      throw e;
    }
    return res.status(200).json({ ...summary, published: true });
  } catch (e) {
    lastStart = 0;
    return res.status(502).json({ ok: false, error: e.message });
  }
}
