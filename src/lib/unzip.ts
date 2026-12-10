// Lecture d'archives ZIP (stocké, deflate, Zip64) et TAR (ustar, GNU, pax) pour l'import de notes d'autres outils.
export interface Entry { path: string; bytes: Uint8Array }

const td = new TextDecoder('utf-8');
const bad = (): never => { throw new Error('Archive zip illisible.'); };

/** Chemin d'archive normalisé : « / », sans « / » initial ni segment « . » ; refuse « .. ». */
const norm = (p: string): string => {
  const parts = p.replace(/\\/g, '/').split('/').filter(s => s && s !== '.');
  if (parts.includes('..')) throw new Error(`Chemin interdit dans l'archive : ${p}`);
  return parts.join('/');
};
/** Bruit des archives faites sous macOS. */
const junk = (p: string): boolean => p.split('/').some(s => s === '__MACOSX' || s === '.DS_Store');
const isDir = (p: string): boolean => /[\\/]$/.test(p);

export const isZip = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6));
export const isTar = (b: Uint8Array): boolean => b.length >= 262 && td.decode(b.subarray(257, 262)) === 'ustar';

// ---------- ZIP ----------
const u64 = (v: DataView, o: number): number => v.getUint32(o, true) + v.getUint32(o + 4, true) * 2 ** 32;

async function inflate(d: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter();
  w.write(d.slice()).catch(() => {}); w.close().catch(() => {}); // les erreurs remontent par la lecture
  try { return new Uint8Array(await new Response(ds.readable).arrayBuffer()); } catch { return bad(); }
}

export async function unzip(b: Uint8Array): Promise<Entry[]> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length;
  let e = -1; // fin du répertoire central, cherchée depuis la fin (commentaire ≤ 65535 octets)
  for (let i = n - 22; i >= Math.max(0, n - 22 - 0xffff); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) return bad();
  let count = v.getUint16(e + 10, true), size = v.getUint32(e + 12, true), at = v.getUint32(e + 16, true);
  if (count === 0xffff || size === 0xffffffff || at === 0xffffffff) { // Zip64 : localisateur juste avant
    const l = e - 20;
    if (l < 0 || v.getUint32(l, true) !== 0x07064b50) return bad();
    const z = u64(v, l + 8);
    if (z + 56 > n || v.getUint32(z, true) !== 0x06064b50) return bad();
    count = u64(v, z + 32); size = u64(v, z + 40); at = u64(v, z + 48);
  }
  if (at + size > n) return bad();
  const out: Entry[] = [];
  for (let k = 0, p = at; k < count; k++) {
    if (p + 46 > n || v.getUint32(p, true) !== 0x02014b50) return bad();
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    let csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true), off = v.getUint32(p + 42, true);
    if (p + 46 + nl + xl + cl > n) return bad();
    const raw = td.decode(b.subarray(p + 46, p + 46 + nl));
    for (let x = p + 46 + nl, end = x + xl; x + 4 <= end;) { // champ étendu Zip64 (id 1) : seules les valeurs saturées y figurent
      const id = v.getUint16(x, true), lim = Math.min(x + 4 + v.getUint16(x + 2, true), end);
      if (id === 1) {
        let q = x + 4;
        if (usize === 0xffffffff && q + 8 <= lim) { usize = u64(v, q); q += 8; }
        if (csize === 0xffffffff && q + 8 <= lim) { csize = u64(v, q); q += 8; }
        if (off === 0xffffffff && q + 8 <= lim) off = u64(v, q);
      }
      x = lim;
    }
    p += 46 + nl + xl + cl;
    if (isDir(raw)) continue;
    const path = norm(raw);
    if (!path || junk(path)) continue;
    if (flags & 1) throw new Error('Archive chiffrée : exporte-la sans mot de passe.');
    if (method !== 0 && method !== 8) continue; // méthode inconnue : entrée sautée
    if (off + 30 > n || v.getUint32(off, true) !== 0x04034b50) return bad();
    const s = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    if (s + csize > n) return bad();
    const d = b.subarray(s, s + csize);
    out.push({ path, bytes: method ? await inflate(d) : d });
  }
  return out;
}

// ---------- TAR ----------
const cstr = (b: Uint8Array, o: number, l: number): string => { const s = b.subarray(o, o + l), z = s.indexOf(0); return td.decode(z < 0 ? s : s.subarray(0, z)); };
/** Nombre octal (ou base 256 GNU si le bit de poids fort est mis). */
const num = (b: Uint8Array, o: number, l: number): number => {
  if ((b[o] ?? 0) & 0x80) { let x = (b[o] ?? 0) & 0x7f; for (let i = 1; i < l; i++) x = x * 256 + (b[o + i] ?? 0); return x; }
  return parseInt(cstr(b, o, l).trim() || '0', 8) || 0;
};
/** Clé « path » d'un en-tête pax (« <longueur> clé=valeur\n », longueur en octets). */
const paxPath = (d: Uint8Array): string | undefined => {
  let r: string | undefined;
  for (let i = 0; i < d.length;) {
    const sp = d.indexOf(32, i); if (sp < 0) break;
    const len = parseInt(td.decode(d.subarray(i, sp)), 10); if (!(len > 0)) break;
    const rec = td.decode(d.subarray(sp + 1, i + len)).replace(/\n$/, ''), eq = rec.indexOf('=');
    if (eq > 0 && rec.slice(0, eq) === 'path') r = rec.slice(eq + 1);
    i += len;
  }
  return r;
};

export function untar(b: Uint8Array): Entry[] {
  const out: Entry[] = [];
  let long = '', pax = '', zeros = 0;
  for (let o = 0; o + 512 <= b.length;) {
    const h = b.subarray(o, o + 512);
    if (h.every(x => x === 0)) { o += 512; if (++zeros === 2) break; continue; }
    zeros = 0;
    const size = num(h, 124, 12), type = h[156];
    if (o + 512 + size > b.length) throw new Error('Archive tar illisible.');
    const d = b.subarray(o + 512, o + 512 + size);
    o += 512 + Math.ceil(size / 512) * 512;
    if (type === 76) { long = cstr(d, 0, d.length); continue; } // 'L' : nom long GNU pour l'en-tête suivant
    if (type === 120) { pax = paxPath(d) ?? pax; continue; } // 'x' : en-tête pax pour l'en-tête suivant
    if (type === 48 || type === 0) { // fichier ordinaire
      const posix = cstr(h, 257, 6) === 'ustar' && h[262] === 0, prefix = posix ? cstr(h, 345, 155) : '', name = cstr(h, 0, 100);
      const raw = pax || long || (prefix ? `${prefix}/${name}` : name);
      if (!isDir(raw)) { const path = norm(raw); if (path && !junk(path)) out.push({ path, bytes: d }); }
    }
    long = pax = '';
  }
  return out;
}
