// EPR updates blog: collects EPR news and official CPCB portal notices, keeps them in public/data/news/.
// Called by api/run.mjs on every hourly check (and the website's "Check now" button).
//  - Official notices: the Battery, Tyre, ELV and Used Oil EPR portals list their notices / orders / SOPs as PDF links on
//    their home pages. A PDF link not seen before = a new official notice. (Plastic and E-Waste portals are single-page
//    apps with no readable notice list; news covers them.)
//  - News: Google News search feeds for EPR topics (India). Only headline, source, date and link are kept.
import { createHash } from 'node:crypto';

export const NEWS_DIR = 'public/data/news';
const MAX_POSTS = 2000;
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; EPR-tracker)' };

export const OFFICIAL = [
  { stream: 'battery', name: 'Battery EPR portal', url: 'https://eprbattery.cpcb.gov.in/' },
  { stream: 'tyre', name: 'Waste Tyre EPR portal', url: 'https://eprtyres.cpcb.gov.in/' },
  { stream: 'elv', name: 'ELV EPR portal', url: 'https://eprelv.cpcb.gov.in/' },
  { stream: 'usedOil', name: 'Used Oil EPR portal', url: 'https://eprusedoil.cpcb.gov.in/' },
];

const QUERIES = [
  { q: '"extended producer responsibility" India' },
  { q: 'EPR CPCB' },
  { q: 'EPR portal CPCB notice' },
  { q: 'plastic packaging EPR India', stream: 'plastic' },
  { q: '"plastic waste management" rules amendment', stream: 'plastic' },
  { q: '"battery waste management" rules', stream: 'battery' },
  { q: '"e-waste management" rules EPR', stream: 'ewaste' },
  { q: 'used oil EPR India', stream: 'usedOil' },
  { q: 'waste tyre EPR India', stream: 'tyre' },
  { q: '"end-of-life vehicles" EPR', stream: 'elv' },
  { q: 'MoEFCC notification EPR' },
];

// exam-prep and quiz sites repeat EPR as study material, not news
const BLOCKED_SOURCES = /gk ?today|classes\b|academy\b|coaching|testbook|drishti|vajiram|forumias|insightsias|jagran ?josh|adda247|byju|unacademy|vision ?ias|iasbaba|next ?ias|study ?iq|civilsdaily|clear ?ias|pwonlyias|shankar ias/i;
const CORE = /\bEPR\b|extended producer|producer responsibility|\bCPCB\b|central pollution control|pollution control board|\bSPCB\b|MoEFCC|ministry of environment|waste management rules|\bNGT\b|green tribunal/i;
const INDIA = /India|Indian|\bCentre\b|Union government|crore|lakh|₹|\bRs\.? ?\d|Delhi|Mumbai|Maharashtra|Gujarat|Tamil Nadu|Karnataka|Bengaluru|Kolkata|Chennai|Hyderabad|Pune|Uttar Pradesh|Haryana|Punjab|Kerala|Rajasthan|Telangana|Andhra|Odisha|Bihar|Assam|Chhattisgarh|Madhya Pradesh|Jharkhand|Uttarakhand|Goa|Noida|Gurugram|\bNSE\b|\bBSE\b|\bSEBI\b/i;
const FOREIGN = /\b(EU|European|Europe|UK|Britain|British|USA?|America|American|Canada|Australia|New Zealand|Moldova|Chile|Kenya|Nigeria|Ghana|South Africa|Philippines|Malaysia|Vietnam|Indonesia|Thailand|Singapore|China|Chinese|Japan|Korea|Germany|France|Ireland|Scotland|Spain|Italy|Poland|Turkey|Brazil|Mexico|California|Oregon|Colorado|Maine|Minnesota|Washington|Pakistan|Bangladesh|Sri Lanka|Nepal|UAE|Dubai|Saudi)\b/;

const STREAM_RX = {
  plastic: /plastic|packaging|\bPWM\b|single[- ]use/i,
  battery: /batter/i,
  ewaste: /e-?waste|electronic waste|\bWEEE\b/i,
  usedOil: /used oil|waste oil|lubricant|re-?refin/i,
  tyre: /\btyres?\b|\btires?\b/i,
  elv: /end[- ]of[- ]life vehicle|\bELVs?\b|scrapp|\bRVSF/i,
};

const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const clean = (s) => decode(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function tagStreams(text, hint) {
  const tags = Object.entries(STREAM_RX).filter(([, rx]) => rx.test(text)).map(([id]) => id);
  if (!tags.length && hint) tags.push(hint);
  return tags;
}

async function get(url) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// ---- news (Google News RSS) ----
// India EPR only: an EPR/CPCB/rules word, or a waste-stream word with an Indian context; foreign stories only if India is named too
export function isRelevant(title, source = '') {
  if ((FOREIGN.test(title) || FOREIGN.test(source) || /\bMoldova|[\u0400-\u04FF]/.test(source)) && !/India/i.test(title)) return false;
  if (CORE.test(title)) return true;
  return Object.values(STREAM_RX).some((rx) => rx.test(title)) && /recycl|waste|scrap|rules|EPR|compliance|registr/i.test(title)
    && (INDIA.test(title) || INDIA.test(source));
}

export function parseRss(xml, hint) {
  const out = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const tag = (n) => { const x = it.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`)); return x ? clean(x[1]) : ''; };
    const source = tag('source');
    let title = tag('title');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3)).trim();
    const cut = title.replace(/\s+\|\s+[^|]{1,60}$/, '');    // "Headline | Latest News Delhi" -> "Headline"
    if (cut.length > 25) title = cut.replace(/^\[(.*)\]$/, '$1');
    const link = decode((it.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '').trim();
    const pub = new Date(tag('pubDate'));
    if (!title || !link || Number.isNaN(+pub)) continue;
    if (BLOCKED_SOURCES.test(source) || BLOCKED_SOURCES.test(title)) continue;
    if (!isRelevant(title, source)) continue;
    out.push({
      id: `n-${hash(norm(title))}`, type: 'news', title, source: source || 'News', url: link,
      date: pub.toISOString(), streams: tagStreams(title, hint),
    });
  }
  return out;
}

async function fetchNewsItems() {
  const errors = [];
  // a few at a time: Google answers 429 to many parallel searches
  const lists = [];
  for (let i = 0; i < QUERIES.length; i += 3) {
    lists.push(...await Promise.all(QUERIES.slice(i, i + 3).map(async ({ q, stream }) => {
      const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:30d`)}&hl=en-IN&gl=IN&ceid=IN:en`;
      for (let attempt = 0; attempt < 2; attempt++) {
        try { return parseRss(await get(url), stream); } catch (e) {
          if (attempt || !/429/.test(e.message)) { errors.push(`News "${q}": ${e.message}`); return []; }
          await new Promise((r) => setTimeout(r, 2500));
        }
      }
      return [];
    })));
  }
  const byId = new Map();
  for (const it of lists.flat()) {
    const had = byId.get(it.id);
    if (had) had.streams = [...new Set([...had.streams, ...it.streams])];
    else byId.set(it.id, it);
  }
  return { items: [...byId.values()], errors, ok: lists.some((l) => l.length) || errors.length < QUERIES.length };
}

// ---- official notices (PDF links on the EPR portal home pages) ----
function docTitle(text, url) {
  let t = clean(text || '');
  if (t.length < 6) {
    t = decodeURIComponent(url.split('/').pop() || '').replace(/\.pdf$/i, '').replace(/[_+]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return t;
}

export function parseDocs(html, base) {
  const docs = new Map();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+\.pdf)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url;
    try { url = new URL(decode(m[1]).trim(), base).href; } catch { continue; }
    const title = docTitle(m[2], url);
    const prev = docs.get(url);
    if (!prev || (title.length > prev.length && !/\.pdf$/i.test(title))) docs.set(url, title);
  }
  return [...docs].map(([url, title]) => ({ url, title }));
}

async function fetchOfficial() {
  const errors = [];
  const portals = await Promise.all(OFFICIAL.map(async (p) => {
    try { return { ...p, docs: parseDocs(await get(p.url), p.url) }; } catch (e) { errors.push(`${p.name}: ${e.message}`); return { ...p, docs: null }; }
  }));
  return { portals, errors };
}

export async function fetchNews() {
  const [news, official] = await Promise.all([fetchNewsItems(), fetchOfficial()]);
  return { at: new Date().toISOString(), news, official };
}

// ---- merge into the stored posts ----
// prev: { posts: posts.json or null, seen: seen.json or null }
export function buildNewsUpdate(fetched, prev) {
  const posts = prev.posts?.posts ? [...prev.posts.posts] : [];
  const seen = prev.seen || { docs: {} };
  seen.docs ||= {};
  const have = new Set(posts.map((p) => p.id));
  const haveTitles = new Set(posts.map((p) => norm(p.title)));
  const added = [];

  for (const p of fetched.official.portals) {
    if (!p.docs) continue;
    const known = new Set(seen.docs[p.stream] || []);
    const firstLook = !seen.docs[p.stream];          // first run: existing documents go to the library, not the "new" feed
    for (const d of p.docs) {
      if (known.has(d.url)) continue;
      known.add(d.url);
      const id = `o-${hash(d.url)}`;
      if (have.has(id)) continue;
      const post = {
        id, type: 'official', title: d.title, source: p.name, url: d.url, date: fetched.at,
        streams: [...new Set([p.stream, ...tagStreams(d.title)])],
      };
      if (firstLook) post.baseline = true;
      posts.push(post); have.add(id);
      if (!firstLook) added.push(post);
    }
    seen.docs[p.stream] = [...known];
  }

  for (const it of fetched.news.items) {
    if (have.has(it.id) || haveTitles.has(norm(it.title))) continue;
    posts.push({ ...it, seenAt: fetched.at });
    have.add(it.id); haveTitles.add(norm(it.title));
    added.push(it);
  }

  if (!added.length && prev.posts && prev.seen && JSON.stringify(prev.seen) === JSON.stringify(seen)) {
    return { added: [], files: null, errors: [...fetched.news.errors, ...fetched.official.errors] };
  }
  posts.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const kept = [...posts.filter((p) => p.baseline), ...posts.filter((p) => !p.baseline).slice(0, MAX_POSTS)];
  kept.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const postsFile = { updatedAt: fetched.at, sources: { official: OFFICIAL.map((o) => o.name), newsQueries: QUERIES.length }, posts: kept };
  return {
    added,
    errors: [...fetched.news.errors, ...fetched.official.errors],
    files: {
      'posts.json': `${JSON.stringify(postsFile)}\n`,
      'seen.json': `${JSON.stringify(seen)}\n`,
      'feed.xml': rss(kept.filter((p) => !p.baseline).slice(0, 100)),
    },
  };
}

const LABEL = { plastic: 'Plastic', battery: 'Battery', ewaste: 'E-Waste', usedOil: 'Used Oil', tyre: 'Tyre', elv: 'ELV' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function rss(items, site = 'https://mew-epr.vercel.app') {
  const body = items.map((p) => `<item><title>${esc((p.type === 'official' ? 'Official notice: ' : '') + p.title)}</title><link>${esc(p.url)}</link><guid isPermaLink="false">${p.id}</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><source url="${site}/blog.html">${esc(p.source)}</source>${p.streams.map((s) => `<category>${esc(LABEL[s] || s)}</category>`).join('')}<description>${esc(`${p.source}${p.streams.length ? ' · ' + p.streams.map((s) => LABEL[s] || s).join(', ') : ''}`)}</description></item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>EPR Updates · CPCB EPR Tracker</title><link>${site}/blog.html</link><description>EPR news and official CPCB portal notices, collected automatically every hour.</description><language>en-in</language>\n${body}\n</channel></rss>\n`;
}
