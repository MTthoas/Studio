// Lecture zip/tar et md5 pour l'import de notes : node scripts/import-archives.test.ts
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { zip } from '../src/lib/zip.ts';
import { unzip, untar, isZip, isTar, type Entry } from '../src/lib/unzip.ts';
import { md5 } from '../src/lib/md5.ts';

const te = new TextEncoder(), td = new TextDecoder(), u8 = (s: string): Uint8Array => te.encode(s);
const cat = (...ps: Uint8Array[]): Uint8Array => { const r = new Uint8Array(ps.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of ps) { r.set(p, o); o += p.length; } return r; };
const txt = (es: Entry[]): [string, string][] => es.map(e => [e.path, td.decode(e.bytes)]);

// ---------- ZIP produit par l'écrivain du dépôt ----------
{
  const files = [{ name: 'a.md', text: '# A\n\ntexte' }, { name: 'dossier/été.md', text: 'accentué ✓' }, { name: 'vide.md', text: '' }];
  const b = new Uint8Array(await zip(files).arrayBuffer());
  assert.ok(isZip(b) && !isTar(b));
  assert.deepEqual(txt(await unzip(b)), files.map(f => [f.name, f.text]));
}

// ---------- ZIP fait main ----------
type Z = { name: string; data?: Uint8Array; method?: number; flags?: number };
/** zip64 : tailles et offsets saturés à 0xffffffff, champ étendu 0x0001 et fin d'archive Zip64. */
function mkzip(es: Z[], { zip64 = false, comment = '' } = {}): Uint8Array {
  const loc: Uint8Array[] = [], cen: Uint8Array[] = [];
  let off = 0;
  for (const e of es) {
    const name = u8(e.name), raw = e.data ?? new Uint8Array(0), method = e.method ?? 0;
    const data = method === 8 ? new Uint8Array(zlib.deflateRawSync(raw)) : raw;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(6, e.flags ?? 0, true); h.setUint16(8, method, true);
    h.setUint32(18, data.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, name.length, true);
    loc.push(new Uint8Array(h.buffer), name, data);
    const x = new DataView(new ArrayBuffer(zip64 ? 28 : 0));
    if (zip64) { x.setUint16(0, 1, true); x.setUint16(2, 24, true); x.setBigUint64(4, BigInt(raw.length), true); x.setBigUint64(12, BigInt(data.length), true); x.setBigUint64(20, BigInt(off), true); }
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(8, e.flags ?? 0, true); c.setUint16(10, method, true);
    c.setUint32(20, zip64 ? 0xffffffff : data.length, true); c.setUint32(24, zip64 ? 0xffffffff : raw.length, true);
    c.setUint16(28, name.length, true); c.setUint16(30, x.byteLength, true); c.setUint32(42, zip64 ? 0xffffffff : off, true);
    cen.push(new Uint8Array(c.buffer), name, new Uint8Array(x.buffer));
    off += 30 + name.length + data.length;
  }
  const size = cen.reduce((n, p) => n + p.length, 0), com = u8(comment), z = new DataView(new ArrayBuffer(zip64 ? 76 : 0));
  if (zip64) {
    z.setUint32(0, 0x06064b50, true); z.setBigUint64(4, 44n, true); z.setBigUint64(24, BigInt(es.length), true); z.setBigUint64(32, BigInt(es.length), true);
    z.setBigUint64(40, BigInt(size), true); z.setBigUint64(48, BigInt(off), true);
    z.setUint32(56, 0x07064b50, true); z.setBigUint64(64, BigInt(off + size), true); z.setUint32(72, 1, true);
  }
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, zip64 ? 0xffff : es.length, true); e.setUint16(10, zip64 ? 0xffff : es.length, true);
  e.setUint32(12, zip64 ? 0xffffffff : size, true); e.setUint32(16, zip64 ? 0xffffffff : off, true); e.setUint16(20, com.length, true);
  return cat(...loc, ...cen, new Uint8Array(z.buffer), new Uint8Array(e.buffer), com);
}

{
  const long = 'Une ligne de note assez répétitive.\n'.repeat(200);
  const es: Z[] = [
    { name: 'notes/n.md', data: u8(long), method: 8 },
    { name: 'notes/' },
    { name: '__MACOSX/x', data: u8('x') },
    { name: '__MACOSX/notes/._n.md', data: u8('x') },
    { name: 'notes/.DS_Store', data: u8('x') },
    { name: '\\win\\./p.txt', data: u8('P'), method: 8 },
    { name: '/abs.txt', data: u8('abs') },
    { name: 'z.bin', data: u8('bzip2 ?'), method: 12 }, // méthode inconnue : sautée
    { name: 'vide.txt', data: new Uint8Array(0), method: 8 },
  ];
  const want: [string, string][] = [['notes/n.md', long], ['win/p.txt', 'P'], ['abs.txt', 'abs'], ['vide.txt', '']];
  const b = mkzip(es, { comment: 'commentaire de fin d’archive' });
  assert.ok(isZip(b));
  assert.deepEqual(txt(await unzip(b)), want);
  assert.deepEqual(txt(await unzip(mkzip(es, { zip64: true }))), want, 'Zip64');
  // Vue décalée dans un tampon plus grand
  const big = cat(u8('avant'), b, u8('')), view = big.subarray(5);
  assert.deepEqual(txt(await unzip(view)), want, 'sous-tableau');
}

// Archive vide, chemins interdits, chiffrement, archive illisible
{
  const vide = mkzip([]);
  assert.ok(isZip(vide));
  assert.deepEqual(await unzip(vide), []);
  await assert.rejects(unzip(mkzip([{ name: 'a/../../evil.md', data: u8('x') }])), /interdit/);
  await assert.rejects(unzip(mkzip([{ name: '..\\evil.md', data: u8('x') }])), /interdit/);
  await assert.rejects(unzip(mkzip([{ name: 'secret.md', data: u8('x'), flags: 1 }])), { message: 'Archive chiffrée : exporte-la sans mot de passe.' });
  await assert.rejects(unzip(mkzip([{ name: 'aes.md', data: u8('x'), method: 99, flags: 1 }])), /chiffrée/);
  for (const b of [u8(''), u8('pas un zip du tout'), mkzip([{ name: 'a.md', data: u8('abc') }]).subarray(10)])
    await assert.rejects(unzip(b), { message: 'Archive zip illisible.' });
  const casse = mkzip([{ name: 'a.md', data: u8('abc'.repeat(50)), method: 8 }]);
  casse[30 + 4] = 0xff; casse[30 + 5] = 0xff; casse[30 + 6] = 0xff; // flux deflate abîmé
  await assert.rejects(unzip(casse), { message: 'Archive zip illisible.' });
  assert.ok(!isZip(u8('PK')) && !isZip(u8('%PDF-1.7')));
}

// ---------- TAR fait main ----------
const pad = (b: Uint8Array): Uint8Array => cat(b, new Uint8Array((512 - b.length % 512) % 512));
function hdr(name: string, size: number, type: string, { prefix = '', gnu = false } = {}): Uint8Array {
  const h = new Uint8Array(512), put = (o: number, s: string): void => h.set(u8(s), o);
  put(0, name); put(100, '0000644\0'); put(124, size.toString(8).padStart(11, '0') + '\0'); put(156, type);
  put(257, gnu ? 'ustar  \0' : 'ustar\u000000'); put(345, prefix);
  put(148, '        '); put(148, h.reduce((n, x) => n + x, 0).toString(8).padStart(6, '0') + '\0 ');
  return h;
}
const file = (name: string, data: string, type = '0', o = {}): Uint8Array => { const d = u8(data); return cat(hdr(name, d.length, type, o), pad(d)); };
/** Enregistrement pax « <longueur> clé=valeur\n », la longueur se comptant elle-même. */
const rec = (k: string, v: string): string => { const n = u8(` ${k}=${v}\n`).length; for (let d = 1; ; d++) if (String(n + d).length === d) return `${n + d} ${k}=${v}\n`; };

{
  const longName = 'dossier/'.repeat(15) + 'note longue.md', paxName = 'pax/été très long/' + 'n'.repeat(120) + '.md';
  const b = cat(
    file('a.txt', 'A'),
    file('b.md', 'B', '\0', { prefix: 'carnet/sous' }),
    hdr('rep/', 0, '5'),
    file('././@LongLink', longName + '\0', 'L', { gnu: true }),
    file(longName.slice(0, 99), 'GNU', '0', { gnu: true }),
    file('PaxHeaders/x', rec('mtime', '1700000000.5') + rec('path', paxName), 'x'),
    file('tronqué.md', 'PAX'.repeat(300)),
    file('lien', '', '2'),
    file('__MACOSX/._a.txt', 'x'),
    file('vide.txt', ''),
    new Uint8Array(1024),
    file('après-la-fin.txt', 'non'),
  );
  assert.ok(isTar(b) && !isZip(b));
  assert.deepEqual(txt(untar(b)), [['a.txt', 'A'], ['carnet/sous/b.md', 'B'], [longName, 'GNU'], [paxName, 'PAX'.repeat(300)], ['vide.txt', '']]);
  assert.deepEqual(untar(new Uint8Array(1024)), []);
  assert.throws(() => untar(file('x.md', 'abc').subarray(0, 512 + 1).slice()), /tar illisible/);
  assert.throws(() => untar(file('../x.md', 'abc')), /interdit/);
  assert.ok(!isTar(u8('ustar')));
}

// ---------- MD5 ----------
{
  const hex = (b: Uint8Array): string => crypto.createHash('md5').update(b).digest('hex');
  assert.equal(md5(u8('')), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5(u8('abc')), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(md5(u8('The quick brown fox jumps over the lazy dog')), '9e107d9d372bb6826bd81d3542a419d6');
  const mille = Uint8Array.from({ length: 1000 }, (_, i) => (i * 31 + 7) & 255);
  assert.equal(md5(mille), hex(mille));
  for (let n = 0; n <= 130; n++) { const b = mille.subarray(0, n); assert.equal(md5(b), hex(b), `longueur ${n}`); } // bords du bourrage (55, 56, 64…)
}

console.log('import-archives : ok');
