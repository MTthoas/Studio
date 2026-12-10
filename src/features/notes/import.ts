// Import de notes venues d'autres outils : Markdown (Obsidian, Logseq, Bear, Joplin, Notion, Craft, Apple Notes via exporteurs),
// HTML (Notion, Google Keep, OneNote, pages web), Evernote (.enex), Word/OneNote/Google Docs (.docx), OPML (Workflowy, Dynalist),
// CSV (bases Notion), JSON (Google Keep, Simplenote, Standard Notes, Roam, Day One), Joplin (.jex), archives .zip et dossiers.
// `convert` ne touche pas au stockage : app.ts enregistre le résultat (store.importNotes) ; les sauvegardes Studio restent à part.
import { unzip, untar, isZip, isTar, type Entry } from '../../lib/unzip.ts';
import { md5 } from '../../lib/md5.ts';
import { htmlToMarkdown, htmlTitle, enmlToMarkdown, docxToMarkdown, table, tidy } from './import-html.ts';

export interface Imported { title: string; body: string; created?: number; updated?: number; pinned?: boolean; tags?: string[] }
/** Fichier à importer ; `time` : date de modification connue ; `top` : choisi tel quel (ni dans une archive, ni dans un dossier). */
export interface Source extends Entry { time?: number; top?: boolean }
/** Image d'un export → src à écrire dans la note (data: réduite), ou null si illisible. */
export type ImageFn = (bytes: Uint8Array, name: string) => Promise<string | null>;
export interface Result { notes: Imported[]; studio: string[]; skipped: string[] }


const td = new TextDecoder();
const text = (b: Uint8Array): string => td.decode(b).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const ext = (p: string): string => /\.([a-z0-9]+)$/i.exec(p)?.[1]?.toLowerCase() ?? '';
const base = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
const stem = (p: string): string => base(p).replace(/\.[a-z0-9]+$/i, '');
const dir = (p: string): string => p.slice(0, p.lastIndexOf('/') + 1);
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic', 'heif', 'avif', 'tif', 'tiff']);
const MD = new Set(['md', 'markdown', 'mdown', 'txt', 'text']);
const ARCHIVE = new Set(['zip', 'bear2bk', 'textpack', 'jex', 'tar']);
/** Dossiers de configuration ou de corbeille des outils, jamais des notes. */
const junk = (p: string): boolean => p.split('/').some((s, i, a) => (s.startsWith('.') && i < a.length - 1) || s === 'node_modules' || s === '.DS_Store')
  || /(^|\/)logseq\/(bak|\.recycle|version-files)\//.test(p) || /(^|\/)(logseq\/(config|custom)\.|\.obsidian\/)/.test(p);

/** Titre lisible d'un nom de fichier : sans l'identifiant de Notion (32 hex) ni le format de date de Logseq. */
export const cleanTitle = (s: string): string => s.replace(/\s+[0-9a-f]{32}$/i, '').replace(/^(\d{4})_(\d{2})_(\d{2})$/, '$1-$2-$3').trim();

/** Date en ms depuis un nombre (s, ms ou µs) ou un texte (ISO, Evernote `20201231T235959Z`). */
export function when(v: unknown): number | undefined {
  if (typeof v === 'number' && isFinite(v) && v > 0) return v > 1e14 ? Math.round(v / 1000) : v > 1e11 ? v : v * 1000;
  if (typeof v !== 'string' || !v.trim()) return undefined;
  const s = v.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return when(Number(s));
  const c = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s);
  const t = Date.parse(c ? `${c[1]}-${c[2]}-${c[3]}T${c[4]}:${c[5]}:${c[6]}Z` : s);
  return isNaN(t) ? undefined : t;
}

/** Sans le titre répété en tête (Word, pages HTML) : Studio l'affiche déjà. */
const noTitle = (md: string, title: string): string => { const m = /^#{1,3} (.+)\n*/.exec(md); return m && m[1]!.trim() === title.trim() ? md.slice(m[0].length) : md; };
/** Étiquettes d'une note Google Keep exportée en HTML. */
const keepLabels = (html: string): string[] => [...html.matchAll(/class="label-name">([^<]+)</g)].map(m => m[1]!.trim());

/** Tag au format de Studio (`#mot`, `#a/b`) ; vide s'il n'en reste rien. */
export const tagOf = (t: string): string => t.trim().replace(/^#+/, '').replace(/\s+/g, '-').replace(/[^\p{L}\d_/-]/gu, '').replace(/^[-_/]+|[-_/]+$/g, '');
/** Ajoute en fin de note les tags absents du texte. */
export function withTags(body: string, tags: string[] = []): string {
  const have = new Set([...body.matchAll(/#([\p{L}\d_/-]+)/gu)].map(m => m[1]!.toLowerCase()));
  const add = [...new Set(tags.map(tagOf).filter(t => t && !have.has(t.toLowerCase())))];
  return add.length ? `${body}${body ? '\n\n' : ''}${add.map(t => '#' + t).join(' ')}` : body;
}

// ---------- Markdown ----------
/** Valeur d'une propriété YAML simple : `[a, b]`, `"x"`, ou texte. */
const yamlVal = (v: string): string | string[] => {
  v = v.trim();
  if (/^\[.*\]$/.test(v)) return v.slice(1, -1).split(',').map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
  if (/^".*"$/.test(v)) { try { return String(JSON.parse(v)); } catch { /* valeur brute */ } }
  return v.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, "$1").replace(/''/g, "'");
};
const list = (v: string | string[] | undefined): string[] => v == null ? [] : Array.isArray(v) ? v : v.split(/[,\s]+/).filter(Boolean);

/** Note Markdown : en-tête YAML (Obsidian, Joplin, Studio), propriétés Logseq (`clé:: valeur`), titre `# ` en première ligne. */
export function parseMarkdown(name: string, raw: string): Imported {
  let body = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), title = '';
  const props: Record<string, string | string[]> = {};
  const fm = /^---\n([\s\S]*?)\n---[ \t]*(\n|$)/.exec(body);
  if (fm) {
    body = body.slice(fm[0].length);
    let key = '';
    for (const l of fm[1]!.split('\n')) {
      const item = /^\s+-\s+(.*)$/.exec(l);
      if (item && key) { const cur = props[key]; props[key] = [...(Array.isArray(cur) ? cur : cur ? [cur] : []), String(yamlVal(item[1]!))]; continue; }
      const m = /^([\w -]+?):\s*(.*)$/.exec(l); if (!m) continue;
      key = m[1]!.toLowerCase().replace(/[ -]/g, '_'); props[key] = yamlVal(m[2]!);
    }
  }
  // Logseq : propriétés de page en tête (`title:: …`), identifiants de bloc partout.
  const lp = /^(?:[\w-]+:: .*\n?)+/.exec(body);
  if (lp) {
    for (const l of lp[0].split('\n')) { const m = /^([\w-]+):: (.*)$/.exec(l); if (m) props[m[1]!.toLowerCase()] ??= m[1] === 'tags' ? m[2]!.split(',').map(s => s.trim().replace(/^\[\[|\]\]$/g, '')) : m[2]!; }
    body = body.slice(lp[0].length);
  }
  body = body.replace(/^[ \t]*(?:id|collapsed):: .*\n?/gm, '');
  const s = (k: string): string => { const v = props[k]; return Array.isArray(v) ? v.join(' ') : v ?? ''; };
  title = s('title');
  body = body.replace(/^\n+/, '');
  const h = /^#\s+(.+)\n?/.exec(body);
  if (h && (!title || h[1]!.trim() === title)) { title = h[1]!.trim(); body = body.slice(h[0].length).replace(/^\n+/, ''); }
  return {
    title: title || cleanTitle(stem(name)),
    body: body.replace(/\s+$/, ''),
    created: when(s('created') || s('date') || s('created_at') || s('creation_date') || s('created_time')),
    updated: when(s('updated') || s('modified') || s('updated_at') || s('last_modified') || s('updated_time')),
    tags: [...list(props.tags), ...list(props.tag), ...list(props.keywords)],
  };
}

// ---------- JSON des autres outils ----------
type O = Record<string, unknown>;
const obj = (v: unknown): O => v && typeof v === 'object' && !Array.isArray(v) ? v as O : {};
const arr = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const str = (v: unknown): string => typeof v === 'string' ? v : '';
/** Simplenote, Apple Notes en texte : la première ligne est le titre. */
const firstLine = (t: string): { title: string; body: string } => {
  const s = t.replace(/^\s+/, ''), i = s.indexOf('\n');
  return i < 0 ? { title: s.replace(/^#+\s*/, '').trim(), body: '' } : { title: s.slice(0, i).replace(/^#+\s*/, '').trim(), body: s.slice(i + 1).replace(/^\n+/, '').replace(/\s+$/, '') };
};
/** Puces Roam / OPML : `- texte`, enfants indentés de deux espaces. */
const bullets = (items: { text: string; done?: boolean | null; kids: unknown[] }[], depth: number, map: (k: unknown) => { text: string; done?: boolean | null; kids: unknown[] }): string[] =>
  items.flatMap(it => [`${'  '.repeat(depth)}- ${it.done != null ? `[${it.done ? 'x' : ' '}] ` : ''}${it.text.replace(/\n+/g, ' ')}`.trimEnd(), ...bullets(it.kids.map(map), depth + 1, map)]);

export interface JsonNotes { notes: (Imported & { files?: string[] })[]; studio?: boolean }
/** Reconnaît un export JSON : Google Keep, Simplenote, Standard Notes, Roam, Day One ; `studio` : sauvegarde Studio. */
export function parseJson(name: string, raw: string): JsonNotes | null {
  let d: unknown; try { d = JSON.parse(raw); } catch { return null; }
  const o = obj(d);
  if (o.app === 'carnet' || o.sealed) return { notes: [], studio: true };
  // Google Keep (Takeout) : une note par fichier.
  if ('textContent' in o || 'listContent' in o) {
    if (o.isTrashed) return { notes: [] };
    const items = arr(o.listContent).map(obj);
    const body = items.length ? items.map(i => `- [${i.isChecked ? 'x' : ' '}] ${str(i.text).replace(/\n+/g, ' ')}`).join('\n') + (str(o.textContent).trim() ? `\n\n${str(o.textContent).trim()}` : '') : str(o.textContent).trim();
    return { notes: [{ title: str(o.title).trim() || cleanTitle(stem(name)), body, created: when(o.createdTimestampUsec), updated: when(o.userEditedTimestampUsec), pinned: !!o.isPinned,
      tags: arr(o.labels).map(l => str(obj(l).name)), files: arr(o.attachments).map(a => str(obj(a).filePath)).filter(Boolean) }] };
  }
  // Simplenote.
  if (Array.isArray(o.activeNotes)) return { notes: o.activeNotes.map(obj).map(n => {
    const { title, body } = firstLine(str(n.content));
    return { title: title || 'Sans titre', body, created: when(n.creationDate), updated: when(n.lastModified), pinned: arr(n.systemTags).includes('pinned'), tags: arr(n.tags).map(str) };
  }) };
  // Standard Notes (sauvegarde décryptée).
  if (Array.isArray(o.items)) {
    const items = o.items.map(obj);
    if (items.some(i => typeof i.content === 'string' && /^00\d:/.test(i.content))) throw new Error('Sauvegarde Standard Notes chiffrée : exporte-la en version décryptée.');
    const tags = new Map<string, string[]>();
    for (const t of items.filter(i => i.content_type === 'Tag')) for (const r of arr(obj(t.content).references)) {
      const id = str(obj(r).uuid); tags.set(id, [...(tags.get(id) ?? []), str(obj(t.content).title)]);
    }
    const notes = items.filter(i => i.content_type === 'Note' && !i.deleted && !obj(i.content).trashed);
    if (notes.length || items.some(i => typeof i.content_type === 'string')) return { notes: notes.map(n => ({
      title: str(obj(n.content).title).trim() || 'Sans titre', body: str(obj(n.content).text).replace(/\s+$/, ''), created: when(n.created_at), updated: when(n.updated_at),
      pinned: !!obj(obj(obj(n.content).appData)['org.standardnotes.sn']).pinned, tags: tags.get(str(n.uuid)) ?? [] })) };
  }
  // Day One.
  if (Array.isArray(o.entries) && o.entries.some(e => 'creationDate' in obj(e))) return { notes: o.entries.map(obj).map(e => {
    const t = str(e.text).replace(/\\([.!()[\]#*_-])/g, '$1'), { title, body } = /^#/.test(t.trim()) ? firstLine(t) : { title: '', body: t.trim() };
    const created = when(e.creationDate);
    return { title: title || (created ? new Date(created).toISOString().slice(0, 10) : 'Journal'), body, created, updated: when(e.modifiedDate) ?? created, pinned: !!e.starred,
      tags: arr(e.tags).map(str), files: arr(e.photos).map(obj).map(p => `${str(p.identifier)}|${str(p.md5)}.${str(p.type) || 'jpeg'}`) };
  }) };
  // Roam : liste de pages à puces.
  if (Array.isArray(d) && d.length && d.every(p => typeof obj(p).title === 'string')) {
    const map = (k: unknown) => { const b = obj(k), s = str(b.string), m = /^\{\{\[\[(TODO|DONE)\]\]\}\}\s*/.exec(s);
      return { text: m ? s.slice(m[0].length) : s, done: m ? m[1] === 'DONE' : null, kids: arr(b.children) }; };
    return { notes: d.map(obj).map(p => ({ title: str(p.title), body: bullets(arr(p.children).map(map), 0, map).join('\n'), created: when(p['create-time']), updated: when(p['edit-time']) })) };
  }
  return null;
}

// ---------- CSV (bases Notion, tableurs) ----------
export function parseCsv(raw: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  const sep = (raw.split('\n')[0] ?? '').split(';').length > (raw.split('\n')[0] ?? '').split(',').length ? ';' : ',';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (q) { if (c === '"') { if (raw[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

// ---------- Joplin (.jex : éléments bruts) ----------
const JOPLIN_META = /\n\n((?:[a-z_]+: ?.*\n?)*type_: ?\d+\s*)$/;
export const isJoplinRaw = (t: string): boolean => JOPLIN_META.test(t);
export function joplinItem(t: string): { meta: Record<string, string>; content: string } {
  const m = JOPLIN_META.exec(t), meta: Record<string, string> = {};
  for (const l of (m?.[1] ?? '').split('\n')) { const x = /^([a-z_]+): ?(.*)$/.exec(l); if (x) meta[x[1]!] = x[2]!; }
  return { meta, content: m ? t.slice(0, m.index) : t };
}

// ---------- Ensemble ----------
/** Ouvre les archives (zip, bear2bk, textpack, jex, tar), y compris imbriquées (Notion découpe ses exports en parties). */
export async function expand(list: Source[], depth = 0): Promise<Source[]> {
  const out: Source[] = [];
  for (const s of list) {
    const e = ext(s.path);
    const arch = depth < 4 && e !== 'docx' && (ARCHIVE.has(e) || (e !== 'jex' && isZip(s.bytes)) || isTar(s.bytes));
    if (!arch) { out.push(s); continue; }
    const pre = s.top ? '' : dir(s.path);
    const inner = isZip(s.bytes) ? await unzip(s.bytes) : untar(s.bytes);
    // Une archive d'un seul dossier (Notion, Bear) garde ses chemins ; sinon on la range sous son nom, pour ses liens relatifs.
    out.push(...await expand(inner.map(x => ({ path: `${pre}${e === 'textpack' ? stem(s.path) + '.textbundle/' : ''}${x.path}`, bytes: x.bytes, time: s.time })), depth + 1));
  }
  return out;
}

/** Convertit un ensemble de fichiers (archives déjà ouvertes par `expand`) en notes ; les images passent par `image`. */
export async function convert(all: Source[], image: ImageFn): Promise<Result> {
  const files = all.filter(s => !junk(s.path));
  const byPath = new Map(files.map(f => [f.path.toLowerCase(), f]));
  const byName = new Map<string, Source>(); for (const f of files) if (!byName.has(base(f.path).toLowerCase())) byName.set(base(f.path).toLowerCase(), f);
  const res: Result = { notes: [], studio: [], skipped: [] };
  type Pending = Imported & { path: string; kind: 'md' | 'html' | 'done'; src?: string };
  const pend: Pending[] = [];
  const cache = new Map<Source, Promise<string | null>>();
  const img = (f: Source | undefined): Promise<string | null> => {
    if (!f || !IMAGE.has(ext(f.path))) return Promise.resolve(null);
    let p = cache.get(f); if (!p) { p = image(f.bytes, base(f.path)).catch(() => null); cache.set(f, p); } return p;
  };
  const resolve = (from: string, ref: string): Source | undefined => {
    let r = ref.replace(/^<|>$/g, '').split(/[?#]/)[0] ?? ''; try { r = decodeURIComponent(r); } catch { /* tel quel */ }
    if (!r || /^[a-z][\w+.-]*:/i.test(r)) return undefined;
    const parts = (r.startsWith('/') ? r.slice(1) : dir(from) + r).split('/'), out: string[] = [];
    for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
    return byPath.get(out.join('/').toLowerCase()) ?? byName.get(base(r).toLowerCase());
  };

  // Joplin : les éléments bruts se répondent par identifiant.
  const jop = files.filter(f => ext(f.path) === 'md' && /(^|\/)[0-9a-f]{32}\.md$/.test(f.path)).map(f => ({ f, t: text(f.bytes) })).filter(x => isJoplinRaw(x.t)).map(x => ({ ...x, ...joplinItem(x.t) }));
  const jopIds = new Set(jop.map(x => x.f));
  if (jop.length) {
    const titles = new Map(jop.map(x => [x.meta.id ?? '', x.content.split('\n')[0]!.trim()]));
    const res4 = new Map(jop.filter(x => x.meta.type_ === '4').map(x => [x.meta.id ?? '', files.find(f => f.path.includes('resources/' + x.meta.id))]));
    const tagsOf = new Map<string, string[]>();
    for (const x of jop.filter(j => j.meta.type_ === '6')) tagsOf.set(x.meta.note_id ?? '', [...(tagsOf.get(x.meta.note_id ?? '') ?? []), titles.get(x.meta.tag_id ?? '') ?? '']);
    for (const x of jop.filter(j => j.meta.type_ === '1')) {
      const { title, body } = firstLine(x.content);
      let md = body;
      const refs = [...md.matchAll(/(!?)\[([^\]\n]*)\]\(:\/([0-9a-f]{32})\)/g)];
      for (const r of refs) {
        const id = r[3]!, f = res4.get(id), src = r[1] ? await img(f) : null;
        md = md.replace(r[0], src ? `![${r[2]}](${src})` : titles.has(id) && !res4.has(id) ? `[[${titles.get(id)}]]` : r[2] ?? '');
      }
      res.notes.push({ title: title || 'Sans titre', body: withTags(md, tagsOf.get(x.meta.id ?? '')), created: when(x.meta.user_created_time || x.meta.created_time), updated: when(x.meta.user_updated_time || x.meta.updated_time) });
    }
  }

  const jsonStems = new Set(files.filter(f => ext(f.path) === 'json').map(f => f.path.slice(0, -5).toLowerCase()));
  for (const f of files) {
    if (jopIds.has(f)) continue;
    const e = ext(f.path), name = base(f.path);
    try {
      if (MD.has(e)) {
        if (/(^|\/)(info\.json|readme\.txt)$/i.test(f.path) && !f.top) continue;
        const tb = /([^/]+)\.textbundle\/text\.[a-z]+$/i.exec(f.path);
        if (/\.textbundle\//i.test(f.path) && !tb) continue;
        const n = parseMarkdown(tb ? tb[1]! + '.md' : name, text(f.bytes));
        pend.push({ ...n, path: f.path, kind: 'md', created: n.created ?? f.time, updated: n.updated ?? f.time });
      } else if (e === 'html' || e === 'htm') {
        if (jsonStems.has(f.path.replace(/\.html?$/i, '').toLowerCase())) continue; // Google Keep : le JSON voisin est plus fidèle
        const t = text(f.bytes);
        pend.push({ title: cleanTitle(htmlTitle(t) || stem(name)), body: '', src: t, tags: keepLabels(t), path: f.path, kind: 'html', created: f.time, updated: f.time });
      } else if (e === 'enex') {
        res.notes.push(...await enex(text(f.bytes), image));
      } else if (e === 'json') {
        if (/(^|\/)(info|metadata|manifest|package)\.json$/i.test(f.path)) continue;
        const t = text(f.bytes), j = parseJson(name, t);
        if (j?.studio) { res.studio.push(t); continue; }
        if (!j) { if (f.top) res.skipped.push(name); continue; }
        for (const n of j.notes) {
          let body = n.body;
          for (const p of n.files ?? []) {
            const [id, file] = p.includes('|') ? p.split('|') as [string, string] : ['', p];
            const g = resolve(f.path, file) ?? resolve(f.path, file.replace(/\.jpe?g$/i, m => m === '.jpg' ? '.jpeg' : '.jpg')) ?? byName.get(base(file).toLowerCase());
            const src = await img(g);
            if (id) body = body.replace(new RegExp(`!\\[[^\\]]*\\]\\(dayone-moment://${id}\\)`, 'g'), src ? `![](${src})` : '');
            else if (src) body += `${body ? '\n\n' : ''}![](${src})`;
          }
          res.notes.push({ ...n, body: withTags(body.replace(/!\[[^\]]*\]\(dayone-moment:\/\/[^)]*\)/g, ''), n.tags), files: undefined } as Imported);
        }
      } else if (e === 'opml') {
        res.notes.push(opml(name, text(f.bytes)));
      } else if (e === 'csv') {
        if (/_all\.csv$/i.test(name)) continue; // Notion : doublon de la vue filtrée
        const t = table(parseCsv(text(f.bytes)));
        if (t) res.notes.push({ title: cleanTitle(stem(name)), body: t, created: f.time, updated: f.time });
      } else if (e === 'docx') {
        const parts = new Map((await unzip(f.bytes)).map(x => [x.path, x.bytes]));
        const body = await docxToMarkdown(p => parts.get(p), (b, n) => image(b, n));
        res.notes.push({ title: cleanTitle(stem(name)), body: noTitle(body, cleanTitle(stem(name))), created: f.time, updated: f.time });
      } else if (f.top) res.skipped.push(name);
    } catch (err) { res.skipped.push(`${name} (${err instanceof Error ? err.message : String(err)})`); }
  }

  // Liens entre notes du même export → [[Titre]] ; images relatives → images de la note.
  const titleOf = new Map(pend.map(p => [p.path.toLowerCase(), p.title]));
  const link = (from: string, href: string, label: string): string | null => {
    const f = resolve(from, href); if (!f) return null;
    const t = titleOf.get(f.path.toLowerCase()); if (!t) return null;
    return label && label !== t && !/^https?:/.test(label) ? `[[${t}|${label}]]` : `[[${t}]]`;
  };
  for (const p of pend) {
    let body = p.body;
    if (p.kind === 'html') {
      const imgs: Source[] = [];
      body = htmlToMarkdown(p.src ?? '', {
        image: (src) => { if (/^https?:/i.test(src)) return src; const f = resolve(p.path, src); if (!f) return null; imgs.push(f); return `import-img-${imgs.length - 1}`; },
        link: (href, label) => link(p.path, href, label),
      });
      const srcs = await Promise.all(imgs.map(img));
      body = noTitle(body.replace(/!\[([^\]]*)\]\(import-img-(\d+)\)/g, (_, alt: string, i: string) => srcs[+i] ? `![${alt}](${srcs[+i]})` : alt), p.title);
    } else body = await rewrite(body, p.path, resolve, img, link);
    res.notes.push({ title: p.title, body: withTags(tidy(body), p.tags), created: p.created, updated: p.updated, pinned: p.pinned });
  }
  return res;
}

/** Remplace hors des blocs de code. */
async function outsideCode(md: string, f: (s: string) => Promise<string>): Promise<string> {
  const parts = md.split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?\n(?:```|~~~)[ \t]*$)/m);
  for (let i = 0; i < parts.length; i += 2) parts[i] = await f(parts[i]!);
  return parts.join('');
}
async function replaceAsync(s: string, re: RegExp, f: (m: RegExpExecArray) => Promise<string>): Promise<string> {
  const ms = [...s.matchAll(re)]; if (!ms.length) return s;
  const reps = await Promise.all(ms.map(m => f(m as RegExpExecArray)));
  let out = '', last = 0;
  ms.forEach((m, i) => { out += s.slice(last, m.index) + reps[i]; last = (m.index ?? 0) + m[0].length; });
  return out + s.slice(last);
}

/** Markdown d'un export : embeds Obsidian, images relatives, liens vers d'autres notes de l'export. */
async function rewrite(md: string, path: string, resolve: (from: string, ref: string) => Source | undefined, img: (f: Source | undefined) => Promise<string | null>,
  link: (from: string, href: string, label: string) => string | null): Promise<string> {
  return outsideCode(md, async s => {
    s = await replaceAsync(s, /!\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g, async m => {
      const target = m[1]!.trim();
      if (IMAGE.has(ext(target))) { const src = await img(resolve(path, target)); return src ? `![](${src})` : ''; }
      return /\.[a-z0-9]{2,4}$/i.test(target) && !MD.has(ext(target)) ? base(target) : `[[${cleanTitle(stem(target + '.md'))}]]`;
    });
    s = await replaceAsync(s, /!\[([^\]\n]*)\]\((<[^>\n]+>|[^)\s]+)(?:\s+"[^"\n]*")?\)/g, async m => {
      const ref = m[2]!.replace(/^<|>$/g, '');
      if (/^(https?:|data:)/i.test(ref)) return m[0];
      const src = await img(resolve(path, ref)); return src ? `![${m[1]}](${src})` : m[1] ?? '';
    });
    s = await replaceAsync(s, /<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi, async m => {
      if (/^https?:/i.test(m[1]!)) return `![](${m[1]})`;
      const src = await img(resolve(path, m[1]!)); return src ? `![](${src})` : '';
    });
    s = s.replace(/(^|[^!])\[([^\]\n]+)\]\((<[^>\n]+>|[^)\s]+)(?:\s+"[^"\n]*")?\)/g, (m, pre: string, label: string, href: string) => {
      if (/^[a-z][\w+.-]*:/i.test(href) || href.startsWith('#')) return m;
      const l = link(path, href, label); return l ? pre + l : resolve(path, href) ? pre + label : m;
    });
    // [[Note#titre|alias]] et [[dossier/Note]] : Studio relie par titre seul.
    return s.replace(/\[\[([^\]|#\n]*?)(#[^\]|\n]*)?(\|[^\]\n]+)?\]\]/g, (m, t: string, _h: string | undefined, a: string | undefined) => t ? `[[${cleanTitle(base(t))}${a ?? ''}]]` : m);
  });
}

// ---------- Evernote ----------
const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s.replace(/\s+/g, '')), c => c.charCodeAt(0));
async function enex(xml: string, image: ImageFn): Promise<Imported[]> {
  const d = new DOMParser().parseFromString(xml, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('fichier Evernote illisible');
  const out: Imported[] = [];
  for (const n of [...d.getElementsByTagName('note')]) {
    const get = (t: string): string => n.getElementsByTagName(t)[0]?.textContent ?? '';
    const media = new Map<string, Promise<string | null>>();
    for (const r of [...n.getElementsByTagName('resource')]) {
      const data = r.getElementsByTagName('data')[0]?.textContent ?? '', mime = r.getElementsByTagName('mime')[0]?.textContent ?? '';
      if (!data || !mime.startsWith('image/')) continue;
      const bytes = b64(data), name = r.getElementsByTagName('file-name')[0]?.textContent || `image.${mime.split('/')[1]}`;
      media.set(md5(bytes), image(bytes, name).catch(() => null));
    }
    const hashes: string[] = [];
    let body = enmlToMarkdown(get('content'), { image: src => { const h = src.replace(/^en-media:/, ''); if (!media.has(h)) return null; hashes.push(h); return `import-img-${hashes.length - 1}`; } });
    const srcs = await Promise.all(hashes.map(h => media.get(h)!));
    body = body.replace(/!\[([^\]]*)\]\(import-img-(\d+)\)/g, (_, alt: string, i: string) => srcs[+i] ? `![${alt}](${srcs[+i]})` : '');
    const url = n.getElementsByTagName('source-url')[0]?.textContent ?? '';
    if (/^https?:/.test(url)) body += `\n\nSource : ${url}`;
    out.push({ title: get('title').trim() || 'Sans titre', body: withTags(tidy(body), [...n.getElementsByTagName('tag')].map(t => t.textContent ?? '')), created: when(get('created')), updated: when(get('updated')) });
  }
  return out;
}

// ---------- OPML (Workflowy, Dynalist, outils de plans) ----------
function opml(name: string, xml: string): Imported {
  const d = new DOMParser().parseFromString(xml, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('OPML illisible');
  const map = (k: unknown) => { const e = k as Element, note = e.getAttribute('_note');
    return { text: (e.getAttribute('text') ?? '').replace(/<[^>]+>/g, '') + (note ? ` — ${note.replace(/\s+/g, ' ')}` : ''), done: e.getAttribute('_complete') === 'true' ? true : null,
      kids: [...e.children].filter(c => c.localName === 'outline') }; };
  const body = d.getElementsByTagName('body')[0];
  const tops = body ? [...body.children].filter(c => c.localName === 'outline') : [];
  return { title: (d.getElementsByTagName('title')[0]?.textContent ?? '').trim() || cleanTitle(stem(name)), body: bullets(tops.map(map), 0, map).join('\n') };
}

// ---------- Fichiers du navigateur ----------
/** Fichiers choisis ou déposés (avec leur chemin dans un dossier choisi), archives ouvertes. */
export async function sources(files: { file: File; path?: string }[]): Promise<Source[]> {
  const list = await Promise.all(files.map(async ({ file, path }) => ({ path: path || file.webkitRelativePath || file.name, bytes: new Uint8Array(await file.arrayBuffer()), time: file.lastModified || undefined, top: !path && !file.webkitRelativePath })));
  return expand(list);
}

/** Fichiers d'un dépôt, dossiers parcourus (à appeler pendant l'événement `drop`). */
export function dropped(dt: DataTransfer): Promise<{ file: File; path?: string }[]> {
  const entries = [...dt.items].map(i => i.kind === 'file' ? i.webkitGetAsEntry?.() : null).filter((e): e is FileSystemEntry => !!e);
  if (!entries.some(e => e.isDirectory)) return Promise.resolve([...dt.files].map(file => ({ file })));
  const out: { file: File; path?: string }[] = [];
  const walk = async (e: FileSystemEntry, root: boolean): Promise<void> => {
    if (e.isFile) { const file = await new Promise<File>((res, rej) => (e as FileSystemFileEntry).file(res, rej)); out.push({ file, path: root ? undefined : e.fullPath.replace(/^\//, '') }); return; }
    const r = (e as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => r.readEntries(res, rej)); // par lots de 100
      if (!batch.length) break;
      for (const k of batch) await walk(k, false);
    }
  };
  return Promise.all(entries.map(e => walk(e, true))).then(() => out);
}
