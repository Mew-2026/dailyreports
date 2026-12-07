// Builds public/data/gst-index.json: company name -> GST numbers, from the streams that publish GST
// (Battery, E-Waste). The pages use it to show "matched by name" GST numbers for the other streams.
import '../public/gst-match.js';            // browser script; sets globalThis.GSTMatch
const GST = globalThis.GSTMatch;

export const GST_SOURCES = ['battery', 'ewaste'];
export const INDEX_PATH = 'public/data/gst-index.json';

// latests: { battery: latest.json, ewaste: latest.json } (missing ones are skipped)
export function buildGstIndex(latests) {
  const records = GST_SOURCES.flatMap((id) => latests[id]?.regs || []);
  const names = GST.buildIndex(records);
  return { sources: GST_SOURCES.filter((id) => latests[id]), count: Object.keys(names).length, names };
}
