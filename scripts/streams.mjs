// Every tracked CPCB EPR waste stream. Used by scripts/update.mjs (PC, hourly) and api/run.mjs (website button).
// dir = data folder relative to the repo root. Used Oil keeps the original folder (public/data).
import * as usedOil from './tracker.mjs';
import * as battery from './battery.mjs';
import * as tyre from './tyre.mjs';
import * as elv from './elv.mjs';

export const STREAMS = [
  { id: 'usedOil', name: 'Used Oil', mod: usedOil, dir: 'public/data' },
  { id: 'battery', name: 'Battery',  mod: battery, dir: 'public/data/battery' },
  { id: 'tyre',    name: 'Tyre',     mod: tyre,    dir: 'public/data/tyre' },
  { id: 'elv',     name: 'ELV',      mod: elv,     dir: 'public/data/elv' },
];
