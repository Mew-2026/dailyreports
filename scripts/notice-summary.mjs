// Key-points summaries of official notices (no AI, no API keys).
// Reads each notice PDF: its text layer if it has one (unpdf / PDF.js), otherwise OCR of the scanned page images
// (tesseract.js, open source). Then picks out the subject, the notice date, the dates it mentions and the 2-3 sentences
// that carry deadlines, directions or who it applies to. Results go to public/data/news/summaries.json, keyed by post id.
import { getDocumentProxy, extractText, extractImages } from 'unpdf';

export const SUMMARIES_PATH = 'public/data/news/summaries.json';
const MAX_BYTES = 25 * 1024 * 1024;
const TEXT_PAGES = 4;          // long rules / manuals: the opening pages say what they are
const OCR_PAGES = 2;
const MAX_TRIES = 3;

// ---------- PDF -> text ----------
function toPgm({ data, width, height }) {          // RGBA -> greyscale PGM, a format tesseract reads directly
  const head = Buffer.from(`P5\n${width} ${height}\n255\n`, 'ascii');
  const px = Buffer.alloc(width * height);
  for (let i = 0, j = 0; j < px.length; i += 4, j++) px[j] = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) | 0;
  return Buffer.concat([head, px]);
}

let workerPromise = null;
async function ocrWorker() {
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(({ createWorker }) => createWorker('eng', 1, { cachePath: process.env.VERCEL ? '/tmp/tesseract' : '.cache/tesseract' }));
  }
  return workerPromise;
}
export async function closeOcr() {
  if (workerPromise) { const w = await workerPromise.catch(() => null); workerPromise = null; await w?.terminate(); }
}

const words = (t) => (t.match(/[A-Za-z]{3,}/g) || []).length;

export async function pdfText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(45_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const len = +res.headers.get('content-length') || 0;
  if (len > MAX_BYTES) throw new Error(`PDF too large (${Math.round(len / 1048576)} MB)`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error(`PDF too large (${Math.round(buf.length / 1048576)} MB)`);
  const pdf = await getDocumentProxy(buf);
  const pages = pdf.numPages;
  const parts = [];
  for (let p = 1; p <= Math.min(TEXT_PAGES, pages); p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    parts.push(tc.items.map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join(''));
  }
  let text = parts.join('\n');
  if (words(text) >= 60) return { text, method: 'text', pages };
  // scanned: OCR the largest image on the first pages
  const worker = await ocrWorker();
  let ocr = '';
  for (let p = 1; p <= Math.min(OCR_PAGES, pages); p++) {
    const imgs = await extractImages(pdf, p);
    const big = imgs.filter((i) => i.width > 400 && i.height > 400).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!big) continue;
    ocr += `${(await worker.recognize(toPgm(big))).data.text}\n`;
  }
  if (words(ocr) > words(text)) text = ocr;
  return { text, method: words(ocr) >= words(parts.join(' ')) ? 'ocr' : 'text', pages };
}

// ---------- text -> key points ----------
const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec';
const DATE_RX = new RegExp(String.raw`\b(\d{1,2})[.\/-](\d{1,2})[.\/-](20\d{2})\b|\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?(${MONTHS})\.?,?\s+(20\d{2})\b|\b(${MONTHS})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b`, 'gi');
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function fixOcr(t) {
  return t
    .replace(/\r/g, '')
    .replace(/(\d{1,2})\s?["”“'’!™®°]+(?=\s*(?:of\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December)\b)/g, '$1 ')
    .replace(/(\d{1,2})(?:st|nd|rd|th)\b/g, '$1')
    .replace(/[|«»—_]{1,}/g, ' ')
    .replace(/[ \t]+/g, ' ');
}

function normDate(m) {
  let d, mo, y;
  if (m[1]) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if (m[4]) { d = +m[4]; mo = MONTH_NAMES.findIndex((n) => n.toLowerCase().startsWith(m[5].toLowerCase().slice(0, 3))) + 1; y = +m[6]; }
  else { mo = MONTH_NAMES.findIndex((n) => n.toLowerCase().startsWith(m[7].toLowerCase().slice(0, 3))) + 1; d = +m[8]; y = +m[9]; }
  if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return null;
  return `${String(d).padStart(2, '0')} ${MONTH_NAMES[mo - 1].slice(0, 3)} ${y}`;
}

// a line of letterhead / address / Hindi OCR noise, not content
const NOISE = /^(?:.{0,3}$)|tel\.?|phone|fax|e-?mail|website|www\.|@|parivesh bhawan|paryavaran bhawan|jor bagh|east arjun nagar|delhi\s*-?\s*110|lifestyle for environment|one earth|speed post|government of india$|ministry of environment.*$|central pollution control board$/i;
const latinShare = (s) => (s.match(/[A-Za-z]/g) || []).length / Math.max(1, s.replace(/\s/g, '').length);

function sentences(body) {
  const safe = body.replace(/\b(No|Nos|Dt|Dated|Sr|Ref|i\.e|e\.g|viz|etc|Rs|S\.O|G\.S\.R|Govt|Hon'ble|w\.e\.f)\./gi, (m) => m.replace(/\./g, '§'));
  return safe.split(/(?<=[.;:])\s+(?=[A-Z(“"'0-9])|\n{2,}/).map((s) => s.replace(/§/g, '.').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function score(s) {
  let v = 0;
  if (new RegExp(DATE_RX.source, 'i').test(s)) v += 3;
  if (/extend|extension|deadline|timeline|last date|on or before|till|due date|with immediate effect|w\.e\.f/i.test(s)) v += 3;
  if (/\bshall\b|\bmust\b|required|directed|mandatory|hereby|are requested|is requested|advised|not be allowed|will be|has been decided|decided/i.test(s)) v += 2;
  if (/producer|importer|brand owner|recycler|refurbisher|retreader|manufacturer|PIBO|PWP|RVSF|bulk consumer|SPCB|PCC/i.test(s)) v += 1;
  if (/annual return|EPR (?:certificate|credit|target|obligation)|registration|environmental compensation|penalt|portal|filing|GST|e-?invoice|label|audit|cancel|suspend/i.test(s)) v += 1;
  const n = s.split(' ').length;
  if (n < 7) v -= 3; if (n > 70) v -= 2;
  if (/^(?:sir|madam|yours|copy to|to,|encl|signed|\(.*\)$)/i.test(s)) v -= 4;
  if (latinShare(s) < 0.75) v -= 4;
  return v;
}

const trimWords = (s, n = 55) => { const w = s.split(' '); return w.length > n ? `${w.slice(0, n).join(' ')}…` : s; };

export function summarize(raw) {
  const text = fixOcr(raw);
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !NOISE.test(l) && latinShare(l) > 0.6);
  const flat = lines.join(' ').replace(/\s+/g, ' ');

  const all = text.replace(/\s+/g, ' ');
  const subjM = all.match(/(?<![\w-])(?:Subject|Sub)\s*[:.;]\s*(.{10,320}?)(?:\s*[-–]\s*reg(?:arding)?\.?|\s+reg\.|(?=\s(?:Sir|Madam|Dear|This|Reference|Ref|With|In\s+(?:view|continuation|compliance|exercise)|As\s+(?:per|you)|Ministry|The\s+Central|Whereas)\b)|$)/i);
  const subject = subjM ? trimWords(subjM[1].replace(/\s*[-–,.]+$/, '').trim(), 45) : '';
  const dateM = all.match(new RegExp(String.raw`\b(?:Dated?|Dt)\.?\s*[:\-]\s*(?:${DATE_RX.source})`, 'i'));   // "Date: …" label only, not "dated …" in the text
  const date = dateM ? normDate(dateM) : null;
  const refM = all.match(/\b(?:F\.?\s*No|File\s*No)\.?\s*[:.]?\s*([A-Z0-9][\w./\-() ]{4,40}?)(?=\s+(?:Government|Date|Dated|Central|Ministry|To\b)|\s{2}|$)/i);

  const dates = [];
  for (const m of flat.matchAll(DATE_RX)) { const d = normDate(m); if (d && !dates.includes(d)) dates.push(d); }

  const at = subjM ? flat.indexOf(subjM[1].slice(0, 30)) : -1;
  const body = at >= 0 ? flat.slice(at + subjM[1].length) : flat;
  const cand = sentences(body)
    .filter((s) => !/table of contents?|P a g e|\.{5,}|^page \d/i.test(s))
    .map((s) => s.replace(/\s+(?:\d{1,2}|[ivx]{1,4}|S)[.:)]$/i, '.').replace(/\.\.$/, '.')
      .replace(/^[-–•~*\s]*(?:reg(?:arding)?\.?\s*[-–]?\s*)?(?:extension of timeline\s+)?/i, '').replace(/^\(?[ivx]{1,4}\)\s*~*\s*/i, ''))
    .filter((s) => !subject || !s.includes(subject.slice(0, 40)));
  const ranked = cand.map((s, i) => ({ s, i, v: score(s) })).filter((x) => x.v > 1).sort((a, b) => b.v - a.v || a.i - b.i).slice(0, 3).sort((a, b) => a.i - b.i);
  const points = ranked.map((x) => trimWords(x.s));
  if (!points.length && !subject) {
    const first = cand.find((s) => s.split(' ').length > 10 && latinShare(s) > 0.8);
    if (first) points.push(trimWords(first));
  }
  return { subject, date, ref: refM ? refM[1].trim() : '', dates: dates.slice(0, 6), points };
}

// ---------- queue: summarise notices that have none yet ----------
// posts: posts.json posts; summaries: summaries.json object; stops when the time budget runs out.
export async function summarizePending(posts, summaries, { budgetMs = 90_000, max = 8, log = () => {} } = {}) {
  const t0 = Date.now();
  const todo = posts.filter((p) => p.type === 'official' && (!summaries[p.id] || (summaries[p.id].error && (summaries[p.id].tries || 0) < MAX_TRIES)))
    .sort((a, b) => (!!a.baseline - !!b.baseline) || (b.date || '').localeCompare(a.date || ''));   // new notices first, then the library
  let done = 0;
  for (const p of todo) {
    if (done >= max || Date.now() - t0 > budgetMs) break;
    try {
      const { text, method, pages } = await pdfText(p.url);
      const s = summarize(text);
      summaries[p.id] = { ...s, method, pages, at: new Date().toISOString() };
      log(`summary ${p.id} ${method} ${pages}p: ${s.subject || s.points[0] || '(none)'}`.slice(0, 160));
    } catch (e) {
      summaries[p.id] = { error: e.message, tries: (summaries[p.id]?.tries || 0) + 1, at: new Date().toISOString() };
      log(`summary ${p.id} failed: ${e.message}`);
    }
    done++;
  }
  return { done, left: todo.length - done };
}
