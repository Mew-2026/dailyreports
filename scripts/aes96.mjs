// AES-ECB decrypt for keys of any AES-family length, replicating CryptoJS exactly - including its 96-bit-key
// quirk (round constants past the 11-entry table become 0). Used for the E-Waste portal's encrypted GST numbers,
// whose key ships in the portal's public web app. Verified against Node's AES-128 and live GSTINs.
const SBOX = new Uint8Array(256), INV = new Uint8Array(256);
(() => {
  let p = 1, q = 1;
  do {
    p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09;
    const x = q ^ ((q << 1) | (q >> 7)) & 0xff ^ ((q << 2) | (q >> 6)) & 0xff ^ ((q << 3) | (q >> 5)) & 0xff ^ ((q << 4) | (q >> 4)) & 0xff;
    SBOX[p] = (x ^ 0x63) & 0xff;
  } while (p !== 1);
  SBOX[0] = 0x63;
  for (let i = 0; i < 256; i++) INV[SBOX[i]] = i;
})();
const RCON = [0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];
const mul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = (a << 1) ^ (a & 0x80 ? 0x11b : 0); b >>= 1; } return r & 0xff; };

export function makeDecryptor(keyBytes) {
  const nk = keyBytes.length / 4, nr = nk + 6, rows = (nr + 1) * 4;
  const ks = [];
  for (let i = 0; i < rows; i++) {
    if (i < nk) { ks.push([...keyBytes.slice(i * 4, i * 4 + 4)]); continue; }
    let t = [...ks[i - 1]];
    if (i % nk === 0) { t = [t[1], t[2], t[3], t[0]].map((b) => SBOX[b]); t[0] ^= RCON[(i / nk) | 0] ?? 0; }
    else if (nk > 6 && i % nk === 4) t = t.map((b) => SBOX[b]);
    ks.push(ks[i - nk].map((b, j) => b ^ t[j]));
  }
  const add = (s, r) => { for (let c = 0; c < 4; c++) for (let j = 0; j < 4; j++) s[c * 4 + j] ^= ks[r * 4 + c][j]; };
  const invShiftSub = (s) => {
    const o = s.slice();
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[((c + r) % 4) * 4 + r] = INV[s[c * 4 + r]];
    return o;
  };
  const invMix = (s) => {
    for (let c = 0; c < 4; c++) {
      const [a, b, d, e] = s.slice(c * 4, c * 4 + 4);
      s[c * 4] = mul(a, 14) ^ mul(b, 11) ^ mul(d, 13) ^ mul(e, 9);
      s[c * 4 + 1] = mul(a, 9) ^ mul(b, 14) ^ mul(d, 11) ^ mul(e, 13);
      s[c * 4 + 2] = mul(a, 13) ^ mul(b, 9) ^ mul(d, 14) ^ mul(e, 11);
      s[c * 4 + 3] = mul(a, 11) ^ mul(b, 13) ^ mul(d, 9) ^ mul(e, 14);
    }
  };
  const block = (inp) => {
    let s = [...inp]; add(s, nr);
    for (let r = nr - 1; r >= 1; r--) { s = invShiftSub(s); add(s, r); invMix(s); }
    s = invShiftSub(s); add(s, 0);
    return s;
  };
  return (b64) => {
    const buf = Buffer.from(b64.replace(/_/g, '/').replace(/-/g, '+'), 'base64');
    if (!buf.length || buf.length % 16) return null;
    const out = [];
    for (let i = 0; i < buf.length; i += 16) out.push(...block(buf.subarray(i, i + 16)));
    const pad = out[out.length - 1];
    if (pad < 1 || pad > 16) return null;
    return Buffer.from(out.slice(0, out.length - pad)).toString('latin1');
  };
}
