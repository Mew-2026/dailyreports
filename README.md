# CPCB EPR Tracker – Daily Changes (all public waste streams)

Tracks the public CPCB EPR dashboards and publishes a daily changes report per waste stream:
Used Oil (`index.html`), Battery, Tyre, ELV, Plastic and E-Waste (`stream.html?s=<id>`).
Non-ferrous metals has no public data (login only), so it is not tracked.

- `scripts/streams.mjs` – the list of streams. Each has a fetcher in `scripts/`:
  `tracker.mjs` (Used Oil), `battery.mjs`, `tyre.mjs`, `elv.mjs`, `plastic.mjs`, `ewaste.mjs`.
  All but Used Oil share `stream-core.mjs` (compare + which files change). Contact details are never stored.
- `scripts/update.mjs` – checks every stream and writes the changed JSON files to `public/data/` (Used Oil)
  and `public/data/<stream>/`.
- `api/run.mjs` – the site's "Check portal now" button (Vercel function, Mumbai region): checks every portal and
  commits any changes straight to GitHub.
- **Automatic checks: every 30 minutes, 10:00 to 19:00 IST, and once at 23:30 (`scripts/schedule.mjs`).** Open pages of mewepr.vercel.app,
  the Vercel crons and GitHub Actions all ask `/api/run`; it runs one check per half hour:
  - `.github/workflows/daily.yml` – GitHub Actions asks every 10 minutes (GitHub's servers can't reach the CPCB
    portals directly; the Vercel function in Mumbai can).
  - `vercel.json` crons – ask every 8 minutes in working hours and every 3-4 late in the evening; on the free plan each one starts up to an hour late.
- `public/` – static website (Daily Report, Registrations, Change Log), deployed by Vercel on every push.

Data files: `latest.json` (current state), `changes/YYYY-MM-DD.json` (changes found that day),
`cards-history.json` (card values per day), `index.json` (list of days).
