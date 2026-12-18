// POST /api/run - the website's "Check portal now" button.
// Runs in Vercel's Mumbai region (the CPCB portals block most foreign servers), fetches every EPR portal listed in
// scripts/streams.mjs, compares with the data in the GitHub repo and, if anything changed, commits the new data files in one
// commit -> Vercel redeploys the site.
// Needs the env var GITHUB_TOKEN (fine-grained token, this repo only, Contents: read and write).
import { STREAMS } from '../scripts/streams.mjs';

const REPO = process.env.GITHUB_REPO || 'Mew-2026/dailyreports';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const TOKEN = process.env.GITHUB_TOKEN || process.env.Git_hub_token || process.env.GIT_HUB_TOKEN;
const COOLDOWN_MS = 60_000;
const PORTALS = STREAMS;
let lastStart = 0;                                   // per instance; enough to stop accidental double clicks

const istStamp = (at) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(at));
const istDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
import { toJson } from '../scripts/stream-core.mjs';
import { buildGstIndex, GST_SOURCES, INDEX_PATH } from '../scripts/gst-index.mjs';
import { advance, historyText, checksPath, addToMonth } from '../scripts/history.mjs';
import { CHECKS_PATH, checkRecord, addCheck, logText } from '../scripts/check-log.mjs';
import { writeLive, readLive } from '../scripts/live-status.mjs';
import { isDue, nextSlot, MAX_WAIT_MS } from '../scripts/schedule.mjs';
import { saveCommit } from '../scripts/save-commit.mjs';
import { fetchNews, buildNewsUpdate, NEWS_DIR } from '../scripts/news.mjs';
const SUMMARIES_PATH = `${NEWS_DIR}/summaries.json`;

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

// a check that failed completely still leaves a record (nothing else is written)
async function recordFailure(rec) {
  const head = (await gh(`git/ref/heads/${BRANCH}`)).object.sha;
  const content = logText(addCheck(await repoFile(CHECKS_PATH, head), rec));
  const month = checksPath(rec.at), kept = addToMonth(await repoFile(month, head), rec);
  const tree = await gh('git/trees', { method: 'POST', body: { base_tree: (await gh(`git/commits/${head}`)).tree.sha, tree: [{ path: CHECKS_PATH, mode: '100644', type: 'blob', content }, { path: month, mode: '100644', type: 'blob', content: kept }] } });
  const commit = await gh('git/commits', { method: 'POST', body: { message: `Portal check failed ${istStamp(rec.at)} IST`, tree: tree.sha, parents: [head] } });
  await gh(`git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
}

async function checkNews(head) {
  const [fetched, posts, seen] = await Promise.all([fetchNews(), repoFile(`${NEWS_DIR}/posts.json`, head), repoFile(`${NEWS_DIR}/seen.json`, head)]);
  return buildNewsUpdate(fetched, { posts, seen });
}

async function checkPortal(p, head, source = 'manual') {
  const fetched = await p.mod.fetchCurrent();
  const day = istDay(new Date(fetched.at));
  const credits = p.id === 'credits';                                   // the transfer record exists for credits only
  const [latest, dayData, hist, idx, archive, ledger, cancelled] = await Promise.all([
    repoFile(`${p.dir}/latest.json`, head), repoFile(`${p.dir}/changes/${day}.json`, head),
    repoFile(`${p.dir}/cards-history.json`, head), repoFile(`${p.dir}/index.json`, head), credits ? null : repoFile(`${p.dir}/archive.json`, head),
    credits ? repoFile(`${p.dir}/ledger.json`, head) : null, credits ? repoFile(`${p.dir}/cancelled.json`, head) : null,
  ]);
  const r = p.mod.buildUpdate(fetched, { latest, dayData, hist, idx, archive, ledger, cancelled }, { source });
  // the complete record of every value (scripts/history.mjs); a problem here never holds back the day's data
  let history = null, historyError = '';
  if (r.files?.['latest.json']) try {
    const before = await repoFile(`${p.dir}/history.json`, head);
    if (!before) throw new Error('history.json could not be read');
    history = historyText(advance(before, latest, r.files['latest.json']));
  } catch (e) { historyError = e.message; }
  return { at: fetched.at, r, history, historyError };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // Vercel's scheduled run (vercel.json crons) calls with GET and a vercel-cron user agent; people use POST
  const cron = req.method === 'GET' && /vercel-cron/i.test(req.headers['user-agent'] || '');
  if (req.method !== 'POST' && !cron) return res.status(405).json({ ok: false, error: 'Use POST' });
  const origin = req.headers.origin;
  if (origin && ![req.headers.host, 'mewepr.vercel.app'].includes(new URL(origin).host)) return res.status(403).json({ ok: false, error: 'Not allowed' });
  if (!TOKEN) return res.status(500).json({ ok: false, error: 'GITHUB_TOKEN is not set in Vercel' });
  // who started it: Vercel's timer, GitHub's backup timer (curl), an open page at the half hour, or the button on the site
  const source = cron ? 'timer' : /^curl/i.test(req.headers['user-agent'] || '') ? 'backup' : /[?&]auto=1\b/.test(req.url || '') ? 'auto' : 'button';
  const manual = source === 'button';
  // automatic checks: one for every half hour of the working day (scripts/schedule.mjs), whoever asks first
  let waited = 0;
  if (!manual) {
    const early = nextSlot(Date.now()) - Date.now();
    if (cron && early <= MAX_WAIT_MS) { await new Promise((r) => setTimeout(r, early + 500)); waited = early; }
    const live = await readLive(gh).catch(() => undefined);
    if (live === undefined) return res.status(503).json({ ok: false, error: 'The last check could not be looked up' });
    if (!isDue(Date.now(), live)) return res.status(200).json({ ok: true, skipped: 'no check is due now' });
  }
  if (Date.now() - lastStart < COOLDOWN_MS) return res.status(429).json({ ok: false, error: 'A check just ran - try again in a minute' });
  // never two checks at once, and the button not again within a minute (the memory above is only this one server's)
  const now = await readLive(gh).catch(() => null);
  if (now?.state === 'running') return source === 'button' ? res.status(409).json({ ok: false, error: 'A check is running right now' }) : res.status(200).json({ ok: true, skipped: 'a check is running' });
  if (source === 'button' && now?.finishedAt && Date.now() - Date.parse(now.finishedAt) < COOLDOWN_MS) return res.status(429).json({ ok: false, error: 'A check just ran - try again in a minute' });
  lastStart = Date.now();
  const startedAt = new Date().toISOString();
  const portals = {}, found = {};
  // tell the website that a check is running, and at the end how it went; never holds up or breaks the check itself
  const begun = writeLive(gh, BRANCH, { state: 'running', startedAt, source }).catch((e) => console.warn('live status:', e.message));
  const finished = async (ok, published = false) => {
    await begun;
    await writeLive(gh, BRANCH, { state: 'done', startedAt, source, finishedAt: new Date().toISOString(), ok, published, found }).catch((e) => console.warn('live status:', e.message));
  };

  // two automatic starts in the same second: both have written the signal by now, only the one that stands goes on
  if (!manual) {
    await begun; await new Promise((r) => setTimeout(r, 2000));
    const live = await readLive(gh).catch(() => null);
    if (live?.state === 'running' && live.startedAt !== startedAt) return res.status(200).json({ ok: true, skipped: 'a check is running' });
  }

  try {
    const head = (await gh(`git/ref/heads/${BRANCH}`)).object.sha;
    const newsJob = checkNews(head).catch((e) => ({ error: e.message }));   // EPR updates blog, alongside the portals
    const results = await Promise.all(PORTALS.map((p) => checkPortal(p, head, manual ? 'manual' : 'scheduled').then((x) => ({ p, ...x }), (e) => ({ p, error: e.message }))));
    for (const x of results) if (x.error) portals[x.p.id] = { ok: false, error: x.error };
    if (results.every((x) => x.error)) throw new Error(results.map((x) => `${x.p.name}: ${x.error}`).join('; '));

    const tree = [];
    let changes = 0, checkedAt = '', publishedAt = '';
    for (const x of results) {
      if (x.error) { portals[x.p.id] = { ok: false, error: x.error }; continue; }
      portals[x.p.id] = { ok: true, changes: x.r.changes.length, warnings: [...x.r.warnings, ...(x.historyError ? [`full record not updated: ${x.historyError}`] : [])], published: !!x.r.files };
      if (x.history) tree.push({ path: `${x.p.dir}/history.json`, mode: '100644', type: 'blob', content: x.history });
      changes += x.r.changes.length;
      const day = Object.entries(x.r.files || {}).find(([f]) => f.startsWith('changes/'))?.[1];
      found[x.p.id] = x.r.changes.length + (day?.decreases || []).filter((d) => d.at === x.at).length;   // rises, falls and registrations
      if (x.at > checkedAt) checkedAt = x.at;
      if (x.r.files && x.at > publishedAt) publishedAt = x.at;
      if (x.r.files) for (const [rel, obj] of Object.entries(x.r.files)) tree.push({ path: `${x.p.dir}/${rel}`, mode: '100644', type: 'blob', content: toJson(obj) });
    }
    // GST sources changed -> rebuild the name -> GST index used by the other streams' pages
    const gstChanged = results.filter((x) => !x.error && GST_SOURCES.includes(x.p.id) && x.r.files?.['latest.json']);
    if (gstChanged.length) {
      try {
        const latests = {};
        await Promise.all(GST_SOURCES.map(async (id) => {
          const x = gstChanged.find((y) => y.p.id === id);
          latests[id] = x ? x.r.files['latest.json'] : await repoFile(`${PORTALS.find((p) => p.id === id).dir}/latest.json`, head);
        }));
        tree.push({ path: INDEX_PATH, mode: '100644', type: 'blob', content: `${JSON.stringify(buildGstIndex(latests))}
` });
      } catch (e) { portals.gstIndex = { ok: false, error: e.message }; }
    }
    const news = await newsJob;
    let newsAdded = 0;
    if (news.error) portals.news = { ok: false, error: news.error };
    else {
      newsAdded = news.added.length;
      portals.news = { ok: true, added: newsAdded, errors: news.errors };
      if (news.files) for (const [f, content] of Object.entries(news.files)) tree.push({ path: `${NEWS_DIR}/${f}`, mode: '100644', type: 'blob', content });
    }
    // key-points summaries of official notices that have none yet (PDF text, or OCR for scans: scripts/notice-summary.mjs).
    // Loaded only when a notice is waiting, and only with time to spare; whatever is left waits for the next hour.
    try {
      const postsNow = news.files ? JSON.parse(news.files['posts.json']).posts : (await repoFile(`${NEWS_DIR}/posts.json`, head))?.posts || [];
      const sums = (await repoFile(SUMMARIES_PATH, head)) || {};
      const pending = postsNow.some((p) => p.type === 'official' && (!sums[p.id] || (sums[p.id].error && (sums[p.id].tries || 0) < 3)));
      const left = 250_000 - waited - (Date.now() - lastStart);
      if (pending && left > 45_000) {
        const ns = await import('../scripts/notice-summary.mjs');
        const r = await ns.summarizePending(postsNow, sums, { budgetMs: Math.min(manual ? 30_000 : 120_000, left - 40_000), max: manual ? 2 : 6 });
        await ns.closeOcr();
        portals.summaries = { ok: true, done: r.done, left: r.left };
        if (r.done) tree.push({ path: SUMMARIES_PATH, mode: '100644', type: 'blob', content: `${JSON.stringify(sums)}\n` });
      }
    } catch (e) { portals.summaries = { ok: false, error: e.message }; }
    // Plastic processors' capacity (one request per processor): scheduled runs refresh the ones checked longest ago
    try {
      const left = 250_000 - waited - (Date.now() - lastStart);
      if (!manual && left > 70_000) {
        const pc = await import('../scripts/plastic-capacity.mjs');
        const px = results.find((x) => x.p.id === 'plastic' && !x.error);
        const regs = (px?.r.files?.['latest.json'] || (await repoFile('public/data/plastic/latest.json', head)))?.regs || [];
        const r = await pc.refreshCapacity(regs, await repoFile(pc.CAPACITY_PATH, head), { budgetMs: Math.min(45_000, left - 60_000) });
        portals.plasticCapacity = { ok: true, done: r.done, failed: r.failed, left: r.left };
        if (r.done) tree.push({ path: pc.CAPACITY_PATH, mode: '100644', type: 'blob', content: `${JSON.stringify(r.cap)}\n` });
      }
    } catch (e) { portals.plasticCapacity = { ok: false, error: e.message }; }
    const summary ={ ok: true, checkedAt, changes, newsAdded, portals };
    // every check is written down, also when nothing changed; "published" still means new data
    const published = tree.length > 0;
    try {
      const log = await repoFile(CHECKS_PATH, head);
      const rec = checkRecord({ at: checkedAt, source, portals, changes }), month = checksPath(checkedAt);
      tree.push({ path: CHECKS_PATH, mode: '100644', type: 'blob', content: logText(addCheck(log, rec)) });
      tree.push({ path: month, mode: '100644', type: 'blob', content: addToMonth(await repoFile(month, head), rec) });   // kept for good
    } catch (e) { portals.checkLog = { ok: false, error: e.message }; }        // never lose new data over the log
    if (!tree.length) { await finished(true); return res.status(200).json({ ...summary, published: false }); }

    // one commit with all changed files
    // big files (Plastic / E-Waste lists are several MB) go up as blobs first instead of inline tree content
    await Promise.all(tree.map(async (t) => {
      if (t.content.length < 900_000) return;
      t.sha = (await gh('git/blobs', { method: 'POST', body: { content: t.content, encoding: 'utf-8' } })).sha;
      delete t.content;
    }));
    const saved = await saveCommit(gh, BRANCH, { head, tree, message: `${published ? 'Portal data refresh' : 'Portal check, nothing new'} ${istStamp(checkedAt)} IST (${{ timer: 'scheduled, Vercel', backup: 'scheduled, GitHub', auto: 'scheduled', button: 'manual, from website' }[source]})${newsAdded ? `, ${newsAdded} new EPR update(s)` : ''}` });
    if (saved.conflict) {
      await finished(false);
      return res.status(409).json({ ok: false, error: 'The data was updated by another check at the same moment - try again' });
    }
    await finished(true, published);
    return res.status(200).json({ ...summary, published, publishedAt });
  } catch (e) {
    lastStart = 0;
    await finished(false);
    await recordFailure(checkRecord({ at: startedAt, source, portals, error: e.message })).catch(() => {});
    return res.status(502).json({ ok: false, error: e.message });
  }
}
