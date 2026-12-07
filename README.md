# CPCB EPR Tracker – Daily Changes (Used Oil + Battery)

Tracks the public [CPCB Used Oil EPR national dashboard](https://eprusedoil.cpcb.gov.in/national-dashboard)
and publishes a daily changes report.

- `scripts/update.mjs` – opens a public portal session, pulls every dashboard card, all application lists
  (Producer, Recycler, Collection Agent, Used Oil Importer, Collection Agent1) and the recycler certificate table,
  compares with the previous run and writes JSON to `public/data/`.
- The office PC runs the script **every hour** (Windows task *CPCB Used Oil - Daily Refresh* → `DailyRefresh.ps1`)
  and pushes `public/data` only when something changed (plus the first check of each day).
  The portal blocks GitHub's servers, so `.github/workflows/daily.yml` is only a manual fallback.
- `public/` – static website (Daily Report, Applications, Change Log), deployed by Vercel on every push.

Data files: `latest.json` (current state), `changes/YYYY-MM-DD.json` (changes found that day),
`cards-history.json` (card values per day), `index.json` (list of days).
