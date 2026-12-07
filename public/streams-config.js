// Waste streams shown on the site. Used Oil has its own page (index.html); every other stream uses stream.html?s=<id>.
// categories: list sections (as written by the tracker) with a label, icon and colour group (pro/re/ca/im/ca1).
// summary: optional dashboard table whose rows are the categories -> big number + small numbers on the stat cards.
window.STREAMS = {
  usedOil: { label: 'Used Oil', icon: 'ti-droplet', href: './' },
  battery: {
    label: 'Battery', icon: 'ti-battery-charging', href: 'stream.html?s=battery', dir: 'data/battery/',
    portal: 'https://eprbattery.cpcb.gov.in/user/nationaldashboard', portalName: 'CPCB Battery EPR national dashboard',
    categories: [
      { section: 'Producer', label: 'Producers', icon: 'ti-building-factory', g: 'pro' },
      { section: 'Recycler', label: 'Recyclers', icon: 'ti-recycle', g: 're' },
      { section: 'Refurbisher', label: 'Refurbishers', icon: 'ti-tool', g: 'ca' },
    ],
    summary: { table: 'Application Status', main: 'Registration Issued', mainLabel: 'registration issued', sub: ['In-Process', 'Incomplete'] },
  },
  tyre: {
    label: 'Tyre', icon: 'ti-wheel', href: 'stream.html?s=tyre', dir: 'data/tyre/',
    portal: 'https://eprtyres.cpcb.gov.in/user/nationalDashboard', portalName: 'CPCB Waste Tyre EPR national dashboard',
    categories: [
      { section: 'Producer', label: 'Producers', icon: 'ti-building-factory', g: 'pro' },
      { section: 'Recycler', label: 'Recyclers', icon: 'ti-recycle', g: 're' },
      { section: 'Retreader', label: 'Retreaders', icon: 'ti-tool', g: 'ca' },
    ],
    summary: { table: 'Application Status', main: 'Registration Granted', mainLabel: 'registration granted', sub: ['In Process', 'Incomplete'] },
  },
  elv: {
    label: 'ELV', icon: 'ti-car-crash', href: 'stream.html?s=elv', dir: 'data/elv/',
    portal: 'https://eprelv.cpcb.gov.in/national-dashboard/', portalName: 'CPCB End-of-Life Vehicles EPR national dashboard',
    categories: [
      { section: 'Producer', label: 'Producers', icon: 'ti-building-factory', g: 'pro' },
      { section: 'RVSF', label: 'RVSFs (vehicle scrapping)', icon: 'ti-car-off', g: 're' },
      { section: 'Bulk Consumer', label: 'Bulk Consumers', icon: 'ti-building', g: 'ca' },
    ],
    summary: { table: 'Application Status', main: 'Granted', mainLabel: 'granted', sub: ['In Process', 'Incomplete'] },
  },
};
