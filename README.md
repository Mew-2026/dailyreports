# CPCB Used Oil EPR – Daily Changes

Tracks the public [CPCB Used Oil EPR national dashboard](https://eprusedoil.cpcb.gov.in/national-dashboard)
and publishes a daily changes report.

- `scripts/update.mjs` – opens a public portal session, pulls every dashboard card, all application lists
  (Producer, Recycler, Collection Agent, Used Oil Importer, Collection Agent1) and the recycler certificate table,
  compares with the previous run and writes JSON to `public/data/`.
- `.github/workflows/daily.yml` – runs the script every day at 09:00 IST and commits the new data.
  Run it by hand from the **Actions** tab → *Daily portal refresh* → *Run workflow*.
- `public/` – static website (Daily Report, Applications, Change Log), deployed by Vercel on every push.

Data files: `latest.json` (current state), `changes/YYYY-MM-DD.json` (changes found that day),
`cards-history.json` (card values per day), `index.json` (list of days).
