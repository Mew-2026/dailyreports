// When the portals are read automatically: every 30 minutes from 10:00 to 19:00 IST, and once
// late in the evening (23:30) so that changes after 19:00 are still dated the day they happened: 20 checks a day.
// No free timer fires at an exact minute (Vercel's start up to an hour late, GitHub's often not at all), so several of them,
// and every open page of the website, ask again and again; isDue() lets exactly one check through for each half hour.
// The page has the same times in mewepr/report.js (SLOT).
export const FIRST = 10 * 60, LAST = 19 * 60, EVERY = 30;       // minutes of the day, IST
export const LATE = 23 * 60 + 30, LATE_END = 23 * 60 + 56;      // the late check must be over before midnight
const IST = 330 * 60_000, MIN = 60_000, DAY = 86_400_000;
export const RETRY_MS = 10 * MIN;                               // a failed check is tried again after this, inside its half hour
export const MAX_WAIT_MS = 100_000;                             // a timer that comes this much too early waits for the time

// the half hour that is being served now (ms), or null outside working hours; the 19:00 one counts until 19:30
export function slotAt(now) {
  const day = Math.floor((now + IST) / DAY) * DAY - IST, m = (now - day) / MIN;
  if (m >= LATE && m < LATE_END) return day + LATE * MIN;
  return m < FIRST || m >= LAST + EVERY ? null : day + Math.floor(m / EVERY) * EVERY * MIN;
}
export function nextSlot(now) {
  const day = Math.floor((now + IST) / DAY) * DAY - IST, m = (now - day) / MIN;
  if (m < FIRST) return day + FIRST * MIN;
  const n = (Math.floor(m / EVERY) + 1) * EVERY;
  if (n <= LAST) return day + n * MIN;
  return m < LATE ? day + LATE * MIN : day + DAY + FIRST * MIN;
}
// live: the state of the last check (scripts/live-status.mjs). A check somebody started by hand in this half hour counts too.
export function isDue(now, live) {
  const slot = slotAt(now);
  if (slot == null || live?.state === 'running') return false;
  if (!live?.startedAt || Date.parse(live.startedAt) < slot) return true;
  return live.ok === false && now - Date.parse(live.finishedAt) >= RETRY_MS;
}
