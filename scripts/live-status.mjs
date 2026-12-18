// The "a portal check is running" signal read by the website (GET /api/live).
// It is kept in the commit message behind one git ref that is not a branch (refs/live/check), so writing it neither
// changes the site's files nor starts a deployment. A problem here must never stop a check: callers ignore errors.
//   { state: 'running', startedAt, source }
//   { state: 'done', startedAt, source, finishedAt, ok, published, found: { usedOil: 2, credits: 5, ... } }
export const LIVE_REF = 'live/check';
export const MAX_RUN_MS = 330_000;                    // the server stops a check after 300 s: later than this it died

export async function writeLive(gh, branch, status) {
  const head = (await gh(`git/ref/heads/${branch}`)).object.sha;
  const tree = (await gh(`git/commits/${head}`)).tree.sha;
  const sha = (await gh('git/commits', { method: 'POST', body: { message: JSON.stringify(status), tree, parents: [] } })).sha;
  try { await gh(`git/refs/${LIVE_REF}`, { method: 'PATCH', body: { sha, force: true } }); }
  catch (e) {
    if (e.status !== 422 && e.status !== 404) throw e;
    await gh('git/refs', { method: 'POST', body: { ref: `refs/${LIVE_REF}`, sha } });   // first time
  }
}

export async function readLive(gh, now = Date.now()) {
  const sha = (await gh(`git/ref/${LIVE_REF}`)).object.sha;
  const s = JSON.parse((await gh(`git/commits/${sha}`)).message);
  if (s.state === 'running' && now - Date.parse(s.startedAt) > MAX_RUN_MS) return { ...s, state: 'done', ok: false, published: false, found: {}, finishedAt: new Date(Date.parse(s.startedAt) + MAX_RUN_MS).toISOString() };
  return s;
}
