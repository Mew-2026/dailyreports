// GET /api/live - is a portal check running right now, and how did the last one end? (scripts/live-status.mjs)
// Shared by every open page: the answer is cached for a few seconds, so many visitors cost one GitHub read.
import { readLive } from '../scripts/live-status.mjs';

const REPO = process.env.GITHUB_REPO || 'Mew-2026/dailyreports';
const TOKEN = process.env.GITHUB_TOKEN || process.env.Git_hub_token || process.env.GIT_HUB_TOKEN;

async function gh(pathPart) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/${pathPart}`, {
    headers: { ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dailyreports-live' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ state: 'unknown' });
  let s;
  try { s = await readLive(gh); } catch { s = { state: 'unknown' }; }
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=6');
  return res.status(200).json({ ...s, now: new Date().toISOString() });
}
