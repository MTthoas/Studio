// HTML, ENML (Evernote) et DOCX (Word, OneNote, Google Docs) → Markdown de l'éditeur de notes (blocks.ts).
// Le HTML est lu par un DOMParser : document inerte, rien ne s'exécute ni ne se charge ; on ne garde que du texte réécrit.

export interface MdOpts {
  /** Src à écrire pour une image (null : retirée). Par défaut, seules les images http(s) restent. */
  image?: (src: string, alt: string) => string | null;
  /** Markdown complet d'un lien (ex. `[[Titre]]`), ou null pour le lien par défaut. */
  link?: (href: string, text: string) => string | null;
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'SVG', 'MATH', 'SELECT', 'TEXTAREA', 'BUTTON', 'META', 'LINK']);
const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'BODY', 'EN-NOTE',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'HR', 'DETAILS', 'SUMMARY', 'DL', 'DT', 'DD', 'ADDRESS', 'CENTER']);
const IMG = '\u0001';

const tag = (n: Node): string => n instanceof Element ? n.tagName.toUpperCase() : '';
const isBlock = (n: Node): boolean => BLOCK.has(tag(n)) || (n instanceof Element && n.tagName.toUpperCase() === 'IMG' && !!n.closest('figure'));
const hasBlock = (el: Element): boolean => [...el.childNodes].some(k => isBlock(k) && !SKIP.has(tag(k)));
const cls = (el: Element, c: string): boolean => el.classList?.contains(c) ?? false;
const webUrl = (u: string): boolean => /^(https?:|mailto:)/i.test(u.trim());
const urlOut = (u: string): string => u.trim().replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');

/** Entoure de marques en gardant les espaces dehors (`** a **` ne serait pas relu comme du gras). */
export function wrap(s: string, m: string): string {
  const x = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  if (!x || !x[2]) return s;
  return x[1] + x[2].split(IMG).map((p, i) => i % 2 ? `${IMG}${p}${IMG}` : p.trim() ? `${m}${p}${m}` : p).join('') + x[3];
}

/** Une ligne de tableau : cellules sur une ligne, `|` échappé. */
export const row = (cells: string[]): string => `| ${cells.map(c => c.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()).join(' | ')} |`;
export function table(rows: string[][]): string {
  const w = Math.max(...rows.map(r => r.length)); if (!rows.length || !w) return '';
  const full = rows.map(r => [...r, ...Array<string>(w - r.length).fill('')]);
  return [row(full[0]), row(Array<string>(w).fill('---')), ...full.slice(1).map(row)].join('\n');
}
/** Texte d'un paragraphe : un `#` en tête ferait un titre. */
const para = (s: string): string => s.replace(/^#/, '\\#');
/** Lignes vides réduites, espaces de fin retirés. */
export const tidy = (md: string): string => md.split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

function styled(el: Element, inner: string): string {
  const st = (el.getAttribute('style') ?? '').toLowerCase();
  if (!st) return inner;
  if (/font-weight\s*:\s*(bold|[6-9]00)/.test(st)) inner = wrap(inner, '**');
  if (/font-style\s*:\s*italic/.test(st)) inner = wrap(inner, '*');
  if (/text-decoration[^;]*line-through/.test(st)) inner = wrap(inner, '~~');
  return inner;
}

class Conv {
  private o: MdOpts;
  constructor(o: MdOpts = {}) { this.o = o; }

  img(el: Element): string {
    const src = el.getAttribute('src') ?? '', alt = (el.getAttribute('alt') ?? '').replace(/[[\]\n]/g, ' ').trim();
    const out = this.o.image ? this.o.image(src, alt) : webUrl(src) ? src : null;
    return out ? `${IMG}![${alt}](${urlOut(out)})${IMG}` : '';
  }

  inline(n: Node, pre = false): string {
    if (n.nodeType === 3) return pre ? n.textContent ?? '' : (n.textContent ?? '').replace(/[\s ]+/g, ' ');
    if (!(n instanceof Element)) return '';
    const t = tag(n);
    if (SKIP.has(t) || t === 'INPUT') return '';
    if (t === 'BR') return '\n';
    if (t === 'IMG') return this.img(n);
    const inner = [...n.childNodes].map(k => this.inline(k, pre)).join('');
    switch (t) {
      case 'STRONG': case 'B': return /font-weight\s*:\s*(normal|400)/i.test(n.getAttribute('style') ?? '') ? inner : wrap(inner, '**');
      case 'EM': case 'I': case 'CITE': return wrap(inner, '*');
      case 'S': case 'DEL': case 'STRIKE': return wrap(inner, '~~');
      case 'MARK': return wrap(inner, '==');
      case 'U': case 'INS': return inner.trim() ? inner.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1<u>$2</u>$3') : inner;
      case 'CODE': case 'KBD': case 'SAMP': case 'TT': return inner.trim() && !inner.includes('`') ? `\`${inner.replace(/\n/g, ' ')}\`` : inner;
      case 'A': {
        const href = n.getAttribute('href') ?? '', text = inner.replace(/\s+/g, ' ').trim();
        if (inner.includes(IMG) && !text.replace(new RegExp(`${IMG}[^${IMG}]*${IMG}`, 'g'), '').trim()) return inner; // lien autour d'une image
        const custom = href && this.o.link ? this.o.link(href, text) : null;
        if (custom != null) return custom;
        if (!webUrl(href) || !text) return text || (webUrl(href) ? href : '');
        return text === href ? href : `[${text.replace(/[[\]]/g, '')}](${urlOut(href)})`;
      }
      default: return styled(n, inner);
    }
  }

  /** Case cochée ou non en tête d'un élément (input, Notion, Keep, Evernote converti, caractères ☐ ☑). */
  check(el: Element): boolean | null {
    const box = el.querySelector(':scope > input[type=checkbox], :scope > div.checkbox, :scope > span.bullet, :scope > p > input[type=checkbox]');
    if (box) {
      if (box instanceof HTMLInputElement) return box.checked || box.hasAttribute('checked');
      if (cls(box, 'checkbox')) return cls(box, 'checkbox-on');
      const b = box.textContent?.trim() ?? '';
      if (/^[☐☑☒✓✔]$/.test(b)) return b !== '☐';
    }
    if (cls(el, 'checked')) return true;
    if (el.getAttribute('data-checked') != null) return el.getAttribute('data-checked') === 'true';
    return null;
  }

  text(el: Element): string {
    return [...el.childNodes].filter(k => !(k instanceof Element && (cls(k, 'bullet') || cls(k, 'checkbox')))).map(k => this.inline(k)).join('');
  }

  /** Puces de liste ; une liste mal imbriquée (`<ul><li/><ul>…</ul></ul>`) descend d'un niveau. */
  list(el: Element, depth: number): string[] {
    const out: string[] = [], ol = tag(el) === 'OL', pad = '  '.repeat(depth);
    let num = Number(el.getAttribute('start') ?? 1) || 1;
    const todo = cls(el, 'to-do-list') || cls(el, 'checklist');
    for (const k of el.children) {
      const t = tag(k);
      if (t === 'UL' || t === 'OL') { out.push(...this.list(k, depth + 1)); continue; }
      if (t !== 'LI') { const s = this.inline(k).trim(); if (s) out.push(`${pad}- ${s}`); continue; }
      let done = this.check(k);
      const parts: string[] = [], subs: string[] = [], imgs: string[] = [];
      for (const c of k.childNodes) {
        const ct = tag(c);
        if (ct === 'UL' || ct === 'OL') { subs.push(...this.list(c as Element, depth + 1)); continue; }
        if (c instanceof Element && (cls(c, 'bullet') || cls(c, 'checkbox'))) continue;
        if (c instanceof Element && ct !== 'IMG' && hasBlock(c)) {
          // Bloc dans un item (Notion, Keep) : ses sous-listes descendent, le reste rejoint le texte.
          for (const g of c.childNodes) {
            const gt = tag(g);
            if (gt === 'UL' || gt === 'OL') subs.push(...this.list(g as Element, depth + 1));
            else parts.push(this.inline(g));
          }
          continue;
        }
        parts.push(this.inline(c));
      }
      let text = parts.join(' ').replace(new RegExp(`${IMG}([^${IMG}]*)${IMG}`, 'g'), (_, i: string) => { imgs.push(i); return ' '; })
        .replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
      const mark = /^\[([ xX])\]\s+/.exec(text) ?? /^([☐☑☒✓✔])\s*/.exec(text);
      if (done == null && mark) { done = !/[ ☐]/.test(mark[1]); text = text.slice(mark[0].length); }
      if (done == null && todo) done = false;
      if (text || subs.length) out.push(`${pad}${done != null ? `- [${done ? 'x' : ' '}]` : ol ? `${num++}.` : '-'} ${text}`.trimEnd());
      out.push(...subs, ...imgs);
    }
    return out;
  }

  /** Blocs Markdown d'un conteneur ; les `div` d'une ligne (Evernote, Apple Notes) se suivent dans un même paragraphe. */
  blocks(parent: Node): string[] {
    const out: string[] = [];
    let run = '', lines: string[] = [], listEnd = -1;
    const emit = (s: string): void => {
      for (const [i, p] of s.split(IMG).entries()) {
        const t = i % 2 ? p : tidy(p.split('\n').map(l => l.trim()).join('\n'));
        if (t) out.push(i % 2 ? t : para(t));
      }
    };
    const flushLines = (): void => { if (lines.length) emit(lines.join('\n')); lines = []; };
    const flushRun = (): void => { if (run.trim()) { flushLines(); emit(run); } run = ''; };
    for (const n of parent.childNodes) {
      if (!isBlock(n)) { run += this.inline(n); continue; }
      flushRun();
      const el = n as Element, t = tag(el);
      if (SKIP.has(t)) continue;
      if (cls(el, 'title') || cls(el, 'page-title') || cls(el, 'chips')) continue; // titre, étiquettes Keep : l'appelant les prend
      if ((t === 'DIV' || t === 'P') && !hasBlock(el)) {
        const done = this.check(el), s = this.text(el).trim();
        // Une liste de tâches et le texte qui la suit restent deux blocs.
        const task = (l?: string): boolean => !!l && /^- \[[ x]\] /.test(l);
        if (done != null) { if (s) { if (lines.length && !task(lines.at(-1))) flushLines(); lines.push(`- [${done ? 'x' : ' '}] ${s.replace(/\s*\n\s*/g, ' ')}`); } continue; }
        if (t === 'DIV' && !s.includes(IMG)) { if (s) { if (task(lines.at(-1))) flushLines(); lines.push(s); } else flushLines(); continue; }
        flushLines(); emit(s); continue;
      }
      flushLines();
      const b = this.block(el, t), prev = out.length;
      // Notion écrit une liste par élément : les listes qui se suivent n'en font qu'une.
      if ((t === 'UL' || t === 'OL') && b.length === 1 && listEnd === prev && prev) out[prev - 1] += '\n' + b[0];
      else out.push(...b);
      if (t === 'UL' || t === 'OL') listEnd = out.length;
    }
    flushRun(); flushLines();
    return out;
  }

  block(el: Element, t: string): string[] {
    if (/^H[1-6]$/.test(t)) {
      if (cls(el, 'page-title')) return [];
      const s = this.inline(el).replace(/\s+/g, ' ').trim(), imgs = s.split(IMG).filter((_, i) => i % 2);
      const text = s.split(IMG).filter((_, i) => !(i % 2)).join(' ').trim();
      return [...(text ? [`${'#'.repeat(Math.min(3, +t[1]))} ${text}`] : []), ...imgs];
    }
    switch (t) {
      case 'UL': case 'OL': { const l = this.list(el, 0); return l.length ? [l.join('\n')] : []; }
      case 'LI': { const ul = el.ownerDocument.createElement('ul'); ul.append(el.cloneNode(true)); const l = this.list(ul, 0); return l.length ? [l.join('\n')] : []; }
      case 'HR': return ['---'];
      case 'IMG': { const s = this.img(el).split(IMG)[1]; return s ? [s] : []; }
      case 'PRE': {
        const code = el.textContent?.replace(/\n$/, '') ?? '';
        const lang = /(?:language|lang)-([\w-]+)/.exec(el.querySelector('code')?.className ?? el.className)?.[1] ?? '';
        const fence = code.includes('```') ? '~~~' : '```';
        return code.trim() ? [`${fence}${lang}\n${code}\n${fence}`] : [];
      }
      case 'BLOCKQUOTE': case 'ASIDE': {
        const inner = this.blocks(el).join('\n\n'); if (!inner) return [];
        return [inner.split('\n').map(l => `> ${l}`.trimEnd()).join('\n')];
      }
      case 'TABLE': {
        const rows = [...el.querySelectorAll('tr')].filter(r => r.closest('table') === el)
          .map(r => [...r.children].filter(c => /^T[DH]$/.test(tag(c))).map(c => this.blocks(c).join(' ').replace(/!\[[^\]]*\]\([^)]*\)/g, '')));
        const md = table(rows.filter(r => r.length));
        return md ? [md] : [];
      }
      case 'DETAILS': {
        const sum = el.querySelector(':scope > summary'), title = sum ? this.inline(sum).replace(/\s+/g, ' ').trim() : '';
        const c = el.cloneNode(true) as Element; c.querySelector(':scope > summary')?.remove();
        const body = this.blocks(c).join('\n\n');
        return [`<details><summary>${title}</summary>\n${body ? body + '\n' : ''}</details>`];
      }
      case 'FIGURE': {
        if (cls(el, 'callout')) {
          const c = el.cloneNode(true) as Element; c.querySelectorAll('.icon').forEach(i => i.remove());
          const inner = this.blocks(c).join('\n\n'); if (!inner) return [];
          return [inner.split('\n').map((l, i) => `> ${i ? '' : '[!note] '}${l}`.trimEnd()).join('\n')];
        }
        return this.blocks(el);
      }
      case 'DT': { const s = this.inline(el).trim(); return s ? [`**${s}**`] : []; }
      default: return this.blocks(el);
    }
  }
}

const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

/** Titre d'une page HTML : `<title>`, sinon le titre de page Notion ou le premier h1 ; texte brut. */
export function htmlTitle(html: string): string {
  const d = parse(html);
  const t = d.querySelector('title')?.textContent ?? d.querySelector('h1.page-title, .title, h1')?.textContent ?? '';
  return t.replace(/\s+/g, ' ').trim();
}

export function htmlToMarkdown(html: string | Node, o?: MdOpts): string {
  const root = typeof html === 'string' ? parse(html).body : html;
  return tidy(new Conv(o).blocks(root).join('\n\n'));
}

/** ENML d'Evernote : `en-todo` → case, `en-media` → image `en-media:<hash>` (o.image décide), `en-crypt` retiré. */
export function enmlToMarkdown(enml: string, o?: MdOpts): string {
  const html = enml.replace(/<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/gi, '')
    .replace(/<en-crypt\b[\s\S]*?<\/en-crypt>/gi, '')
    .replace(/<en-todo\b([^>]*?)\/?>(?:\s*<\/en-todo>)?/gi, (_, a: string) => `<input type="checkbox"${/checked\s*=\s*["']?true/i.test(a) ? ' checked' : ''}>`)
    .replace(/<en-media\b([^>]*?)\/?>(?:\s*<\/en-media>)?/gi, (_, a: string) => {
      const h = /hash\s*=\s*["']?([0-9a-f]+)/i.exec(a)?.[1];
      return h ? `<img src="en-media:${h.toLowerCase()}" alt="">` : '';
    });
  return htmlToMarkdown(html, { ...o, image: (src, alt) => o?.image ? o.image(src, alt) : null });
}

// ---------- DOCX ----------
const kids = (el: Element | Document, name: string): Element[] => [...el.childNodes].filter((k): k is Element => k instanceof Element && k.localName === name);
const first = (el: Element, name: string): Element | undefined => kids(el, name)[0];
const val = (el: Element | undefined): string | null => el ? el.getAttribute('w:val') : null;
const on = (el: Element | undefined): boolean => !!el && !/^(0|false|none)$/i.test(val(el) ?? '');
const xml = (b: Uint8Array | undefined): Document | null => {
  if (!b) return null;
  const d = new DOMParser().parseFromString(new TextDecoder().decode(b), 'application/xml');
  return d.getElementsByTagName('parsererror').length ? null : d;
};
const desc = (el: Element | Document, name: string): Element[] => [...el.getElementsByTagName('*')].filter(e => e.localName === name);

/** Document Word (.docx, aussi l'export de OneNote et de Google Docs) → Markdown : titres, listes, gras/italique/barré, liens, images, tableaux. */
export async function docxToMarkdown(get: (path: string) => Uint8Array | undefined, image: (bytes: Uint8Array, name: string) => Promise<string | null>): Promise<string> {
  const doc = xml(get('word/document.xml'));
  if (!doc) throw new Error('Document Word illisible.');
  const levels = new Map<string, number>();
  const styles = xml(get('word/styles.xml'));
  if (styles) for (const s of desc(styles, 'style')) {
    const id = s.getAttribute('w:styleId') ?? '', name = (val(first(s, 'name')) ?? id).toLowerCase();
    const m = /^(?:heading|titre|überschrift|título|titolo|kop)\s*(\d)$/.exec(name) ?? /^heading(\d)$/i.exec(id);
    if (m) levels.set(id, Math.min(3, +m[1]!));
    else if (name === 'title' || name === 'titre') levels.set(id, 1);
    else if (name === 'subtitle' || name === 'sous-titre') levels.set(id, 2);
  }
  const bullets = new Map<string, boolean>(); // « numId:ilvl » → puce (sinon numéro)
  const numbering = xml(get('word/numbering.xml'));
  if (numbering) {
    const abs = new Map(desc(numbering, 'abstractNum').map(a => [a.getAttribute('w:abstractNumId') ?? '', a]));
    for (const n of desc(numbering, 'num')) {
      const a = abs.get(val(first(n, 'abstractNumId')) ?? ''); if (!a) continue;
      for (const l of kids(a, 'lvl')) bullets.set(`${n.getAttribute('w:numId')}:${l.getAttribute('w:ilvl')}`, val(first(l, 'numFmt')) === 'bullet');
    }
  }
  const rels = new Map<string, { target: string; external: boolean }>();
  const r = xml(get('word/_rels/document.xml.rels'));
  if (r) for (const x of desc(r, 'Relationship')) rels.set(x.getAttribute('Id') ?? '', { target: x.getAttribute('Target') ?? '', external: x.getAttribute('TargetMode') === 'External' });
  const mediaPath = (t: string): string => t.startsWith('/') ? t.slice(1) : ('word/' + t).replace(/[^/]+\/\.\.\//g, '');

  const runs = async (p: Element): Promise<string> => {
    let s = '';
    for (const k of p.childNodes) {
      if (!(k instanceof Element)) continue;
      const n = k.localName;
      if (n === 'hyperlink') {
        const inner = (await runs(k)).trim(), rel = rels.get(k.getAttribute('r:id') ?? '');
        s += rel?.external && webUrl(rel.target) && inner ? `[${inner.replace(/[[\]]/g, '')}](${urlOut(rel.target)})` : inner;
      } else if (n === 'r') {
        let t = '';
        for (const c of k.childNodes) {
          if (!(c instanceof Element)) continue;
          if (c.localName === 't') t += c.textContent ?? '';
          else if (c.localName === 'tab') t += ' ';
          else if (c.localName === 'br' || c.localName === 'cr') t += '\n';
          else if (c.localName === 'drawing' || c.localName === 'pict') {
            for (const b of [...desc(c, 'blip'), ...desc(c, 'imagedata')]) {
              const id = b.getAttribute('r:embed') ?? b.getAttribute('r:id') ?? '', rel = rels.get(id);
              const bytes = rel && !rel.external ? get(mediaPath(rel.target)) : undefined;
              const src = bytes ? await image(bytes, rel!.target.split('/').pop() ?? '') : null;
              if (src) t += `${IMG}![](${src})${IMG}`;
            }
          }
        }
        const pr = first(k, 'rPr');
        if (pr) {
          if (on(first(pr, 'b'))) t = wrap(t, '**');
          if (on(first(pr, 'i'))) t = wrap(t, '*');
          if (on(first(pr, 'strike')) || on(first(pr, 'dstrike'))) t = wrap(t, '~~');
        }
        s += t;
      } else if (n === 'sdt' || n === 'smartTag' || n === 'ins' || n === 'fldSimple') {
        const c = first(k, 'sdtContent') ?? k;
        const box = desc(k, 'checkbox')[0];
        if (box) s += on(desc(box, 'checked')[0]) ? '☑ ' : '☐ ';
        s += await runs(c);
      }
    }
    return s.replace(/\*\*\*\*|~~~~/g, '');
  };

  const out: string[] = [];
  let list: string[] = [];
  const counters = new Map<string, number>();
  const flush = (): void => { if (list.length) out.push(list.join('\n')); list = []; };
  const body = first(doc.documentElement, 'body');
  for (const el of body ? [...body.children] : []) {
    if (el.localName === 'tbl') {
      flush();
      const rows: string[][] = [];
      for (const tr of kids(el, 'tr')) {
        const cells: string[] = [];
        for (const tc of kids(tr, 'tc')) cells.push((await Promise.all(kids(tc, 'p').map(runs))).join(' ').split(IMG).filter((_, i) => !(i % 2)).join(' '));
        rows.push(cells);
      }
      const md = table(rows); if (md) out.push(md);
      continue;
    }
    if (el.localName !== 'p') continue;
    const pr = first(el, 'pPr'), style = val(pr && first(pr, 'pStyle')) ?? '', num = pr && first(pr, 'numPr');
    const raw = await runs(el), parts = raw.split(IMG), imgs = parts.filter((_, i) => i % 2);
    let text = parts.filter((_, i) => !(i % 2)).join('').trim();
    const box = /^([☐☑☒])\s*/.exec(text);
    if (num || box) {
      const id = val(first(num ?? el, 'numId')) ?? '', lvl = val(first(num ?? el, 'ilvl')) ?? '0', depth = Math.min(8, +lvl || 0);
      if (box) text = text.slice(box[0].length);
      const key = `${id}:${lvl}`, n = (counters.get(key) ?? 0) + 1; counters.set(key, n);
      for (const k of counters.keys()) if (k.startsWith(`${id}:`) && +k.split(':')[1]! > depth) counters.delete(k);
      const mark = box ? `- [${box[1] === '☐' ? ' ' : 'x'}]` : bullets.get(key) === false ? `${n}.` : '-';
      if (text) list.push(`${'  '.repeat(depth)}${mark} ${text.replace(/\s*\n\s*/g, ' ')}`);
      if (imgs.length) { flush(); out.push(...imgs); }
      continue;
    }
    flush();
    const h = levels.get(style);
    if (text) out.push(h ? `${'#'.repeat(h)} ${text.replace(/\s*\n\s*/g, ' ')}` : para(text));
    out.push(...imgs);
  }
  flush();
  return tidy(out.join('\n\n'));
}
