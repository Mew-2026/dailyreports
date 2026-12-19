// Encrypts the private contact list for mewepr (company pages). Run it yourself; it asks for a password of your choice.
//   node scripts/lock-contacts.mjs
// Reads ../contacts-private.json (outside this public repo, never committed) and writes mewepr/contacts.enc.json.
// The password is not stored anywhere: the browser derives the key from it (PBKDF2, then AES-256-GCM).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SRC = process.env.CONTACTS_SRC || fileURLToPath(new URL('../../contacts-private.json', import.meta.url));
const OUT = process.env.CONTACTS_OUT || fileURLToPath(new URL('../mewepr/contacts.enc.json', import.meta.url));
const ITER = 600000, MIN = 14;

export function lock(password, data) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(password.normalize('NFKC'), salt, ITER, 32, 'sha256');
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final(), c.getAuthTag()]);
  return { v: 1, iter: ITER, salt: salt.toString('base64'), iv: iv.toString('base64'), ct: ct.toString('base64') };
}

// typed characters are not shown
function ask(q) {
  return new Promise((done, stop) => {
    const i = process.stdin; let s = '';
    process.stdout.write(q);
    i.setRawMode(true); i.resume(); i.setEncoding('utf8');
    const on = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') { i.setRawMode(false); i.pause(); i.off('data', on); process.stdout.write('\n'); return done(s); }
        if (ch === '\u0003') { i.setRawMode(false); process.stdout.write('\n'); return stop(new Error('Cancelled')); }
        if (ch === '\b' || ch === '\u007f') s = s.slice(0, -1); else if (ch >= ' ') s += ch;
      }
    };
    i.on('data', on);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === fs.realpathSync(process.argv[1]).toLowerCase()) {
  if (!process.stdin.isTTY) { console.error('Run this in a terminal window: it asks for a password.'); process.exit(1); }
  try {
    const data = JSON.parse(fs.readFileSync(SRC, 'utf8'));
    console.log(`Choose a password for the ${Object.keys(data.companies).length} contacts (at least ${MIN} characters; a few random words work well).`);
    const a = await ask('Password: ');
    if (a.length < MIN) throw new Error(`Too short: use at least ${MIN} characters. Nothing was changed.`);
    if (a !== await ask('Type it again: ')) throw new Error('The two did not match. Nothing was changed.');
    fs.writeFileSync(OUT, JSON.stringify(lock(a, data)));
    fs.rmSync(fileURLToPath(new URL('../mewepr/contacts.json', import.meta.url)), { force: true });   // the open copy
    console.log('Done: the contacts are encrypted. Keep the password safe, it cannot be recovered.');
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
