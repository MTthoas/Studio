// MD5 (RFC 1321) : relie les <en-media hash> d'Evernote à leurs ressources.
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

export function md5(b: Uint8Array): string {
  const len = b.length, n = ((len + 8) >>> 6) + 1, buf = new Uint8Array(n * 64), v = new DataView(buf.buffer);
  buf.set(b); buf[len] = 0x80;
  v.setUint32(n * 64 - 8, (len << 3) >>> 0, true); v.setUint32(n * 64 - 4, Math.floor(len / 2 ** 29), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let o = 0; o < n * 64; o += 64) {
    for (let j = 0; j < 16; j++) M[j] = v.getUint32(o + 4 * j, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      F = (F + A + (K[i] ?? 0) + (M[g] ?? 0)) | 0;
      const s = S[(i >> 4) * 4 + (i & 3)] ?? 0;
      A = D; D = C; C = B; B = (B + ((F << s) | (F >>> (32 - s)))) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((x, i) => out.setUint32(4 * i, x >>> 0, true));
  return Array.from(new Uint8Array(out.buffer), x => x.toString(16).padStart(2, '0')).join('');
}
