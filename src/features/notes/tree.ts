// Opérations pures sur l'arbre de blocs de l'éditeur : imbrication, découpe, fusion, remplacement, collage.
// Aucun accès au DOM (testées sous node : scripts/notes-tree.test.ts) ; editor.ts les applique à `doc.blocks` dans `edit()`.
import type { Block, BlockType } from '../../types.ts';
import { mk, fromMarkdown } from './blocks.ts';

export const LISTY: ReadonlySet<BlockType> = new Set<BlockType>(['todo', 'bullet', 'number']);
/** Blocs qui portent du texte (le séparateur et l'image n'en ont pas d'éditable). */
export const TEXTY = (t: BlockType): boolean => t !== 'divider' && t !== 'image';
/** Blocs dont le texte peut garder des sauts de ligne en Markdown (les autres tiennent sur une ligne). */
const MULTI: ReadonlySet<BlockType> = new Set<BlockType>(['p', 'quote', 'callout', 'code']);
/** Un bloc peut-il être l'enfant d'un autre ? Toggle : tout ; liste : seulement des éléments de liste ; racine : tout. */
export const canNest = (p: Block | null, b: Block): boolean => !p || p.type === 'toggle' || (LISTY.has(p.type) && LISTY.has(b.type));
/** `b` est-il dans le sous-arbre de `p` ? */
export const within = (p: Block, b: Block): boolean => !!p.children?.some(c => c === b || within(c, b));

export interface Ref { b: Block; list: Block[]; parent: Block | null; hid: boolean }
export interface Caret { id: string; s: number; e: number }

/** Tous les blocs dans l'ordre du document, avec leur liste, leur parent et s'ils sont cachés (toggle replié). */
export function walk(blocks: Block[], collapsed: ReadonlySet<string> = new Set()): Ref[] {
  const out: Ref[] = [];
  const go = (list: Block[], parent: Block | null, hid: boolean): void => {
    for (const b of list) { out.push({ b, list, parent, hid }); if (b.children?.length) go(b.children, b, hid || (b.type === 'toggle' && collapsed.has(b.id))); }
  };
  go(blocks, null, false);
  return out;
}
export const refIn = (blocks: Block[], id: string): Ref | undefined => walk(blocks).find(r => r.b.id === id);
/** Bloc voisin visible (hors toggles repliés), dans l'ordre de lecture. */
export function neighbour(blocks: Block[], b: Block, dir: -1 | 1, collapsed: ReadonlySet<string> = new Set()): Block | null {
  const v = walk(blocks, collapsed).filter(r => !r.hid), i = v.findIndex(r => r.b === b);
  return i < 0 ? null : v[i + dir]?.b ?? null;
}

/** Texte « à plat » : le texte de tous les blocs, séparés par un saut de ligne. */
export const flat = (blocks: Block[]): string => walk(blocks).map(r => r.b.text).join('\n');
/** Bloc et décalage d'une position du texte à plat (au-delà de la fin : fin du dernier bloc). */
export function locate(rs: Ref[], pos: number): { r: Ref; off: number } {
  let p = 0;
  for (const r of rs) { const n = r.b.text.length; if (pos <= p + n) return { r, off: Math.max(0, pos - p) }; p += n + 1; }
  const r = rs[rs.length - 1]; return { r, off: r.b.text.length };
}

/** Retire un bloc ; ses enfants prennent sa place. */
export function removeBlock(blocks: Block[], b: Block): void {
  const r = refIn(blocks, b.id); if (!r) return;
  r.list.splice(r.list.indexOf(b), 1, ...(b.children ?? []));
  delete b.children;
  if (r.parent && !r.parent.children?.length) delete r.parent.children;
}
/** Retire des blocs avec tout ce qu'ils contiennent (une sélection de bloc couvre aussi ses enfants, repliés ou non). */
export function removeTrees(blocks: Block[], ids: ReadonlySet<string>): void {
  for (const r of walk(blocks)) {
    if (!ids.has(r.b.id)) continue;
    const i = r.list.indexOf(r.b); if (i >= 0) r.list.splice(i, 1);
    if (r.parent && !r.parent.children?.length) delete r.parent.children;
  }
}
/** Place des blocs après `b`, au même niveau (ou après son parent si le parent ne peut pas les contenir). */
export function insertAfterBlock(blocks: Block[], b: Block, nb: Block[]): void {
  let r = refIn(blocks, b.id); if (!r) return;
  while (r.parent && !nb.every(x => canNest(r?.parent ?? null, x))) { const p = refIn(blocks, r.parent.id); if (!p) break; r = p; }
  r.list.splice(r.list.indexOf(r.b) + 1, 0, ...nb);
}

/**
 * Rétablit la règle d'imbrication (`canNest`) dans tout l'arbre : un bloc qui ne peut pas rester dans son parent en sort,
 * juste après lui, avec ses frères suivants (l'ordre de lecture ne change pas). Les listes d'enfants vides disparaissent.
 */
export function normalize(blocks: Block[]): void { fix(blocks, null); }
function fix(list: Block[], parent: Block | null): Block[] {
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (!canNest(parent, b)) return list.splice(i);
    if (b.children) {
      const up = fix(b.children, b);
      if (!b.children.length) delete b.children;
      list.splice(i + 1, 0, ...up);
    }
  }
  return [];
}

/** Change le type d'un bloc ; les enfants qu'il ne peut plus contenir passent après lui, et lui sort d'un parent qui ne peut plus le contenir. */
export function convert(blocks: Block[], b: Block, t: BlockType, x: Partial<Block> = {}): void {
  b.type = t; delete b.checked; delete b.doing; delete b.lang; delete b.src;
  Object.assign(b, x);
  if (t === 'divider') b.text = '';
  else if (!MULTI.has(t) && b.text.includes('\n')) b.text = b.text.replace(/\n+/g, ' ');
  if (b.children?.length) {
    const stay = b.children.filter(c => canNest(b, c)), out = b.children.filter(c => !canNest(b, c));
    if (stay.length) b.children = stay; else delete b.children;
    if (out.length) insertAfterBlock(blocks, b, out);
  }
  normalize(blocks);
}

/** Tab : le bloc devient le dernier enfant du bloc précédent (élément de liste ou toggle). Renvoie le nouveau parent. */
export function indent(blocks: Block[], b: Block): Block | null {
  const r = refIn(blocks, b.id); if (!r) return null;
  const i = r.list.indexOf(b), prev = r.list[i - 1];
  if (!prev || !canNest(prev, b) || (prev.type !== 'toggle' && !LISTY.has(prev.type))) return null;
  r.list.splice(i, 1); (prev.children ??= []).push(b);
  return prev;
}
/**
 * Maj+Tab : le bloc sort de son parent et se place juste après lui. Ses frères suivants deviennent ses enfants
 * (sinon ils resteraient au-dessus de lui à l'écran) ; s'il ne peut pas les contenir, ils restent dans le parent.
 */
export function outdent(blocks: Block[], b: Block): boolean {
  const r = refIn(blocks, b.id); if (!r?.parent) return false;
  const p = refIn(blocks, r.parent.id); if (!p) return false;
  const i = r.list.indexOf(b), rest = r.list.slice(i + 1);
  const adopt = rest.length > 0 && rest.every(x => canNest(b, x));
  r.list.splice(i, adopt ? rest.length + 1 : 1);
  if (adopt) (b.children ??= []).push(...rest);
  if (!r.parent.children?.length) delete r.parent.children;
  p.list.splice(p.list.indexOf(p.b) + 1, 0, b);
  return true;
}

/**
 * Entrée dans un bloc, curseur en `off` (sélection jusqu'à `end`, supprimée). Renvoie où placer le curseur.
 * Bloc de liste, citation ou encadré vide : il sort de la liste (ou redevient un paragraphe). Toggle, curseur à la fin :
 * un premier enfant. Curseur au début d'un bloc non vide : un bloc vide s'insère au-dessus (un titre reste un titre).
 */
export function split(blocks: Block[], b: Block, off: number, end = off): Caret | null {
  const r = refIn(blocks, b.id); if (!r) return null;
  const a = Math.min(off, end), z = Math.max(off, end);
  if ((LISTY.has(b.type) || b.type === 'quote' || b.type === 'callout') && b.text === '') {
    if (LISTY.has(b.type) && r.parent) outdent(blocks, b); else convert(blocks, b, 'p');
    return { id: b.id, s: 0, e: 0 };
  }
  const before = b.text.slice(0, a), after = b.text.slice(z);
  if (b.type === 'toggle' && z === b.text.length) {
    b.text = before; const c = mk('p'); (b.children ??= []).unshift(c); return { id: c.id, s: 0, e: 0 };
  }
  if (z === 0 && b.text !== '') {
    r.list.splice(r.list.indexOf(b), 0, mk(LISTY.has(b.type) ? b.type : 'p'));
    return { id: b.id, s: 0, e: 0 };
  }
  const nb = mk(LISTY.has(b.type) ? b.type : 'p', after);
  b.text = before;
  if (b.children?.length && b.type !== 'toggle') { nb.children = b.children; delete b.children; }
  r.list.splice(r.list.indexOf(b) + 1, 0, nb);
  return { id: nb.id, s: 0, e: 0 };
}

/** Texte collé dans un bloc qui ne garde pas les sauts de ligne : ils deviennent des espaces. */
const oneLine = (t: string, into: BlockType): string => MULTI.has(into) ? t : t.replace(/\n+/g, ' ');
/** Retour arrière en début de bloc : fusionne `b` dans le bloc visible précédent. Null : rien avant. */
export function mergeUp(blocks: Block[], b: Block, collapsed: ReadonlySet<string> = new Set()): Caret | null {
  const p = neighbour(blocks, b, -1, collapsed); if (!p) return null;
  if (!TEXTY(p.type)) { removeBlock(blocks, p); return { id: b.id, s: 0, e: 0 }; }
  if (p.type === 'code') { if (b.text === '') removeBlock(blocks, b); return { id: p.id, s: p.text.length, e: p.text.length }; }
  const at = p.text.length; p.text += oneLine(b.text, p.type); removeBlock(blocks, b);
  return { id: p.id, s: at, e: at };
}
/** Suppr en fin de bloc : le bloc visible suivant rejoint `b`. Null : rien après. */
export function mergeDown(blocks: Block[], b: Block, collapsed: ReadonlySet<string> = new Set()): Caret | null {
  const n = neighbour(blocks, b, 1, collapsed); if (!n) return null;
  const at = b.text.length;
  if (!TEXTY(n.type)) { removeBlock(blocks, n); return { id: b.id, s: at, e: at }; }
  if (n.type === 'code') return { id: b.id, s: at, e: at };
  b.text += oneLine(n.text, b.type); removeBlock(blocks, n);
  return { id: b.id, s: at, e: at };
}
/**
 * Retour arrière au tout début d'un bloc : un élément de liste imbriqué remonte d'un niveau, un bloc typé redevient
 * paragraphe, un paragraphe rejoint le bloc précédent. Null : rien à faire (premier bloc du document).
 */
export function backspace(blocks: Block[], b: Block, collapsed: ReadonlySet<string> = new Set()): Caret | null {
  const r = refIn(blocks, b.id); if (!r) return null;
  if (LISTY.has(b.type) && r.parent && LISTY.has(r.parent.type)) { outdent(blocks, b); return { id: b.id, s: 0, e: 0 }; }
  if (b.type !== 'p') { convert(blocks, b, 'p'); return { id: b.id, s: 0, e: 0 }; }
  return mergeUp(blocks, b, collapsed);
}

/**
 * Remplace la plage [s, e] du texte à plat par `text` (Markdown). Sur une ligne : insertion dans le bloc. Sur plusieurs :
 * la première ligne (un paragraphe) rejoint le texte avant le curseur, la dernière garde le texte après, le reste devient
 * des blocs entre les deux. `plain` : texte inséré tel quel, sauts de ligne compris (bloc qui les garde). Renvoie où
 * placer le curseur (fin du texte inséré).
 */
export function replaceRange(blocks: Block[], s: number, e: number, text: string, plain = false): Caret | null {
  const rs = walk(blocks); if (!rs.length) return null;
  const a = locate(rs, Math.min(s, e)), z = locate(rs, Math.max(s, e));
  const ba = a.r.b, bz = z.r.b, pre = ba.text.slice(0, a.off), post = bz.text.slice(z.off);
  const drop = rs.slice(rs.indexOf(a.r) + 1, rs.indexOf(z.r) + 1).map(r => r.b);
  if (!text.includes('\n') || plain || ba.type === 'code' || !TEXTY(ba.type)) {
    const ins = TEXTY(ba.type) ? oneLine(text, ba.type) : '';
    ba.text = TEXTY(ba.type) ? pre + ins + post : ba.text;
    drop.forEach(d => removeBlock(blocks, d));
    if (!TEXTY(ba.type) && (text || post)) { const nb = mk('p', (plain ? text : text.replace(/\n+/g, ' ')) + post); insertAfterBlock(blocks, ba, [nb]); return { id: nb.id, s: nb.text.length - post.length, e: nb.text.length - post.length }; }
    return TEXTY(ba.type) ? { id: ba.id, s: pre.length + ins.length, e: pre.length + ins.length } : null;
  }
  const nb = fromMarkdown(text).blocks;
  drop.forEach(d => removeBlock(blocks, d));
  const first = nb[0];
  if (first && first.type === 'p' && (MULTI.has(ba.type) || !first.text.includes('\n'))) { nb.shift(); ba.text = pre + first.text; } else ba.text = pre;
  if (!nb.length) { const at = ba.text.length; ba.text += post; return { id: ba.id, s: at, e: at }; }
  // Le texte après le curseur rejoint le dernier bloc lu (le plus profond : la fin d'une liste imbriquée).
  let tail = nb[nb.length - 1];
  while (tail.children?.length) tail = tail.children[tail.children.length - 1];
  if (post) { if (TEXTY(tail.type) && tail.type !== 'code') tail.text += oneLine(post, tail.type); else { tail = mk('p', post); nb.push(tail); } }
  // Un bloc qui a des enfants reçoit le collage en tête de ses enfants (sinon il passerait sous eux à l'écran).
  if (ba.children?.length && nb.every(x => canNest(ba, x))) ba.children.unshift(...nb); else insertAfterBlock(blocks, ba, nb);
  // Bloc de départ vidé (sélection depuis son début) : le collage le remplace, sauf un toggle qui perdrait son contenu.
  if (ba.text === '' && ba.type !== 'toggle') removeBlock(blocks, ba);
  normalize(blocks);
  const at = Math.max(0, tail.text.length - (post && tail.text.endsWith(post) ? post.length : 0));
  return TEXTY(tail.type) ? { id: tail.id, s: at, e: at } : null;
}

const LI = /^\s*(?:[-*+]|\d{1,9}[.)])\s/;
/** Lignes qui ouvrent un bloc Markdown à coup sûr : titre, code clôturé, citation, tableau, séparateur, image, toggle. */
const MD_BLOCK = /^\s*(?:#{1,3}\s|`{3,}|~{3,}|>|\|.*\|\s*$|(?:-{3,}|\*{3,}|_{3,})\s*$|!\[[^\]]*\]\([^)]*\)\s*$|<details)/;
/** Texte collé à lire comme du Markdown (sinon texte brut, gardé d'un seul tenant). Une liste compte à partir de deux éléments. */
export function isMarkdown(text: string): boolean {
  const lines = text.split('\n');
  return lines.some(l => MD_BLOCK.test(l)) || lines.filter(l => LI.test(l)).length >= 2;
}

/**
 * Collage dans la plage [s, e]. Du Markdown devient des blocs ; un texte brut reste d'un seul tenant : entier dans un
 * paragraphe, une citation, un encadré ou du code ; dans un titre, un élément de liste ou un toggle, sa première ligne y
 * va et le reste forme un seul paragraphe juste après.
 */
export function paste(blocks: Block[], s: number, e: number, text: string): Caret | null {
  text = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!text.includes('\n')) return replaceRange(blocks, s, e, text);
  const rs = walk(blocks); if (!rs.length) return null;
  const a = locate(rs, Math.min(s, e)), z = locate(rs, Math.max(s, e)), ba = a.r.b;
  if (ba.type !== 'code' && isMarkdown(text)) return replaceRange(blocks, s, e, text);
  // Bloc de départ entièrement remplacé (⌘A puis coller) : il redevient paragraphe et reçoit tout le texte.
  if (TEXTY(ba.type) && !MULTI.has(ba.type) && ba.type !== 'toggle' && a.off === 0 && (z.r !== a.r || z.off === ba.text.length) && s !== e) convert(blocks, ba, 'p');
  if (!TEXTY(ba.type) || MULTI.has(ba.type)) return replaceRange(blocks, s, e, text, true);
  // Titre, liste, toggle : la première ligne dans le bloc, le reste en un paragraphe (sans le découper).
  const pre = ba.text.slice(0, a.off), post = z.r.b.text.slice(z.off);
  rs.slice(rs.indexOf(a.r) + 1, rs.indexOf(z.r) + 1).forEach(r => removeBlock(blocks, r.b));
  const i = text.indexOf('\n'), rest = text.slice(i + 1).replace(/^\n+/, '');
  ba.text = pre + text.slice(0, i);
  if (!rest) { const at = ba.text.length; ba.text += post; return { id: ba.id, s: at, e: at }; }
  const p = mk('p', rest + post);
  if (ba.type === 'toggle') (ba.children ??= []).unshift(p); else insertAfterBlock(blocks, ba, [p]);
  return { id: p.id, s: rest.length, e: rest.length };
}

/**
 * Document remplacé de l'extérieur (tâche cochée ailleurs, IA, synchro) : les blocs qui n'ont pas bougé (même type, au même
 * rang depuis le début ou depuis la fin) reprennent leur ancien identifiant, pour garder le curseur et les toggles repliés.
 */
export function keepIds(prev: Block[], next: Block[]): void {
  const a = walk(prev).map(r => r.b), b = walk(next).map(r => r.b);
  let i = 0;
  while (i < a.length && i < b.length && a[i].type === b[i].type) { b[i].id = a[i].id; i++; }
  for (let j = 1; j <= Math.min(a.length, b.length) - i && a[a.length - j].type === b[b.length - j].type; j++) b[b.length - j].id = a[a.length - j].id;
}

/**
 * Images collées ou déposées (`imgs`, blocs `image` déjà faits) dans `b`, curseur en `off` : un paragraphe vide est remplacé,
 * un texte est coupé au curseur (au début : images avant le bloc ; à la fin, ou bloc sans texte : après). Sans `b` : en fin de
 * document. Rend le curseur, dans un bloc de texte qui suit les images (un paragraphe vide est créé au besoin).
 */
export function insertImages(blocks: Block[], b: Block | null, off: number, imgs: Block[]): Caret | null {
  if (!imgs.length) return null;
  const r = b ? refIn(blocks, b.id) : undefined, last = imgs[imgs.length - 1];
  if (!r || !b) blocks.push(...imgs);
  else if (b.type === 'p' && !b.text.trim() && !b.children?.length) r.list.splice(r.list.indexOf(b), 1, ...imgs);
  else if (!TEXTY(b.type) || b.type === 'code' || off >= b.text.length) insertAfterBlock(blocks, b, imgs);
  else if (off <= 0) {
    // Dans une liste imbriquée, l'image ne peut pas se glisser avant l'élément : elle va après.
    if (!canNest(r.parent, imgs[0])) insertAfterBlock(blocks, b, imgs);
    else { r.list.splice(r.list.indexOf(b), 0, ...imgs); return { id: b.id, s: 0, e: 0 }; }
  } else {
    const rest = mk(LISTY.has(b.type) ? b.type : 'p', b.text.slice(off));
    b.text = b.text.slice(0, off);
    insertAfterBlock(blocks, b, imgs); insertAfterBlock(blocks, last, [rest]);
    return { id: rest.id, s: 0, e: 0 };
  }
  const rs = walk(blocks), next = rs[rs.findIndex(x => x.b === last) + 1]?.b;
  if (next && next.type === 'p' && next.text === '') return { id: next.id, s: 0, e: 0 };
  const p = mk('p'); insertAfterBlock(blocks, last, [p]);
  return { id: p.id, s: 0, e: 0 };
}
