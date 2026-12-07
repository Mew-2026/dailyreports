// Report date list shared by the pages: the days this site tracked, newest first.
(function () {
  const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dmy = (iso) => iso.split('-').reverse().join('-');

  // options for the date select: the days this site tracked, newest first (index.json days [{date, count}])
  function options(trackedDays) {
    return trackedDays.map((d) => `<option value="${d.date}">${dmy(d.date)}${d.count ? ` (${d.count})` : ''}</option>`).join('');
  }
  // value of the select -> { from, to, single, label }
  function range(v) {
    const today = istToday();
    if (v === 'last30') return { from: addDays(today, -29), to: today, single: false, label: `last 30 days (${dmy(addDays(today, -29))} to ${dmy(today)})` };
    return { from: v, to: v, single: true, label: dmy(v) };
  }
  window.DayPick = { options, range, today: istToday, dmy };
})();
