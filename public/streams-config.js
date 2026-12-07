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
  plastic: {
    label: 'Plastic', icon: 'ti-bottle', href: 'stream.html?s=plastic', dir: 'data/plastic/',
    portal: 'https://eprplastic.cpcb.gov.in/#/plastic/home/main_dashboard', portalName: 'CPCB Plastic Packaging EPR national dashboard',
    categories: [
      { section: 'Producer', label: 'Producers', icon: 'ti-building-factory', g: 'pro' },
      { section: 'Brand Owner', label: 'Brand Owners', icon: 'ti-tag', g: 'ca' },
      { section: 'Importer', label: 'Importers', icon: 'ti-ship', g: 'im' },
      { section: 'PWP', label: 'Plastic Waste Processors', icon: 'ti-recycle', g: 're' },
    ],
    summary: { table: 'Application Status', main: 'Registration Issued', mainLabel: 'registration issued', sub: ['In Progress', 'Not Approved'] },
  },
  ewaste: {
    label: 'E-Waste', icon: 'ti-device-laptop', href: 'stream.html?s=ewaste', dir: 'data/ewaste/',
    portal: 'https://eprewaste.cpcb.gov.in/#/epr/dashboard', portalName: 'CPCB E-Waste EPR dashboard',
    categories: [
      { section: 'Producer', label: 'Producers', icon: 'ti-building-factory', g: 'pro' },
      { section: 'Manufacturer', label: 'Manufacturers', icon: 'ti-cpu', g: 'ca' },
      { section: 'Refurbisher', label: 'Refurbishers', icon: 'ti-tool', g: 'im' },
      { section: 'Recycler', label: 'Recyclers', icon: 'ti-recycle', g: 're' },
    ],
    summary: { table: 'Application Status', main: 'Registration Granted', mainLabel: 'registration granted', sub: ['Pending at Applicant', 'Under Process'] },
  },
  // not a waste stream: the credit-transfer lead report (credits.html)
  credits: { label: 'Credit Transfers', icon: 'ti-arrows-exchange', href: 'credits.html', dir: 'data/credits/' },
  // not a waste stream: the monthly report across all streams (month.html)
  month: { label: 'Monthly report', icon: 'ti-calendar-stats', href: 'month.html', page: true },
};
