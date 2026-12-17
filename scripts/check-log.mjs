// The record of every portal check (public/data/checks.json), including quiet and failed ones, newest first.
// A check the server never started, or killed half way, cannot write itself down: it shows as a gap between records.
export const CHECKS_PATH = 'public/data/checks.json';
const KEEP_MS = 14 * 86_400_000;
const cut = (t) => String(t).slice(0, 160);

// portals: the per-portal results of api/run.mjs ({ ok, changes, warnings, error })
export function checkRecord({ at, source, portals = {}, changes = 0, error = '' }) {
  const errors = {}, warnings = {};
  for (const [id, p] of Object.entries(portals)) {
    if (p.ok === false) errors[id] = cut(p.error || 'failed');
    else if (p.warnings?.length) warnings[id] = p.warnings.map(cut);
  }
  return { at, source, ok: !error, changes, ...(error ? { error: cut(error) } : {}),
    ...(Object.keys(errors).length ? { errors } : {}), ...(Object.keys(warnings).length ? { warnings } : {}) };
}

export function addCheck(log, rec) {
  const from = new Date(Date.parse(rec.at) - KEEP_MS).toISOString();
  return { checks: [rec, ...(log?.checks || []).filter((c) => c.at >= from && c.at !== rec.at)].sort((a, b) => b.at.localeCompare(a.at)) };
}
export const logText = (log) => `{"checks":[\n${log.checks.map((c) => JSON.stringify(c)).join(',\n')}\n]}\n`;
