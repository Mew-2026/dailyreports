// Report date list shared by the stream pages: "Last 30 days" + every day of the last 30 days (and older tracked days).
// A day's report = changes this site recorded that day (hourly tracking) + entries the portal itself dates to that day
// (applications received / submitted, certificates issued), so days before tracking began still have a report.
(function () {
  const CERT_DEFAULT = { battery: true, tyre: true };          // rows without a date label carry the certificate date
  const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const ymd = (d) => { const m = String(d || '').match(/^(\d{2})-(\d{2})-(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const dmy = (iso) => iso.split('-').reverse().join('-');

  // rows of latest.json that the portal dates -> [{ row, iso, ev: 'Received' | 'Certificate' }]
  function dated(rows, streamId) {
    const out = [];
    for (const r of rows || []) {
      let date = r.date, ev = '';
      if (r.dateLabel || streamId === 'usedOil') ev = 'Received';
      else if (CERT_DEFAULT[streamId]) ev = 'Certificate';
      if (!ymd(date) && r.received) { date = r.received; ev = 'Received'; }
      const iso = ymd(date);
      if (iso && ev) out.push({ row: r, iso, ev });
    }
    return out;
  }
  // options for the date select; trackedDays = index.json days [{date, count}]
  function options(trackedDays, datedList) {
    const today = istToday(), from = addDays(today, -29);
    const tracked = new Map(trackedDays.map((d) => [d.date, d.count || 0]));
    const perDay = {}; for (const x of datedList) if (x.iso >= from) perDay[x.iso] = (perDay[x.iso] || 0) + 1;
    const days = [];
    for (let d = today; d >= from; d = addDays(d, -1)) days.push(d);
    for (const d of tracked.keys()) if (d < from) days.push(d);
    const total30 = Object.values(perDay).reduce((a, b) => a + b, 0) + [...tracked].filter(([d]) => d >= from).reduce((a, [, n]) => a + n, 0);
    return `<option value="last30">Last 30 days (${total30})</option>` + days.map((d) => {
      const n = (tracked.get(d) || 0) + (perDay[d] || 0);
      return `<option value="${d}">${dmy(d)}${n ? ` (${n})` : ''}</option>`;
    }).join('');
  }
  // value of the select -> { from, to, single, label }
  function range(v) {
    const today = istToday();
    if (v === 'last30') return { from: addDays(today, -29), to: today, single: false, label: `last 30 days (${dmy(addDays(today, -29))} to ${dmy(today)})` };
    return { from: v, to: v, single: true, label: dmy(v) };
  }
  window.DayPick = { dated, options, range, today: istToday, dmy };
})();
