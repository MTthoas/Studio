// Éditeur de notes en blocs (à la Notion) : un élément éditable par bloc, le document est une liste de blocs (types.ts `NoteDoc`).
// Le bloc actif s'affiche en texte brut (Markdown en ligne) ; les autres sont rendus. Aucun accès au store ici : l'application
// reçoit les changements par `onChange` et réécrit le Markdown de la note (blocks.ts `toMarkdown`).
import type { Block, BlockType, NoteDoc } from '../../types.ts';
import { esc, renderInline, renderBlocks, pastedImg } from '../../lib/markdown.ts';
import type { RenderState } from '../../lib/markdown.ts';
import { fold } from '../../lib/fuzzy.ts';
import * as i18n from '../../ui/i18n.ts';
import { mk, toMarkdown, fromMarkdown, cloneBlocks } from './blocks.ts';
import * as T from './tree.ts';
import { LISTY, TEXTY, canNest, within } from './tree.ts';
import type { Ref } from './tree.ts';
import { IC, KINDS, SLASH, kindOf, live, hasMarks, WRAP, wrapped, stripRange, linkFor, placeNear } from './menus.ts';
import type { Fmt, SlashItem } from './menus.ts';
import { imageFiles, readImage } from './images.ts';
import { toast } from '../../ui/kit.ts';

export interface EditorOpts {
  doc: NoteDoc;
  readOnly: boolean;
  exists: (title: string) => boolean;
  /** Une nouvelle fonction de rendu des blocs spéciaux à chaque passe (hub.fenceFor vide ses tables à chaque appel). */
  fence: () => (lang: string, code: string, idx: number) => string | null;
  onChange: (doc: NoteDoc) => void;
  /** Après chaque rendu : minuteurs, tableaux triables, blocs asynchrones. */
  onPaint: (root: HTMLElement) => void;
  /** Texte ou curseur modifié (autocomplétion des liens). */
  onCaret: () => void;
  /** Touche traitée par l'application avant l'éditeur (liste d'autocomplétion) : renvoie vrai pour la consommer. */
  beforeKey: (e: KeyboardEvent) => boolean;
  /** Le bouton « Demander à l'IA » de la barre de mise en forme est-il proposé ? */
  canAsk?: () => boolean;
  onAsk?: () => void;
}
/** Sélection en texte « à plat » : le texte de tous les blocs, séparés par un saut de ligne. */
export interface Sel { s: number; e: number; text: string }
export interface Focus { id: string; s: number; e: number }
export interface NoteEditor {
  el: HTMLElement;
  doc(): NoteDoc;
  markdown(): string;
  /** Remplace tout le document (changement venu de l'extérieur : IA, agent, tâche cochée). */
  setDoc(doc: NoteDoc): void;
  setReadOnly(v: boolean): void;
  readOnly(): boolean;
  focus(): void;
  hasFocus(): boolean;
  state(): Focus | null;
  restore(f: Focus | null): void;
  flat(): string;
  /** Même chose que `flat()` (interface de la bulle IA). */
  value(): string;
  /** Copie de la sélection du document (null si elle est dans un bloc de code ou hors de l'éditeur). */
  range(): Range | null;
  selection(): Sel | null;
  /** Texte sélectionné, ou à défaut le bloc courant (création d'issue depuis une tâche). */
  selectionText(): { text: string; end: number } | null;
  setSelection(s: number, e: number): void;
  replace(s: number, e: number, text: string): void;
  insertAfter(pos: number, md: string): void;
  appendEnd(md: string): void;
  replaceAll(md: string): void;
  textBefore(): string | null;
  textAfter(): string;
  replaceNear(back: number, fwd: number, text: string): void;
  caretPoint(): { x: number; y: number } | null;
  wrap(open: string, close: string): void;
  link(): void;
  repaint(): void;
  scrollRoot(): HTMLElement;
  destroy(): void;
}

type Ed = HTMLElement | HTMLTextAreaElement;
const PH: Record<string, string> = { p: 'Tape / pour les blocs', h1: 'Titre 1', h2: 'Titre 2', h3: 'Titre 3', todo: 'À faire', bullet: 'Liste', number: 'Liste', quote: 'Citation', callout: 'Encadré', toggle: 'Bloc repliable' };
/** Éléments d'un rendu qui restent cliquables : ils n'ouvrent pas le bloc en édition. */
const INTERACTIVE = 'a, button, input, select, textarea, summary, th, .timer, .calc, .wikilink, .tag, svg, .er-scroll, [data-no-edit]';

/** ⌘⌥0…6 : transformer le bloc. */
const DIGIT: BlockType[] = ['p', 'h1', 'h2', 'h3', 'todo', 'bullet', 'number'];

/** Offset de texte brut d'un point (nœud, décalage) dans un élément éditable. */
function offsetIn(root: HTMLElement, node: Node, off: number): number {
  const r = document.createRange(); r.selectNodeContents(root); r.setEnd(node, off); return r.toString().length;
}
/** Place le curseur (ou une sélection) dans un élément éditable à des offsets de texte. */
function setCaret(bt: Ed, a: number, z = a): void {
  if (bt instanceof HTMLTextAreaElement) { bt.setSelectionRange(a, z); return; }
  const s = getSelection(); if (!s) return;
  const r = document.createRange();
  const tw = document.createTreeWalker(bt, NodeFilter.SHOW_TEXT);
  let pos = 0, started = false, n: Node | null;
  r.setStart(bt, 0); r.setEnd(bt, 0);
  while ((n = tw.nextNode())) {
    const len = (n.textContent ?? '').length;
    if (!started && a <= pos + len) { r.setStart(n, a - pos); started = true; }
    if (started && z <= pos + len) { r.setEnd(n, z - pos); s.removeAllRanges(); s.addRange(r); return; }
    pos += len;
  }
  if (!started) { r.selectNodeContents(bt); r.collapse(false); } else r.setEnd(r.startContainer, (r.startContainer.textContent ?? '').length);
  s.removeAllRanges(); s.addRange(r);
}
const caretOf = (bt: Ed): [number, number] => {
  if (bt instanceof HTMLTextAreaElement) return [bt.selectionStart, bt.selectionEnd];
  const s = getSelection(); if (!s || !s.rangeCount || !bt.contains(s.anchorNode) || !bt.contains(s.focusNode)) { const n = (bt.textContent ?? '').length; return [n, n]; }
  const r = s.getRangeAt(0);
  return [offsetIn(bt, r.startContainer, r.startOffset), offsetIn(bt, r.endContainer, r.endOffset)];
};
/** Offset dans le texte brut d'un décalage dans le texte rendu (les marques `**`, `[[`, `](url)`… ne s'affichent pas). */
function rawOffset(raw: string, vis: number): number {
  let v = 0, i = 0;
  while (i < raw.length && v < vis) {
    const m = raw.slice(i).match(/^(?:\*\*|~~|==|<\/?u>|\]\([^)\s]*\)|\[\[|\]\]|[*_`[\]])/);
    if (m) { i += m[0].length; continue; }
    i++; v++;
  }
  return i;
}
/** Inverse de rawOffset : décalage dans le texte rendu d'un offset du texte brut. */
const visOffset = (raw: string, off: number): number => { let v = 0; while (rawOffset(raw, v + 1) <= off && rawOffset(raw, v + 1) > rawOffset(raw, v)) v++; return v; };
/** Point (nœud texte, décalage) au décalage `vis` du texte d'un élément. */
function pointAt(el: HTMLElement, vis: number): [Node, number] {
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let pos = 0, n: Node | null, lastN: Node | null = null;
  while ((n = tw.nextNode())) { const len = (n.textContent ?? '').length; if (vis <= pos + len) return [n, vis - pos]; pos += len; lastN = n; }
  return lastN ? [lastN, (lastN.textContent ?? '').length] : [el, el.childNodes.length];
}
/** Écrit dans le presse-papiers pendant un geste (clavier, clic). WebKit ne lance pas l'événement `copy` de ⌘C sans
 *  sélection DOM (blocs sélectionnés par Échap, ⌘A, poignée) : on le provoque par execCommand, sinon l'API asynchrone. */
function writeClipboard(text: string): void {
  let done = false;
  const on = (e: ClipboardEvent): void => { e.preventDefault(); e.stopImmediatePropagation(); e.clipboardData?.setData('text/plain', text); done = true; };
  document.addEventListener('copy', on, true);
  try { document.execCommand('copy'); } catch { /* refusé hors geste */ }
  document.removeEventListener('copy', on, true);
  if (!done) navigator.clipboard?.writeText(text).catch(() => {});
}
const fit = (ta: HTMLTextAreaElement): void => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };

export function mount(host: HTMLElement, o: EditorOpts): NoteEditor {
  let doc: NoteDoc = o.doc, ro = o.readOnly;
  let activeId: string | null = null, painting = false, pinned = false, anchorId: string | null = null, last: Focus | null = null;
  let selIds = new Set<string>(), dragId: string | null = null, timersDirty = false;
  const collapsed = new Set<string>();
  const root = document.createElement('div');
  root.className = 'bed md'; root.tabIndex = -1;
  host.appendChild(root);
  const menu = document.createElement('div'); menu.className = 'slash'; menu.hidden = true; menu.setAttribute('role', 'listbox');
  document.body.appendChild(menu);
  const dropLine = document.createElement('div'); dropLine.className = 'bdrop'; dropLine.hidden = true; root.appendChild(dropLine);
  let slash: { id: string; start: number; items: SlashItem[]; i: number; plus: boolean } | null = null;
  // Barre de mise en forme (sélection dans un bloc) et menu de bloc (poignée, « Transformer »).
  const fbar = document.createElement('div'); fbar.className = 'fbar'; fbar.hidden = true; fbar.setAttribute('role', 'toolbar'); fbar.setAttribute('aria-label', i18n.t('Mise en forme'));
  const pop = document.createElement('div'); pop.className = 'bmenu'; pop.hidden = true; pop.setAttribute('role', 'menu');
  document.body.append(fbar, pop);
  let barMode: 'text' | 'blocks' | 'link' | null = null, barRange: { id: string; a: number; z: number } | null = null, barHTML = '', barFrame = 0;
  let crossFrom: string | null = null, crossing: string | null = null;
  let mouseIsDown = false, popFor: string[] = [], popFrom: 'handle' | 'bar' = 'handle', popRect: DOMRect | null = null, selHead: string | null = null;
  /** Dernier HTML coloré écrit dans un bloc brut (évite de le réécrire à chaque frappe quand rien n'a changé). */
  const liveOf = new WeakMap<Element, string>();
  let composing = false;

  // ---------- Modèle ----------
  const refs = (): Ref[] => T.walk(doc.blocks, collapsed);
  const refOf = (id: string): Ref | undefined => refs().find(r => r.b.id === id);
  const byId = (id: string): Block | undefined => refOf(id)?.b;
  const ensureOne = (): void => { if (!doc.blocks.length) doc.blocks.push(mk('p')); };
  const removeBlock = (b: Block): void => T.removeBlock(doc.blocks, b);
  const insertAfterBlock = (b: Block, nb: Block[]): void => T.insertAfterBlock(doc.blocks, b, nb);
  const startOf = (): Map<string, number> => { const m = new Map<string, number>(); let p = 0; for (const r of refs()) { m.set(r.b.id, p); p += r.b.text.length + 1; } return m; };
  const flat = (): string => T.flat(doc.blocks);
  const locate = T.locate;

  // ---------- Historique (annuler / rétablir) ----------
  type Snap = { j: string; f: Focus | null };
  // Les images collées (data:, des centaines de Ko) ne sont pas recopiées dans chaque étape : une clé courte les remplace.
  const parked = new Map<string, string>(), keyOf = new Map<string, string>();
  const park = (src: string): string => { let k = keyOf.get(src); if (!k) { k = `\u0000img${keyOf.size}`; keyOf.set(src, k); parked.set(k, src); } return k; };
  const json = (): string => JSON.stringify(doc.blocks, (k, v: unknown) => k === 'src' && typeof v === 'string' && v.length > 256 ? park(v) : v);
  const unjson = (j: string): Block[] => JSON.parse(j, (k, v: unknown) => k === 'src' && typeof v === 'string' ? parked.get(v) ?? v : v) as Block[];
  let hist: Snap[] = [{ j: json(), f: null }], hp = 0, idle = 0;
  const commit = (): void => {
    clearTimeout(idle); idle = 0;
    const j = json(); if (j === hist[hp].j) return;
    hist.length = hp + 1; hist.push({ j, f: state() }); if (hist.length > 150) hist.shift(); hp = hist.length - 1;
  };
  /** Annuler (-1) / rétablir (+1). La cible se calcule après `commit()` : la frappe en cours devient d'abord une étape. */
  const jump = (dir: -1 | 1): void => {
    commit(); const to = hp + dir; if (to < 0 || to >= hist.length) return;
    hp = to; doc = { v: 1, blocks: unjson(hist[hp].j) }; ensureOne();
    paint(hist[hp].f); o.onChange(doc);
  };

  // ---------- Rendu ----------
  const newState = (fence: boolean): RenderState => ({ timer: 0, fence: 0, ctx: { exists: o.exists, ...(fence ? { fence: o.fence() } : {}) } });
  const lines = (t: string, st: RenderState): string => t.split('\n').map(l => renderInline(l, st)).join('<br>');
  /** HTML rendu d'un bloc de texte (le contenu de `.bt`). */
  function inner(b: Block, st: RenderState): string {
    switch (b.type) {
      case 'p': return b.text.trim() ? renderBlocks(b.text, st) : '';
      case 'quote': case 'callout': return lines(b.text, st);
      default: return renderInline(b.text, st);
    }
  }
  function blockHTML(b: Block, n: number, st: RenderState): string {
    const kids = b.children?.length ? `<div class="bkids"${b.type === 'toggle' && collapsed.has(b.id) ? ' hidden' : ''}>${rows(b.children, st)}</div>` : '';
    const open = b.type === 'toggle' && !collapsed.has(b.id);
    const mark = b.type === 'bullet' ? '<span class="bm bul" aria-hidden="true"></span>'
      : b.type === 'number' ? `<span class="bm num">${n}.</span>`
      : b.type === 'todo' ? `<button type="button" class="bm ck${b.checked ? ' on' : b.doing ? ' mid' : ''}" data-ck tabindex="-1" role="checkbox" aria-checked="${b.checked ? 'true' : b.doing ? 'mixed' : 'false'}" aria-label="${esc(i18n.t('Terminée'))}"></button>`
      : b.type === 'toggle' ? `<button type="button" class="bm tg${open ? ' open' : ''}" data-tg tabindex="-1" aria-expanded="${open}" aria-label="${esc(i18n.t('Déplier ou replier'))}"></button>`
      : b.type === 'callout' ? '<span class="bm ico" aria-hidden="true">i</span>' : '';
    const handle = ro ? '' : `<button type="button" class="bplus" data-plus contenteditable="false" tabindex="-1" title="${esc(i18n.t('Ajouter un bloc dessous (⌥ : dessus)'))}" aria-label="${esc(i18n.t('Ajouter un bloc'))}">${IC.plus}</button><span class="bh" contenteditable="false" title="${esc(i18n.t('Glisser pour déplacer, cliquer pour le menu'))}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>`;
    let body: string, w = '';
    if (b.type === 'divider') body = '<hr class="bhr">';
    else if (b.type === 'image') body = `<div class="bimg bw">${pastedImg(b.text, b.src ?? '') ?? renderInline(`![${b.text}](${b.src ?? ''})`, st)}</div>`;
    else if (b.type === 'code') {
      const html = renderBlocks('```' + (b.lang ?? '') + '\n' + b.text + '\n```', st);
      if (!html.startsWith('<pre><code>') && !html.startsWith('<p>')) w = html;
      body = `<div class="bcode"><input class="blang" value="${esc(b.lang ?? '')}" placeholder="${esc(i18n.t('langage'))}" aria-label="${esc(i18n.t('Langage du code'))}" spellcheck="false" autocomplete="off"${ro ? ' disabled' : ''}><textarea class="bt bt-code raw" rows="1" spellcheck="false" ${ro ? 'readonly' : ''} aria-label="Code">${esc(b.text)}</textarea></div>`
        + (w ? `<div class="bw bwid">${w}${ro ? '' : `<button type="button" class="bedit" data-edit title="${esc(i18n.t('Modifier le code'))}" aria-label="${esc(i18n.t('Modifier le code'))}">&#9998;</button>`}</div>` : '');
    } else {
      const raw = b.id === activeId && !ro;
      body = `<div class="bt${raw ? ' raw' : ''}" contenteditable="${raw ? 'plaintext-only' : 'false'}" data-ph="${esc(i18n.t(PH[b.type] ?? ''))}" spellcheck="true">${raw ? live(b.text) : inner(b, st)}</div>`;
    }
    return `<div class="blk${b.checked ? ' done' : ''}${w ? ' hasw' : ''}" data-id="${b.id}" data-type="${b.type}"${b.type === 'divider' || b.type === 'image' ? ' tabindex="-1"' : ''}><div class="brow">${handle}${mark}${body}</div>${kids}</div>`;
  }
  function rows(list: Block[], st: RenderState): string {
    let n = 0, prev: Block | undefined;
    return list.map(b => { n = b.type === 'number' ? (prev?.type === 'number' ? n + 1 : 1) : 0; prev = b; return blockHTML(b, n, st); }).join('');
  }
  function paint(f: Focus | null = null): void {
    painting = true; activeId = f?.id ?? null;
    ensureOne();
    root.innerHTML = rows(doc.blocks, newState(true)) + '<div class="bpad"></div>';
    root.appendChild(dropLine);
    root.classList.toggle('ro', ro);
    for (const ta of root.querySelectorAll<HTMLTextAreaElement>('textarea.bt')) fit(ta);
    painting = false;
    paintSel(); o.onPaint(root);
    if (f) { const bt = btOf(f.id); if (bt) { place(bt, f.s, f.e); } }
  }
  const blkOf = (id: string): HTMLElement | null => root.querySelector<HTMLElement>(`.blk[data-id="${id}"]`);
  const btOf = (id: string): Ed | null => root.querySelector<Ed>(`.blk[data-id="${id}"] > .brow .bt`);
  const idOf = (el: Element): string => el.closest<HTMLElement>('.blk')?.dataset.id ?? '';
  function place(bt: Ed, a: number, z = a): void {
    if (ro) return;
    activate(bt);
    const len = bt instanceof HTMLTextAreaElement ? bt.value.length : (bt.textContent ?? '').length;
    setCaret(bt, Math.min(a, len), Math.min(z, len));
  }
  /** Le bloc passe en texte brut (éditable). */
  function activate(bt: Ed): void {
    const b = byId(idOf(bt)); if (!b || ro) return;
    if (!(bt instanceof HTMLTextAreaElement) && !bt.classList.contains('raw')) { bt.classList.add('raw'); paintLive(bt, b.text, true); bt.contentEditable = 'plaintext-only'; if (bt.contentEditable !== 'plaintext-only') bt.contentEditable = 'true'; }
    activeId = b.id; blkOf(b.id)?.classList.add('editing');
    if (document.activeElement !== bt) bt.focus({ preventScroll: true });
    bt.scrollIntoView({ block: 'nearest' });
  }
  /** Le bloc quitte l'édition : retour au rendu. */
  function leave(bt: Ed): void {
    const id = idOf(bt), b = byId(id); if (!b) return;
    blkOf(id)?.classList.remove('editing');
    if (activeId === id) activeId = null;
    if (bt instanceof HTMLTextAreaElement) { if (blkOf(id)?.classList.contains('hasw') || timersDirty) repaint(); return; }
    bt.classList.remove('raw'); bt.contentEditable = 'false';
    if (timersDirty || /\[timer/i.test(b.text)) { timersDirty = false; repaint(); return; }
    bt.innerHTML = inner(b, newState(false));
    o.onPaint(root);
  }
  function repaint(): void { requestAnimationFrame(() => { if (!root.isConnected) return; const f = state(); paint(f); }); }
  const focusAt = (id: string, off: number | 'start' | 'end'): void => {
    const b = byId(id); if (!b) return;
    const bt = btOf(id);
    if (!bt) { blkOf(id)?.focus(); return; }
    place(bt, off === 'start' ? 0 : off === 'end' ? b.text.length : off);
  };

  // ---------- Opérations sur les blocs ----------
  const changed = (): void => {
    clearTimeout(idle); idle = window.setTimeout(commit, 600);
    o.onChange(doc); o.onCaret();
  };
  /** Opération de structure : valide la frappe en cours, applique, redessine, valide. */
  const edit = (fn: () => Focus | null): void => {
    if (ro) return; // corbeille, note verrouillée : l'IA et la dictée n'écrivent pas non plus
    commit(); const f = fn(); T.normalize(doc.blocks); paint(f); commit(); o.onChange(doc); o.onCaret();
  };
  const convert = (b: Block, t: BlockType, x: Partial<Block> = {}): void => T.convert(doc.blocks, b, t, x);
  const visible = (): Ref[] => refs().filter(r => !r.hid);
  const neighbour = (b: Block, dir: -1 | 1): Block | null => T.neighbour(doc.blocks, b, dir, collapsed);
  function indent(b: Block): boolean { const p = T.indent(doc.blocks, b); if (p) collapsed.delete(p.id); return !!p; }
  const outdent = (b: Block): boolean => T.outdent(doc.blocks, b);
  function move(b: Block, dir: -1 | 1): void {
    const r = refOf(b.id); if (!r) return;
    const i = r.list.indexOf(b), j = i + dir; if (j < 0 || j >= r.list.length) return;
    edit(() => { r.list.splice(i, 1); r.list.splice(j, 0, b); return state(); });
  }
  function moveTo(b: Block, target: Block, after: boolean): void {
    if (b === target) return;
    const sub = new Set<Block>(); const mark = (x: Block): void => { sub.add(x); x.children?.forEach(mark); }; mark(b);
    if (sub.has(target)) return;
    edit(() => {
      const src = refOf(b.id); if (!src) return null;
      src.list.splice(src.list.indexOf(b), 1); if (src.parent && !src.parent.children?.length) delete src.parent.children;
      let t = refOf(target.id); if (!t) return null;
      while (t.parent && !canNest(t.parent, b)) { const p = refOf(t.parent.id); if (!p) break; t = p; after = true; }
      t.list.splice(t.list.indexOf(t.b) + (after ? 1 : 0), 0, b);
      return { id: b.id, s: 0, e: 0 };
    });
  }
  function deleteBlocks(ids: Set<string>): void {
    const rs = refs(), first = rs.findIndex(r => ids.has(r.b.id));
    // Bloc d'avant la sélection, hors des sous-arbres supprimés.
    const gone = (r: Ref): boolean => ids.has(r.b.id) || rs.some(x => ids.has(x.b.id) && within(x.b, r.b));
    const before = rs.slice(0, Math.max(0, first)).reverse().find(r => !gone(r) && !r.hid);
    edit(() => {
      T.removeTrees(doc.blocks, ids);
      selIds = new Set(); pinned = false; ensureOne();
      return before && TEXTY(before.b.type) ? { id: before.b.id, s: before.b.text.length, e: before.b.text.length } : doc.blocks[0] && TEXTY(doc.blocks[0].type) ? { id: doc.blocks[0].id, s: 0, e: 0 } : null;
    });
  }
  /** Retour arrière en début de bloc (sortie de liste, retour au paragraphe, fusion avec le bloc précédent). */
  function backspace(b: Block): void {
    if (!refOf(b.id)) return;
    if (b.type === 'p' && !neighbour(b, -1)) return;
    edit(() => T.backspace(doc.blocks, b, collapsed));
  }
  function mergeDown(b: Block): void {
    if (!neighbour(b, 1)) return;
    edit(() => T.mergeDown(doc.blocks, b, collapsed));
  }
  function split(b: Block, off: number, end = off): void {
    if (!refOf(b.id)) return;
    edit(() => { const f = T.split(doc.blocks, b, off, end); if (b.type === 'toggle' && f && f.id !== b.id) collapsed.delete(b.id); return f; });
  }
  /** Raccourcis Markdown tapés en début de bloc. */
  function shortcut(b: Block, bt: HTMLElement): boolean {
    const [off] = caretOf(bt), before = b.text.slice(0, off);
    let t: BlockType | null = null;
    if (b.type === 'p') {
      if (before === '# ') t = 'h1'; else if (before === '## ') t = 'h2'; else if (before === '### ') t = 'h3';
      else if (/^[-*] $/.test(before)) t = 'bullet'; else if (/^\d{1,3}\. $/.test(before)) t = 'number';
      else if (before === '[] ' || before === '[ ] ') t = 'todo'; else if (before === '> ') t = 'quote';
      else if (before === '```' && b.text === '```') t = 'code'; else if (before === '---' && b.text === '---') t = 'divider';
    } else if (b.type === 'bullet' && (before === '[] ' || before === '[ ] ')) t = 'todo';
    if (!t) return false;
    const tt = t;
    edit(() => {
      b.text = b.text.slice(off); convert(b, tt, tt === 'todo' ? { checked: false } : {});
      if (tt === 'divider') { const nb = mk('p'); insertAfterBlock(b, [nb]); return { id: nb.id, s: 0, e: 0 }; }
      return { id: b.id, s: 0, e: 0 };
    });
    return true;
  }

  // ---------- Menu « / » ----------
  const closeSlash = (): void => { slash = null; menu.hidden = true; };
  function paintSlash(): void {
    if (!slash) return;
    let g = '', html = '';
    slash.items.forEach((it, k) => {
      if (it.group !== g) { g = it.group; html += `<div class="slash-g" role="presentation">${esc(i18n.t(g))}</div>`; }
      html += `<button type="button" role="option" class="slash-it${k === slash?.i ? ' on' : ''}" data-i="${k}" aria-selected="${k === slash?.i}"><span class="slash-ic">${it.icon}</span><span class="slash-tx"><b>${esc(i18n.t(it.label))}</b><small>${esc(i18n.t(it.desc))}</small></span><kbd>${esc(it.hint)}</kbd></button>`;
    });
    menu.innerHTML = html;
    menu.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  function slashCheck(b: Block, bt: HTMLElement): void {
    if (b.type === 'code') { closeSlash(); return; }
    const [off] = caretOf(bt), m = b.text.slice(0, off).match(/(?:^|\s)\/([^\s/]*)$/);
    if (!m) { closeSlash(); return; }
    const q = fold(m[1]);
    const items = SLASH.filter(it => !q || fold(i18n.t(it.label)).includes(q) || fold(it.label).includes(q) || it.keys.includes(q));
    if (!items.length) { closeSlash(); return; }
    const plus = !!(slash && slash.id === b.id && slash.plus);
    slash = { id: b.id, start: off - m[1].length - 1, items, i: slash && slash.id === b.id ? Math.min(slash.i, items.length - 1) : 0, plus };
    hideBar();
    const s = getSelection(); let x = 0, y = 0;
    if (s?.rangeCount) { const r = s.getRangeAt(0).cloneRange(); r.collapse(true); const rc = r.getClientRects()[0] ?? bt.getBoundingClientRect(); x = rc.left; y = rc.bottom; }
    const fresh = menu.hidden;
    menu.hidden = false; paintSlash();
    if (fresh) { menu.classList.remove('in'); void menu.offsetWidth; menu.classList.add('in'); }
    const h = menu.offsetHeight, w = menu.offsetWidth;
    menu.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
    menu.style.top = (y + 6 + h > innerHeight - 8 ? Math.max(8, y - h - 28) : y + 6) + 'px';
  }
  /** Échap sur un menu ouvert par « + » : le « / » ajouté disparaît (et le bloc vide créé avec). */
  function cancelSlash(): void {
    const S = slash; closeSlash(); if (!S?.plus) return;
    const b = byId(S.id), bt = btOf(S.id); if (!b || !bt) return;
    const [off] = caretOf(bt);
    edit(() => { b.text = b.text.slice(0, S.start) + b.text.slice(off); return { id: b.id, s: S.start, e: S.start }; });
  }
  function pickSlash(k: number): void {
    const S = slash; if (!S) return;
    const it = S.items[k], b = byId(S.id), bt = btOf(S.id); closeSlash();
    if (!it || !b || !bt) return;
    const [off] = caretOf(bt);
    if (it.inline != null) {
      const ins = it.inline();
      edit(() => { b.text = b.text.slice(0, S.start) + ins + b.text.slice(off); const c = S.start + ins.length; return { id: b.id, s: c, e: c }; });
      if (/\[timer/.test(ins)) { timersDirty = true; }
      o.onCaret();
      return;
    }
    const rest = (b.text.slice(0, S.start) + b.text.slice(off)).replace(/\s+$/, '');
    if (it.md != null) {
      const md = it.md(), cell = Math.max(2, md.indexOf(' |', 2));
      edit(() => {
        let t = b;
        if (rest.trim() === '' && b.type === 'p') b.text = md;
        else { b.text = rest; t = mk('p', md); insertAfterBlock(b, [t]); }
        return { id: t.id, s: 2, e: cell };
      });
      return;
    }
    const type = it.type; if (!type) return;
    if (type === 'image') {
      // Le « /… » tapé disparaît ; l'image arrive au curseur, choisie dans le sélecteur de fichiers.
      edit(() => { b.text = rest; return { id: b.id, s: Math.min(S.start, rest.length), e: Math.min(S.start, rest.length) }; });
      const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = true;
      i.onchange = () => { const fs = [...(i.files ?? [])].filter(f => f.type.startsWith('image/')); if (fs.length) void addImages(fs, b.id, Math.min(S.start, rest.length)); };
      i.click();
      return;
    }
    edit(() => {
      let t = b;
      if (rest.trim() === '' || type === 'p') { b.text = rest; }
      else { b.text = rest; t = mk('p'); insertAfterBlock(b, [t]); }
      convert(t, type, type === 'todo' ? { checked: false } : {});
      if (type === 'divider') { const nb = mk('p'); insertAfterBlock(t, [nb]); return { id: nb.id, s: 0, e: 0 }; }
      return { id: t.id, s: t.text.length, e: t.text.length };
    });
  }

  // ---------- Sélection de blocs ----------
  function paintSel(): void {
    // Blocs sélectionnés (poignée, Échap, ⌘A) : pas de surlignage de texte. Un glisser à cheval garde sa sélection de texte, sinon rien à copier.
    root.classList.toggle('multi', selIds.size > 0 && pinned);
    for (const el of root.querySelectorAll<HTMLElement>('.blk')) el.classList.toggle('sel', selIds.has(el.dataset.id ?? ''));
  }
  const rangeIds = (a: string, z: string): Set<string> => {
    const v = visible(), i = v.findIndex(r => r.b.id === a), j = v.findIndex(r => r.b.id === z);
    if (i < 0 || j < 0) return new Set();
    return new Set(v.slice(Math.min(i, j), Math.max(i, j) + 1).map(r => r.b.id));
  };
  function onSelChange(): void {
    if (!root.isConnected) { cleanup(); return; }
    queueBar();
    const s = getSelection(); if (!s) return;
    const ae = document.activeElement;
    if (ae && root.contains(ae)) { const id = idOf(ae); if (id) last = state() ?? last; }
    if (s.rangeCount && !s.isCollapsed && root.contains(s.anchorNode) && root.contains(s.focusNode)) {
      const a = (s.anchorNode as Node).parentElement?.closest('.bt'), z = (s.focusNode as Node).parentElement?.closest('.bt');
      if (a && z && a !== z) { selIds = rangeIds(idOf(a), idOf(z)); pinned = false; paintSel(); return; }
    }
    if (selIds.size && !pinned) { selIds = new Set(); paintSel(); }
  }
  document.addEventListener('selectionchange', onSelChange);
  const selectedMd = (): string | null => {
    if (!selIds.size) return null;
    // Les blocs du haut de la sélection, avec leurs enfants : une liste imbriquée copiée reste imbriquée.
    return toMarkdown({ v: 1, blocks: tops([...selIds]) });
  };

  // ---------- Sélection en texte à plat (panneau IA, bulle IA, autocomplétion) ----------
  function posOf(node: Node, off: number, edge: 's' | 'e'): { id: string; off: number } | null {
    const bt = (node.nodeType === 1 ? node as Element : node.parentElement)?.closest<HTMLElement>('.bt'); if (!bt) return null;
    const id = idOf(bt), b = byId(id); if (!b) return null;
    if (bt.classList.contains('raw')) return { id, off: offsetIn(bt, node, off) };
    const vis = offsetIn(bt, node, off), full = (bt.textContent ?? '').length;
    return { id, off: vis <= 0 ? 0 : vis >= full ? b.text.length : rawOffset(b.text, vis) };
  }
  function selection(): Sel | null {
    const ae = document.activeElement, base = startOf();
    let a: { id: string; off: number } | null = null, z: { id: string; off: number } | null = null;
    if (ae instanceof HTMLTextAreaElement && root.contains(ae)) { const id = idOf(ae); a = { id, off: ae.selectionStart }; z = { id, off: ae.selectionEnd }; }
    else {
      const s = getSelection(); if (!s || !s.rangeCount || !root.contains(s.anchorNode)) return null;
      const r = s.getRangeAt(0); a = posOf(r.startContainer, r.startOffset, 's'); z = posOf(r.endContainer, r.endOffset, 'e');
    }
    if (!a || !z || !base.has(a.id) || !base.has(z.id)) return null;
    const s0 = (base.get(a.id) ?? 0) + a.off, e0 = (base.get(z.id) ?? 0) + z.off, t = flat();
    return { s: s0, e: e0, text: t.slice(s0, e0) };
  }
  function state(): Focus | null {
    const ae = document.activeElement;
    if (!ae || !root.contains(ae)) return null;
    const bt = ae.closest<HTMLElement>('.bt'), id = idOf(ae);
    if (!id) return null;
    if (!bt) return { id, s: 0, e: 0 };
    const [s, e] = caretOf(bt as Ed); return { id, s, e };
  }
  function replace(s: number, e: number, text: string): void {
    if (!refs().length) return;
    edit(() => T.replaceRange(doc.blocks, s, e, text));
  }
  const api: NoteEditor = {
    el: root,
    doc: () => doc,
    markdown: () => toMarkdown(doc),
    // Les blocs inchangés gardent leur identifiant : le curseur et les toggles repliés survivent au changement.
    setDoc(d) { commit(); const f = state(); if (d !== doc) T.keepIds(doc.blocks, d.blocks); doc = d; ensureOne(); selIds = new Set(); paint(f && byId(f.id) ? f : null); commit(); },
    setReadOnly(v) { ro = v; paint(null); },
    readOnly: () => ro,
    focus() {
      const f = last && byId(last.id) ? last : null;
      if (f) { const bt = btOf(f.id); if (bt) place(bt, f.s, f.e); else blkOf(f.id)?.focus(); return; }
      const b = doc.blocks.find(x => TEXTY(x.type)); if (b) focusAt(b.id, 'end'); else root.focus({ preventScroll: true });
    },
    hasFocus: () => !!document.activeElement && root.contains(document.activeElement),
    state, restore(f) { if (f && byId(f.id)) { const bt = btOf(f.id); if (bt) place(bt, f.s, f.e); } },
    flat, selection,
    value: flat,
    range() { const s = getSelection(); if (!s?.rangeCount || !root.contains(s.anchorNode)) return null; return s.getRangeAt(0).cloneRange(); },
    selectionText() {
      const s = selection(); if (!s) return null;
      if (s.e > s.s) return { text: s.text, end: s.e };
      const f = state(), b = f && byId(f.id); if (!b) return null;
      return { text: b.text, end: (startOf().get(b.id) ?? 0) + b.text.length };
    },
    setSelection(s, e) {
      const rs = refs(), a = locate(rs, s), z = locate(rs, e);
      if (a.r === z.r) { const bt = btOf(a.r.b.id); if (bt) place(bt, a.off, z.off); } else { const bt = btOf(a.r.b.id); if (bt) place(bt, a.off, a.r.b.text.length); }
    },
    replace,
    insertAfter(pos, md) {
      const rs = refs(), a = locate(rs, pos), nb = fromMarkdown(md).blocks;
      edit(() => { insertAfterBlock(a.r.b, nb); const f = nb[nb.length - 1]; return TEXTY(f.type) ? { id: f.id, s: f.text.length, e: f.text.length } : null; });
    },
    appendEnd(md) {
      const nb = fromMarkdown(md).blocks;
      edit(() => { const l = doc.blocks[doc.blocks.length - 1]; if (l && l.type === 'p' && l.text === '') doc.blocks.pop(); doc.blocks.push(...nb); const f = nb[nb.length - 1]; return TEXTY(f.type) ? { id: f.id, s: f.text.length, e: f.text.length } : null; });
    },
    replaceAll(md) { edit(() => { const d = fromMarkdown(md); T.keepIds(doc.blocks, d.blocks); doc = d; return null; }); },
    textBefore() { const f = state(), b = f && byId(f.id); return f && b && TEXTY(b.type) && b.type !== 'code' && f.s === f.e ? b.text.slice(0, f.s) : null; },
    textAfter() { const f = state(), b = f && byId(f.id); return f && b ? b.text.slice(f.e) : ''; },
    replaceNear(back, fwd, text) {
      const f = state(), b = f && byId(f.id), bt = f && btOf(f.id); if (ro || !f || !b || !bt) return;
      commit(); const at = f.s - back; b.text = b.text.slice(0, at) + text + b.text.slice(f.s + fwd);
      setBt(bt, b.text);
      setCaret(bt, at + text.length); changed();
    },
    caretPoint() {
      const s = getSelection(); if (!s?.rangeCount || !root.contains(s.anchorNode)) return null;
      const r = s.getRangeAt(0).cloneRange(); r.collapse(true);
      const rc = r.getClientRects()[0] ?? (s.anchorNode as Node).parentElement?.getBoundingClientRect(); return rc ? { x: rc.left, y: rc.bottom } : null;
    },
    wrap, link,
    repaint, scrollRoot: () => root,
    destroy() { cleanup(); clearTimeout(idle); root.remove(); },
  };
  // ---------- Mise en forme en ligne ----------
  /** Sélection courante dans un bloc de texte brut (pas de code), bornes ordonnées. */
  const textSel = (): { b: Block; bt: HTMLElement; a: number; z: number } | null => {
    const f = state(), b = f && byId(f.id), bt = f && btOf(f.id);
    if (!f || !b || !bt || ro || bt instanceof HTMLTextAreaElement || !TEXTY(b.type)) return null;
    return { b, bt, a: Math.min(f.s, f.e), z: Math.max(f.s, f.e) };
  };
  /** Entoure la sélection du bloc de marques (gras, italique…), ou les retire si elles l'entourent ou la bordent déjà. */
  function wrap(open: string, close: string): void {
    const x = textSel(); if (!x) return;
    const { b, bt, a, z } = x, t = b.text;
    commit();
    const w = wrapped(t, a, z, [open, close]);
    if (w === 'out') { b.text = t.slice(0, a - open.length) + t.slice(a, z) + t.slice(z + close.length); setBt(bt, b.text); setCaret(bt, a - open.length, z - open.length); }
    else if (w === 'in') { b.text = t.slice(0, a) + t.slice(a + open.length, z - close.length) + t.slice(z); setBt(bt, b.text); setCaret(bt, a, z - open.length - close.length); }
    else {
      // Les marques collent au texte : les espaces en bord de sélection restent dehors (« **mot** » et non « ** mot** »).
      let aa = a, zz = z; while (aa < zz && t[aa] === ' ') aa++; while (zz > aa && t[zz - 1] === ' ') zz--;
      if (aa === zz) { aa = zz = a; }
      b.text = t.slice(0, aa) + open + t.slice(aa, zz) + close + t.slice(zz); setBt(bt, b.text); setCaret(bt, aa + open.length, zz + open.length);
    }
    changed(); queueBar(true);
  }
  const fmt = (f: Fmt): void => wrap(...WRAP[f]);
  function clearFmt(): void {
    const x = textSel(); if (!x || x.a === x.z) return;
    commit(); const r = stripRange(x.b.text, x.a, x.z);
    x.b.text = r.text; setBt(x.bt, r.text); setCaret(x.bt, r.a, r.z); changed(); queueBar(true);
  }
  /** ⌘K : sur une sélection, le champ de lien de la barre ; sinon un lien Markdown à compléter. */
  function link(): void {
    const x = textSel(); if (!x) return;
    if (x.a < x.z) { barRange = { id: x.b.id, a: x.a, z: x.z }; showBar('link'); return; }
    commit(); const label = i18n.t('texte');
    x.b.text = x.b.text.slice(0, x.a) + `[${label}](https://)` + x.b.text.slice(x.z); setBt(x.bt, x.b.text);
    const u = x.a + label.length + 3; setCaret(x.bt, u, u + 8); changed();
  }
  function applyLink(v: string): void {
    const R = barRange; hideBar(); if (!R) return;
    const b = byId(R.id); if (!b) return;
    if (!v.trim()) { const bt = btOf(R.id); if (bt) place(bt, R.a, R.z); return; }
    const md = linkFor(b.text.slice(R.a, R.z), v);
    edit(() => { b.text = b.text.slice(0, R.a) + md + b.text.slice(R.z); return { id: b.id, s: R.a + md.length, e: R.a + md.length }; });
    if (md.startsWith('[[')) timersDirty = true;
  }
  /** Texte brut coloré (marques estompées) : `textContent` reste exactement le texte du bloc. */
  function paintLive(bt: HTMLElement, text: string, force = false): void {
    const h = live(text);
    if (!force && liveOf.get(bt) === h) return;
    bt.innerHTML = h; liveOf.set(bt, h);
  }
  function setBt(bt: Ed, text: string): void { if (bt instanceof HTMLTextAreaElement) { bt.value = text; fit(bt); } else paintLive(bt, text, true); }
  /** Après une frappe : recolore le bloc si une marque est apparue ou a disparu, en gardant le curseur. */
  function restyle(bt: HTMLElement, text: string): void {
    if (composing || (!hasMarks(text) && !bt.firstElementChild)) return; // texte simple : un seul nœud, la saisie native reste intacte
    const h = live(text); if (liveOf.get(bt) === h) return;
    const [a, z] = caretOf(bt); bt.innerHTML = h; liveOf.set(bt, h); setCaret(bt, a, z);
  }

  // ---------- Blocs : dupliquer, transformer, déplacer, copier ----------
  /** Blocs visés, dans l'ordre du document, sans ceux déjà contenus dans un autre bloc visé. */
  const tops = (ids: string[]): Block[] => { const rs = refs().filter(r => ids.includes(r.b.id)).map(r => r.b); return rs.filter(b => !rs.some(p => p !== b && within(p, b))); };
  function duplicate(ids: string[], caret?: [number, number]): void {
    const bs = tops(ids); if (!bs.length) return;
    const copies = cloneBlocks(bs);
    edit(() => {
      insertAfterBlock(bs[bs.length - 1], copies);
      if (caret && copies.length === 1 && TEXTY(copies[0].type)) return { id: copies[0].id, s: caret[0], e: caret[1] };
      selIds = new Set(copies.map(c => c.id)); pinned = true; selHead = copies[copies.length - 1].id; anchorId = copies[0].id; return null;
    });
    if (!caret) root.focus({ preventScroll: true });
  }
  function turnInto(ids: string[], t: BlockType, caret?: [number, number]): void {
    const bs = tops(ids).filter(b => TEXTY(b.type)); if (!bs.length) return;
    edit(() => {
      for (const b of bs) if (b.type !== t) convert(b, t, t === 'todo' ? { checked: false } : {});
      return caret && bs.length === 1 ? { id: bs[0].id, s: caret[0], e: caret[1] } : null;
    });
    if (!caret) root.focus({ preventScroll: true });
  }
  function moveBlocks(ids: string[], dir: -1 | 1): void {
    const bs = tops(ids); (dir < 0 ? bs : bs.reverse()).forEach(b => move(b, dir));
    if (selIds.size) root.focus({ preventScroll: true });
  }
  const copyBlocks = (ids: string[]): void => { writeClipboard(toMarkdown({ v: 1, blocks: tops(ids) })); };
  /** Sélection de blocs au clavier : ↑/↓ change de bloc, ⇧ étend depuis l'ancre. */
  function stepSel(dir: -1 | 1, extend: boolean): void {
    const v = visible().map(r => r.b.id), order = v.filter(id => selIds.has(id));
    const head = selHead && selIds.has(selHead) ? selHead : dir < 0 ? order[0] : order[order.length - 1];
    const next = v[v.indexOf(head) + dir]; if (!next) return;
    if (extend) { anchorId = anchorId && selIds.has(anchorId) ? anchorId : head; selIds = rangeIds(anchorId, next); }
    else { selIds = new Set([next]); anchorId = next; }
    selHead = next; pinned = true; paintSel(); blkOf(next)?.scrollIntoView({ block: 'nearest' }); queueBar();
  }
  const selectBlock = (id: string): void => { selIds = new Set([id]); pinned = true; anchorId = selHead = id; root.focus({ preventScroll: true }); getSelection()?.removeAllRanges(); paintSel(); };

  // ---------- Barre de mise en forme ----------
  const coarse = matchMedia('(pointer: coarse)');
  const fb = (f: string, icon: string, label: string, hint = '', on = false, extra = ''): string =>
    `<button type="button" class="fb${on ? ' on' : ''}${extra}" data-f="${f}" title="${esc(i18n.t(label))}${hint ? ' · ' + hint : ''}" aria-label="${esc(i18n.t(label))}"${on ? ' aria-pressed="true"' : ''}>${icon}</button>`;
  const turnBtn = (t: BlockType | null): string => `<button type="button" class="fb fb-turn" data-f="turn" title="${esc(i18n.t('Transformer en'))}" aria-haspopup="menu"><span>${esc(i18n.t(t ? kindOf(t).label : 'Transformer'))}</span>${IC.caret}</button>`;
  function barContent(mode: 'text' | 'blocks' | 'link'): string {
    const ai = o.canAsk?.() ? fb('ai', `${IC.spark}<span>${esc(i18n.t('Demander à l’IA'))}</span>`, 'Demander à l’IA', '', false, ' fb-ai') + '<i class="fsep"></i>' : '';
    if (mode === 'link') {
      return `<input class="fbar-in" type="text" placeholder="${esc(i18n.t('Coller un lien ou le titre d’une note'))}" aria-label="${esc(i18n.t('Lien'))}" autocomplete="off" spellcheck="false" enterkeyhint="done">${fb('link-ok', IC.enter, 'Appliquer le lien', '↵')}`;
    }
    if (mode === 'blocks') {
      const ids = [...selIds], one = ids.length === 1 ? byId(ids[0]) : null;
      return turnBtn(one && TEXTY(one.type) ? one.type : null) + '<i class="fsep"></i>' + fb('dup', IC.dup, 'Dupliquer', '⌘D') + fb('up', IC.up, 'Monter', '⌥⇧↑') + fb('down', IC.down, 'Descendre', '⌥⇧↓') + fb('copy', IC.copy, 'Copier') + fb('del', IC.trash, 'Supprimer', '⌫', false, ' danger');
    }
    const x = textSel(); if (!x) return '';
    const on = (f: Fmt): boolean => !!wrapped(x.b.text, x.a, x.z, WRAP[f]);
    return ai + turnBtn(x.b.type) + '<i class="fsep"></i>'
      + fb('b', '<b>B</b>', 'Gras', '⌘B', on('b')) + fb('i', '<i class="fi">I</i>', 'Italique', '⌘I', on('i') && !on('b')) + fb('u', '<u>U</u>', 'Souligné', '⌘U', on('u')) + fb('s', '<s>S</s>', 'Barré', '⌘⇧X', on('s'))
      + fb('code', IC.code, 'Code', '⌘E', on('code')) + fb('mark', '<span class="fhl">A</span>', 'Surligner', '⌘⇧M', on('mark')) + '<i class="fsep"></i>'
      + fb('link', IC.link, 'Lien', '⌘K') + fb('clear', IC.clear, 'Effacer la mise en forme');
  }
  function hideBar(): void { if (fbar.hidden && !barMode) return; fbar.hidden = true; barMode = null; barHTML = ''; }
  function showBar(mode: 'text' | 'blocks' | 'link'): void {
    const html = barContent(mode); if (!html) { hideBar(); return; }
    const wasHidden = fbar.hidden;
    if (html !== barHTML || mode !== barMode) { fbar.innerHTML = html; barHTML = html; }
    barMode = mode; fbar.dataset.mode = mode; fbar.hidden = false;
    if (wasHidden) { fbar.classList.remove('in'); void fbar.offsetWidth; fbar.classList.add('in'); }
    let r: DOMRect | undefined;
    if (mode === 'blocks') {
      const first = visible().find(x => selIds.has(x.b.id)); r = first && blkOf(first.b.id)?.querySelector(':scope > .brow')?.getBoundingClientRect();
    } else {
      const s = getSelection();
      if (mode === 'text' && s?.rangeCount) { const rs = s.getRangeAt(0).getClientRects(); r = rs[0] ? new DOMRect(rs[0].left, rs[0].top, Math.max(...[...rs].map(q => q.right)) - rs[0].left, rs[rs.length - 1].bottom - rs[0].top) : undefined; }
      if (!r && fbar.dataset.left) r = new DOMRect(+fbar.dataset.left, +(fbar.dataset.top ?? 0), +(fbar.dataset.w ?? 0), +(fbar.dataset.h ?? 0));
    }
    if (!r) { hideBar(); return; }
    Object.assign(fbar.dataset, { left: String(r.left), top: String(r.top), w: String(r.width), h: String(r.height) });
    placeNear(fbar, { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, coarse.matches ? 'below' : 'above', mode !== 'blocks');
    if (mode === 'link') { const inp = fbar.querySelector<HTMLInputElement>('.fbar-in'); if (inp && document.activeElement !== inp) inp.focus(); }
  }
  /** La barre suit la sélection : texte sélectionné dans un bloc, ou plusieurs blocs sélectionnés. */
  function syncBar(): void {
    barFrame = 0;
    if (!root.isConnected) return;
    if (barMode === 'link' && fbar.contains(document.activeElement)) return;
    if (!pop.hidden && popFrom === 'handle') { hideBar(); return; }
    if (ro || mouseIsDown || slash || dragId) { hideBar(); return; }
    if (selIds.size > 1 || (selIds.size === 1 && pinned && pop.hidden)) { showBar('blocks'); return; }
    if (selIds.size) { hideBar(); return; }
    const x = textSel();
    if (x && x.a < x.z) { barRange = { id: x.b.id, a: x.a, z: x.z }; showBar('text'); return; }
    if (pop.hidden || popFrom !== 'bar') hideBar();
  }
  function queueBar(now = false): void { if (now) { cancelAnimationFrame(barFrame); syncBar(); return; } if (!barFrame) barFrame = requestAnimationFrame(syncBar); }

  // ---------- Menu de bloc (poignée) et « Transformer en » ----------
  const mi = (a: string, icon: string, label: string, hint = '', extra = ''): string =>
    `<button type="button" role="menuitem" class="bmi${extra}" data-a="${a}"><span class="bmi-ic">${icon}</span><span class="bmi-l">${esc(i18n.t(label))}</span>${hint ? `<kbd>${esc(hint)}</kbd>` : ''}</button>`;
  function openPop(mode: 'block' | 'turn', r: DOMRect, ids: string[], from: 'handle' | 'bar'): void {
    popFor = ids; popFrom = from; popRect = r;
    const bs = tops(ids), one = bs.length === 1 ? bs[0] : null, texty = bs.some(b => TEXTY(b.type));
    if (mode === 'turn') {
      pop.innerHTML = `<div class="bm-head">${esc(i18n.t('Transformer en'))}</div>` + KINDS.map(k => mi('t:' + k.type, IC[k.type as keyof typeof IC] ?? IC.p, k.label, DIGIT.includes(k.type) ? `⌘⌥${DIGIT.indexOf(k.type)}` : k.hint, one?.type === k.type ? ' on' : '')).join('');
    } else {
      pop.innerHTML = (one ? `<div class="bm-head">${esc(i18n.t(one.type === 'divider' ? 'Séparateur' : one.type === 'image' ? 'Image' : kindOf(one.type).label))}</div>` : `<div class="bm-head">${esc(i18n.t('Blocs sélectionnés'))} · ${bs.length}</div>`)
        + (texty ? mi('turn', IC.p, 'Transformer en', '›', ' sub') : '')
        + mi('dup', IC.dup, 'Dupliquer', '⌘D') + mi('up', IC.up, 'Monter', '⌥⇧↑') + mi('down', IC.down, 'Descendre', '⌥⇧↓') + mi('copy', IC.copy, 'Copier en Markdown')
        + '<i class="bm-sep"></i>' + mi('del', IC.trash, 'Supprimer', '⌫', ' danger');
    }
    pop.dataset.mode = mode; pop.hidden = false;
    pop.classList.remove('in'); void pop.offsetWidth; pop.classList.add('in');
    placeNear(pop, { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, 'below');
    if (from === 'handle') (pop.querySelector<HTMLElement>('.bmi.on') ?? pop.querySelector<HTMLElement>('.bmi'))?.focus({ preventScroll: true });
    hideBar();
  }
  function closePop(refocus = false): void {
    if (pop.hidden) return; pop.hidden = true;
    if (refocus && popFrom === 'handle') root.focus({ preventScroll: true });
    if (refocus && popFrom === 'bar' && barRange) { const bt = btOf(barRange.id); if (bt) place(bt, barRange.a, barRange.z); }
  }
  function popAct(a: string): void {
    const ids = popFor;
    if (a === 'turn') { if (popRect) openPop('turn', popRect, ids, popFrom); return; }
    const caret: [number, number] | undefined = popFrom === 'bar' && barRange ? [barRange.a, barRange.z] : undefined;
    closePop();
    if (a.startsWith('t:')) { turnInto(ids, a.slice(2) as BlockType, caret); return; }
    switch (a) {
      case 'dup': duplicate(ids); break;
      case 'up': moveBlocks(ids, -1); break;
      case 'down': moveBlocks(ids, 1); break;
      case 'copy': copyBlocks(ids); root.focus({ preventScroll: true }); break;
      case 'del': deleteBlocks(new Set(ids)); break;
    }
  }
  pop.addEventListener('mousedown', e => e.preventDefault());
  pop.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]'); if (b) popAct(b.dataset.a ?? ''); });
  pop.addEventListener('keydown', e => {
    const items = [...pop.querySelectorAll<HTMLElement>('.bmi')], i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus(); }
    else if (e.key === 'ArrowRight' && (document.activeElement as HTMLElement)?.dataset.a === 'turn') { e.preventDefault(); popAct('turn'); }
    else if (e.key === 'ArrowLeft' && pop.dataset.mode === 'turn' && popRect && popFrom === 'handle') { e.preventDefault(); openPop('block', popRect, popFor, 'handle'); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(true); }
    else if (e.key === 'Tab') { e.preventDefault(); }
  });
  fbar.addEventListener('mousedown', e => { if (!(e.target as HTMLElement).closest('input')) e.preventDefault(); });
  fbar.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-f]'); if (!btn) return;
    const f = btn.dataset.f ?? '';
    switch (f) {
      case 'ai': hideBar(); o.onAsk?.(); return;
      case 'turn': {
        const ids = barMode === 'blocks' ? [...selIds] : barRange ? [barRange.id] : [];
        if (!pop.hidden) { closePop(); return; }
        if (ids.length) openPop('turn', btn.getBoundingClientRect(), ids, barMode === 'blocks' ? 'handle' : 'bar');
        return;
      }
      case 'link': { const x = textSel(); if (x) { barRange = { id: x.b.id, a: x.a, z: x.z }; showBar('link'); } return; }
      case 'link-ok': applyLink(fbar.querySelector<HTMLInputElement>('.fbar-in')?.value ?? ''); return;
      case 'clear': clearFmt(); return;
      case 'dup': duplicate([...selIds]); return;
      case 'up': moveBlocks([...selIds], -1); return;
      case 'down': moveBlocks([...selIds], 1); return;
      case 'copy': copyBlocks([...selIds]); return;
      case 'del': hideBar(); deleteBlocks(selIds); return;
      default: if (f in WRAP) fmt(f as Fmt);
    }
  });
  fbar.addEventListener('keydown', e => {
    const inp = (e.target as HTMLElement).closest<HTMLInputElement>('.fbar-in'); if (!inp) return;
    if (e.key === 'Enter') { e.preventDefault(); applyLink(inp.value); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); applyLink(''); }
  });
  const onDocDown = (e: MouseEvent): void => {
    const t = e.target as Node;
    if (!pop.hidden && !pop.contains(t) && !fbar.contains(t) && !(t instanceof Element && t.closest('.bh'))) closePop();
    if (barMode === 'link' && !fbar.contains(t)) hideBar();
  };
  const onUp = (): void => { if (!mouseIsDown) return; mouseIsDown = false; queueBar(); };
  const onScroll = (): void => { if (!pop.hidden) closePop(); if (!fbar.hidden && barMode !== 'link') queueBar(); };
  document.addEventListener('mousedown', onDocDown, true);
  addEventListener('mouseup', onUp);
  document.addEventListener('scroll', onScroll, true);
  function cleanup(): void {
    document.removeEventListener('selectionchange', onSelChange); document.removeEventListener('mousedown', onDocDown, true);
    removeEventListener('mouseup', onUp); removeEventListener('mouseup', endCross, true); document.removeEventListener('scroll', onScroll, true);
    menu.remove(); fbar.remove(); pop.remove();
  }

  /** Bouton « + » : ouvre le menu « / » sur le bloc vide, ou sur un nouveau bloc dessous (⌥ : dessus). */
  function addBelow(id: string, above: boolean): void {
    const b = byId(id); if (!b) return;
    let t = b;
    if (b.type === 'p' && b.text === '') edit(() => { b.text = '/'; return { id: b.id, s: 1, e: 1 }; });
    else {
      // Dans une liste imbriquée, un paragraphe en sortirait (canNest) : le nouveau bloc prend le type de la liste.
      const par = refOf(b.id)?.parent;
      t = mk(above && LISTY.has(b.type) && par && LISTY.has(par.type) ? b.type : 'p', '/');
      edit(() => {
        if (above) { const r = refOf(b.id); if (r) r.list.splice(r.list.indexOf(b), 0, t); } else insertAfterBlock(b, [t]);
        return { id: t.id, s: 1, e: 1 };
      });
    }
    const bt = btOf(t.id); if (!(bt instanceof HTMLElement) || bt instanceof HTMLTextAreaElement) return;
    slash = null; slashCheck(t, bt); if (slash) (slash as { plus: boolean }).plus = true;
  }

  // ---------- Événements ----------
  const toRaw = (bt: Ed): void => { if (!(bt instanceof HTMLTextAreaElement) && !bt.classList.contains('raw') && !ro) activate(bt); };
  root.addEventListener('focusin', e => {
    const bt = (e.target as HTMLElement).closest<Ed>('.bt'); if (!bt || painting) return;
    toRaw(bt); activeId = idOf(bt); blkOf(activeId)?.classList.add('editing'); anchorId = activeId; last = state() ?? last;
  });
  root.addEventListener('focusout', e => {
    const bt = (e.target as HTMLElement).closest<Ed>('.bt'); if (!bt || painting || !bt.isConnected) return;
    if (!document.hasFocus()) return;
    setTimeout(() => { const ae = document.activeElement; if (bt.isConnected && ae !== bt && (bt instanceof HTMLTextAreaElement || bt.classList.contains('raw')) && crossing !== idOf(bt) && !(slash && menu.contains(ae)) && !fbar.contains(ae) && !pop.contains(ae)) { leave(bt); closeSlash(); } }, 0);
  });
  root.addEventListener('input', e => {
    const t = e.target as HTMLElement;
    if (t.classList.contains('blang')) { const b = byId(idOf(t)); if (b) { const v = (t as HTMLInputElement).value.replace(/[^\w+#.-]/g, ''); if (v) b.lang = v; else delete b.lang; changed(); } return; }
    const bt = t.closest<Ed>('.bt'); if (!bt || ro) return;
    const b = byId(idOf(bt)); if (!b) return;
    const before = b.text;
    b.text = bt instanceof HTMLTextAreaElement ? bt.value : (bt.textContent ?? '').replace(/ /g, ' ').replace(/​/g, '');
    if (/\[timer/i.test(before) || /\[timer/i.test(b.text)) timersDirty = true;
    pinned = false;
    if (bt instanceof HTMLTextAreaElement) { fit(bt); changed(); return; }
    if (shortcut(b, bt)) return;
    if (!(e as InputEvent).isComposing) restyle(bt, b.text);
    slashCheck(b, bt); changed();
  });
  root.addEventListener('compositionstart', () => { composing = true; });
  root.addEventListener('compositionend', e => {
    composing = false;
    const bt = (e.target as HTMLElement).closest<Ed>('.bt'), b = bt && byId(idOf(bt));
    if (bt && b && !(bt instanceof HTMLTextAreaElement)) restyle(bt, b.text);
  });
  root.addEventListener('change', e => { if ((e.target as HTMLElement).classList.contains('blang')) repaint(); });

  function lineEdge(bt: Ed, dir: -1 | 1): boolean {
    if (bt instanceof HTMLTextAreaElement) { const v = bt.value, p = bt.selectionStart; return dir < 0 ? !v.slice(0, p).includes('\n') : !v.slice(p).includes('\n'); }
    const s = getSelection(); if (!s || !s.rangeCount) return true;
    const r = s.getRangeAt(0).cloneRange(); r.collapse(dir < 0);
    const rc = r.getClientRects()[0] ?? r.getBoundingClientRect(), box = bt.getBoundingClientRect();
    if (!rc || (rc.width === 0 && rc.height === 0 && rc.top === 0)) return true;
    const lh = parseFloat(getComputedStyle(bt).lineHeight) || 24;
    return dir < 0 ? rc.top - box.top < lh * 0.8 : box.bottom - rc.bottom < lh * 0.8;
  }
  function go(b: Block, dir: -1 | 1, at: 'start' | 'end'): boolean {
    const n = neighbour(b, dir); if (!n) return false;
    if (TEXTY(n.type)) focusAt(n.id, at); else { const el = blkOf(n.id); if (el) { activeId = null; el.focus(); } }
    return true;
  }

  root.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (o.beforeKey(e)) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key;
    if (slash) {
      if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); slash.i = (slash.i + (k === 'ArrowDown' ? 1 : -1) + slash.items.length) % slash.items.length; paintSlash(); return; }
      if (k === 'Enter' || k === 'Tab') { e.preventDefault(); pickSlash(slash.i); return; }
      if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelSlash(); return; }
    }
    if ((e.target as HTMLElement).classList.contains('blang')) return; // champ de langue : ⌘Z et Entrée natifs
    if (mod && !e.altKey && (k === 'z' || k === 'Z')) { e.preventDefault(); if (ro) return; jump(e.shiftKey ? 1 : -1); return; }
    if (mod && !e.altKey && (k === 'y' || k === 'Y')) { e.preventDefault(); if (!ro) jump(1); return; }
    if (ro) return;
    // Texte sélectionné à cheval sur plusieurs blocs (à la souris ou ⇧+flèches) : la frappe remplace le texte, pas les blocs entiers.
    if (selIds.size && !pinned && !mod && !e.altKey && (k === 'Backspace' || k === 'Delete' || k === 'Enter' || k.length === 1)) {
      const sel = selection();
      if (sel && sel.s !== sel.e) { e.preventDefault(); selIds = new Set(); paintSel(); hideBar(); replace(sel.s, sel.e, k.length === 1 ? k : ''); return; }
    }
    if (selIds.size) {
      if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); deleteBlocks(selIds); return; }
      if (k === 'Escape') { e.preventDefault(); selIds = new Set(); pinned = false; paintSel(); hideBar(); closePop(); return; }
      if (mod && k === 'a') { e.preventDefault(); selIds = new Set(visible().map(r => r.b.id)); pinned = true; paintSel(); queueBar(); return; }
      // Blocs sélectionnés sans texte sélectionné : rien ne déclencherait l'événement copy natif dans WebKit.
      if (mod && !e.altKey && (k === 'c' || k === 'x') && pinned) {
        e.preventDefault(); const md = selectedMd(); if (md == null) return;
        writeClipboard(md); if (k === 'x') deleteBlocks(selIds); return;
      }
      if (mod && (k === 'c' || k === 'x')) return;
      if (mod && !e.altKey && !e.shiftKey && k.toLowerCase() === 'd') { e.preventDefault(); e.stopPropagation(); duplicate([...selIds]); return; }
      if (e.altKey && e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); moveBlocks([...selIds], k === 'ArrowUp' ? -1 : 1); return; }
      if (mod && e.altKey && /^Digit[0-6]$/.test(e.code)) { e.preventDefault(); turnInto([...selIds], DIGIT[+e.code.slice(5)]); return; }
      if (pinned && !mod && !e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); stepSel(k === 'ArrowUp' ? -1 : 1, e.shiftKey); return; }
      if (pinned && k === 'Enter' && !mod) {
        e.preventDefault(); const first = visible().find(r => selIds.has(r.b.id))?.b;
        selIds = new Set(); pinned = false; paintSel(); hideBar();
        if (first && TEXTY(first.type)) focusAt(first.id, 'end'); return;
      }
      if (k.length === 1 || k === 'Enter') { e.preventDefault(); selIds = new Set(); pinned = false; paintSel(); hideBar(); return; }
    }
    const t = e.target as HTMLElement;
    const bt = t.closest<Ed>('.bt');
    if (!bt) {
      const blk = t.classList.contains('blk') ? t : null, b = blk && byId(blk.dataset.id ?? ''); if (!b) return;
      if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); edit(() => { const p = neighbour(b, -1) ?? neighbour(b, 1); removeBlock(b); ensureOne(); return p && TEXTY(p.type) ? { id: p.id, s: p.text.length, e: p.text.length } : null; }); return; }
      if (k === 'Enter') { e.preventDefault(); const nb = mk('p'); edit(() => { insertAfterBlock(b, [nb]); return { id: nb.id, s: 0, e: 0 }; }); return; }
      if (k === 'ArrowUp' || k === 'ArrowLeft') { e.preventDefault(); go(b, -1, 'end'); return; }
      if (k === 'ArrowDown' || k === 'ArrowRight') { e.preventDefault(); go(b, 1, 'start'); return; }
      return;
    }
    const b = byId(idOf(bt)); if (!b) return;
    const [s, z] = caretOf(bt), collapsedSel = s === z, code = b.type === 'code';
    if (e.altKey && e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); move(b, k === 'ArrowUp' ? -1 : 1); return; }
    if (mod && !e.altKey && !e.shiftKey && k.toLowerCase() === 'd') { e.preventDefault(); e.stopPropagation(); duplicate([b.id], [s, z]); return; }
    if (mod && e.altKey && /^Digit[0-6]$/.test(e.code) && TEXTY(b.type)) { e.preventDefault(); turnInto([b.id], DIGIT[+e.code.slice(5)], code ? [0, 0] : [s, z]); return; }
    if (mod && e.shiftKey && !e.altKey && !code) {
      const kk = k.toLowerCase();
      if (kk === 'x') { e.preventDefault(); fmt('s'); return; }
      if (kk === 'm') { e.preventDefault(); fmt('mark'); return; }
    }
    if (mod && !e.altKey && !e.shiftKey && !code) {
      const kk = k.toLowerCase();
      if (kk === 'e') { e.preventDefault(); fmt('code'); return; }
      if (kk === 'b') { e.preventDefault(); wrap('**', '**'); return; }
      if (kk === 'i') { e.preventDefault(); wrap('*', '*'); return; }
      if (kk === 'u') { e.preventDefault(); wrap('<u>', '</u>'); return; }
      // ⌘K sur du texte sélectionné : lien ; sans sélection, il reste la palette de commandes.
      if (kk === 'k' && !collapsedSel) { e.preventDefault(); e.stopPropagation(); link(); return; }
    }
    if (mod && !e.altKey && k.toLowerCase() === 'a') {
      const len = bt instanceof HTMLTextAreaElement ? bt.value.length : (bt.textContent ?? '').length;
      if (len === 0 || (s === 0 && z === len)) { e.preventDefault(); selIds = new Set(visible().map(r => r.b.id)); pinned = true; paintSel(); }
      return;
    }
    if (k === 'Enter' && !mod && !e.altKey) {
      if (code) return;
      e.preventDefault(); closeSlash();
      // ⇧Entrée dans un paragraphe, une citation ou un encadré : saut de ligne dans le bloc.
      if (e.shiftKey && !(bt instanceof HTMLTextAreaElement) && (b.type === 'p' || b.type === 'quote' || b.type === 'callout')) { softBreak(b, bt, s, z); return; }
      split(b, Math.min(s, z), Math.max(s, z)); return;
    }
    if (k === 'Enter' && mod && code) { e.preventDefault(); const nb = mk('p'); edit(() => { insertAfterBlock(b, [nb]); return { id: nb.id, s: 0, e: 0 }; }); return; }
    if (k === 'Backspace' && collapsedSel && s === 0) {
      if (code && b.text !== '') return; // début d'un bloc de code : rien à faire
      e.preventDefault(); backspace(b); return;
    }
    if (k === 'Delete' && collapsedSel && s === b.text.length && !code) { e.preventDefault(); mergeDown(b); return; }
    if (k === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      if (code && !e.shiftKey) { document.execCommand('insertText', false, '  '); return; }
      if (e.shiftKey) { if (refOf(b.id)?.parent) edit(() => { outdent(b); return { id: b.id, s, e: z }; }); return; }
      const r = refOf(b.id), prev = r?.list[r.list.indexOf(b) - 1];
      if (prev && canNest(prev, b) && (prev.type === 'toggle' || LISTY.has(prev.type))) edit(() => { indent(b); return { id: b.id, s, e: z }; });
      return;
    }
    if (!mod && !e.altKey && !e.shiftKey && collapsedSel) {
      const len = bt instanceof HTMLTextAreaElement ? bt.value.length : (bt.textContent ?? '').length;
      if (k === 'ArrowUp' && lineEdge(bt, -1)) { if (go(b, -1, 'end')) e.preventDefault(); return; }
      if (k === 'ArrowDown' && lineEdge(bt, 1)) { if (go(b, 1, 'start')) e.preventDefault(); return; }
      if (k === 'ArrowLeft' && s === 0) { if (go(b, -1, 'end')) e.preventDefault(); return; }
      if (k === 'ArrowRight' && s === len) { if (go(b, 1, 'start')) e.preventDefault(); return; }
    }
    if (k === 'Escape' && !slash) { e.preventDefault(); hideBar(); selectBlock(b.id); queueBar(); }
  });
  const flatPos = (b: Block, off: number): number => (startOf().get(b.id) ?? 0) + off;
  function softBreak(b: Block, bt: HTMLElement, s: number, z: number): void {
    const a = Math.min(s, z);
    commit(); b.text = b.text.slice(0, a) + '\n' + b.text.slice(Math.max(s, z));
    setBt(bt, b.text); setCaret(bt, a + 1); commit(); changed();
  }

  root.addEventListener('mousedown', e => {
    const t = e.target as HTMLElement;
    mouseIsDown = !t.closest('.bplus, .bh'); hideBar();
    if (t.closest('.bplus')) { e.preventDefault(); return; }
    if (t.closest('.bh') && !ro) { const blk = t.closest<HTMLElement>('.blk'); if (blk) blk.draggable = true; return; }
    if (e.shiftKey && !ro) {
      const blk = t.closest<HTMLElement>('.blk'), a = anchorId ?? last?.id;
      if (blk && a) { e.preventDefault(); selIds = rangeIds(a, blk.dataset.id ?? ''); pinned = true; paintSel(); root.focus({ preventScroll: true }); getSelection()?.removeAllRanges(); }
      return;
    }
    if (selIds.size && !t.closest('.bh')) { selIds = new Set(); pinned = false; paintSel(); }
    if (slash && !menu.contains(t)) closeSlash();
    const raw = t.closest<HTMLElement>('.bt.raw');
    crossFrom = raw && e.button === 0 ? idOf(raw) : null; crossing = null;
  });
  // Glisser depuis le bloc en édition : le navigateur borne la sélection à cet élément éditable. Dès que la souris
  // entre dans un autre bloc, le bloc cesse d'être éditable (même texte, l'ancre du glisser natif reste valide) et la
  // sélection s'étend sur les blocs ; au relâchement il reprend son rendu et la sélection est reportée dessus.
  root.addEventListener('mousemove', e => {
    if (!crossFrom || crossing) return;
    if (!(e.buttons & 1)) { crossFrom = null; return; }
    const over = (e.target as HTMLElement).closest?.<HTMLElement>('.blk'); if (!over || over.dataset.id === crossFrom) return;
    const bt = btOf(crossFrom);
    if (!bt || bt instanceof HTMLTextAreaElement || !bt.classList.contains('raw')) { crossFrom = null; return; }
    crossing = crossFrom; bt.contentEditable = 'false'; closeSlash();
  });
  const endCross = (): void => {
    const id = crossing; crossFrom = crossing = null; if (!id) return;
    const s = getSelection(), bt = btOf(id);
    const a = s?.anchorNode ? posOf(s.anchorNode, s.anchorOffset, 's') : null, z = s?.focusNode ? posOf(s.focusNode, s.focusOffset, 'e') : null;
    if (bt) leave(bt);
    if (!s || !a || !z) return;
    const at = (p: { id: string; off: number }): [Node, number] | null => { const el = btOf(p.id), b = byId(p.id); return el instanceof HTMLTextAreaElement || !el || !b ? null : pointAt(el, visOffset(b.text, p.off)); };
    const pa = at(a), pz = at(z); if (pa && pz) s.setBaseAndExtent(pa[0], pa[1], pz[0], pz[1]);
  };
  addEventListener('mouseup', endCross, true);
  root.addEventListener('mouseup', () => {
    mouseIsDown = false;
    // Texte sélectionné dans un bloc rendu : il passe en Markdown en gardant la sélection, pour la barre de mise en forme.
    const sel = getSelection();
    if (!ro && sel && sel.rangeCount && !sel.isCollapsed) {
      const r = sel.getRangeAt(0), bt = (r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer as Element : r.commonAncestorContainer.parentElement)?.closest<HTMLElement>('.bt');
      if (bt && root.contains(bt) && !bt.classList.contains('raw') && !(bt instanceof HTMLTextAreaElement)) {
        const a = posOf(r.startContainer, r.startOffset, 's'), z = posOf(r.endContainer, r.endOffset, 'e');
        if (a && z && a.id === z.id && a.off < z.off) place(bt, a.off, z.off);
      }
    }
    queueBar();
  });
  root.addEventListener('mouseup', () => { for (const el of root.querySelectorAll<HTMLElement>('.blk[draggable="true"]')) if (!dragId) el.draggable = false; });
  root.addEventListener('click', e => {
    const t = e.target as HTMLElement;
    const ck = t.closest<HTMLElement>('[data-ck]');
    if (ck) {
      if (ro) return;
      const b = byId(idOf(ck)); if (!b) return;
      commit(); if (b.checked) delete b.checked; else { b.checked = true; delete b.doing; } delete b.doing;
      ck.classList.toggle('on', !!b.checked); ck.classList.remove('mid'); ck.setAttribute('aria-checked', String(!!b.checked)); ck.closest('.blk')?.classList.toggle('done', !!b.checked);
      commit(); o.onChange(doc); return;
    }
    const tg = t.closest<HTMLElement>('[data-tg]');
    if (tg) {
      const b = byId(idOf(tg)); if (!b) return;
      if (collapsed.has(b.id) || !b.children?.length) {
        collapsed.delete(b.id);
        if (!b.children?.length && !ro) { edit(() => { const c = mk('p'); b.children = [c]; return { id: c.id, s: 0, e: 0 }; }); return; }
      } else collapsed.add(b.id);
      const open = !collapsed.has(b.id); tg.classList.toggle('open', open); tg.setAttribute('aria-expanded', String(open));
      const kids = tg.closest('.blk')?.querySelector<HTMLElement>(':scope > .bkids'); if (kids) kids.hidden = !open;
      return;
    }
    const plus = t.closest<HTMLElement>('.bplus');
    if (plus) { if (!ro) addBelow(idOf(plus), e.altKey); return; }
    if (t.closest('.bh')) {
      const blk = t.closest<HTMLElement>('.blk'), id = blk?.dataset.id ?? ''; if (!blk || ro) return;
      if (!pop.hidden && popFor.includes(id) && popFrom === 'handle') { closePop(true); return; }
      const ids = selIds.has(id) ? [...selIds] : [id];
      selIds = new Set(ids); pinned = true; anchorId = selHead = id; paintSel(); root.focus({ preventScroll: true }); getSelection()?.removeAllRanges();
      openPop('block', t.closest('.bh')!.getBoundingClientRect(), ids, 'handle'); return;
    }
    if (ro) return;
    // Fin d'un glisser à cheval sur plusieurs blocs : la sélection reste, rien ne passe en édition.
    if (selIds.size && !pinned) return;
    if (t.closest('[data-edit]')) { const id = idOf(t); const bt = btOf(id); if (bt) place(bt, (byId(id)?.text ?? '').length); return; }
    const w = t.closest('.bwid');
    if (w) { if (!t.closest(INTERACTIVE)) { const id = idOf(t), bt = btOf(id); if (bt) place(bt, (byId(id)?.text ?? '').length); } return; }
    if (t.closest(INTERACTIVE) || t.closest('.blang')) return;
    const bt = t.closest<HTMLElement>('.bt');
    if (bt && !bt.classList.contains('raw') && !(bt instanceof HTMLTextAreaElement)) {
      const s = getSelection();
      if (s && !s.isCollapsed) return; // sélection de texte rendu : on ne passe pas en édition
      const b = byId(idOf(bt)); if (!b) return;
      let vis = (bt.textContent ?? '').length;
      if (s?.rangeCount && bt.contains(s.anchorNode)) vis = offsetIn(bt, s.anchorNode as Node, s.anchorOffset);
      place(bt, rawOffset(b.text, vis)); return;
    }
    if (t.classList.contains('bpad') || t === root) {
      const lastB = doc.blocks[doc.blocks.length - 1];
      if (lastB && lastB.type === 'p' && lastB.text === '') { focusAt(lastB.id, 'start'); return; }
      const nb = mk('p'); edit(() => { doc.blocks.push(nb); return { id: nb.id, s: 0, e: 0 }; }); return;
    }
    const row = t.closest<HTMLElement>('.brow');
    if (row && (t === row || t.classList.contains('bm'))) { const id = idOf(row), b = byId(id); if (b && TEXTY(b.type)) focusAt(id, 'end'); }
  });
  menu.addEventListener('mousedown', e => { e.preventDefault(); const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); if (b) pickSlash(+(b.dataset.i ?? 0)); });

  // ---------- Images collées ou déposées ----------
  /** Insère les images au curseur `off` du bloc `id` (voir `T.insertImages`), le curseur passe dessous pour continuer d'écrire. */
  async function addImages(files: File[], id: string | null, off: number): Promise<void> {
    const got = await Promise.all(files.slice(0, 12).map(f => readImage(f).catch(() => null)));
    const ok = got.filter((x): x is NonNullable<typeof x> => !!x);
    if (ok.length < got.length) toast(i18n.t('Image illisible ou trop lourde, même réduite.'));
    if (!ok.length || ro) return;
    edit(() => {
      const b = id ? byId(id) ?? null : null;
      return T.insertImages(doc.blocks, b, Math.min(off, b?.text.length ?? 0), ok.map(x => mk('image', x.alt, { src: x.src })));
    });
  }

  root.addEventListener('paste', e => {
    if (ro) return;
    const imgs = imageFiles(e.clipboardData, true);
    if (imgs.length) {
      e.preventDefault();
      const at = (e.target as HTMLElement).closest<HTMLElement>('.blk'), ed = at?.querySelector<Ed>(':scope > .brow .bt');
      void addImages(imgs, at ? idOf(at) : null, ed ? Math.min(...caretOf(ed)) : Infinity);
      return;
    }
    const bt = (e.target as HTMLElement).closest<Ed>('.bt'); if (!bt) return;
    let text = e.clipboardData?.getData('text/plain') ?? ''; if (!text) return;
    e.preventDefault();
    const b = byId(idOf(bt)); text = text.replace(/\r\n?/g, '\n');
    // Sélection à cheval sur plusieurs blocs : le collage la remplace.
    const sel = selIds.size && !pinned ? selection() : null;
    if (sel && sel.s !== sel.e) { selIds = new Set(); paintSel(); edit(() => T.paste(doc.blocks, sel.s, sel.e, text)); return; }
    if (!text.includes('\n') || !b || b.type === 'code') { document.execCommand('insertText', false, text); return; }
    const [s, z] = caretOf(bt), base = flatPos(b, 0);
    edit(() => T.paste(doc.blocks, base + Math.min(s, z), base + Math.max(s, z), text));
  });
  // Copier / couper : blocs sélectionnés (poignée, ⌘A) en Markdown ; texte à cheval sur plusieurs blocs en texte brut.
  const textAcross = (): Sel | null => { if (!selIds.size || pinned) return null; const s = selection(); return s && s.s !== s.e ? s : null; };
  root.addEventListener('copy', e => {
    const t = textAcross(); if (t) { e.preventDefault(); e.clipboardData?.setData('text/plain', t.text); return; }
    const md = selectedMd(); if (md == null) return; e.preventDefault(); e.clipboardData?.setData('text/plain', md);
  });
  root.addEventListener('cut', e => {
    if (ro) return;
    const t = textAcross(); if (t) { e.preventDefault(); e.clipboardData?.setData('text/plain', t.text); selIds = new Set(); paintSel(); replace(t.s, t.e, ''); return; }
    const md = selectedMd(); if (md == null) return; e.preventDefault(); e.clipboardData?.setData('text/plain', md); deleteBlocks(selIds);
  });

  // Glisser-déposer par la poignée.
  root.addEventListener('dragstart', e => {
    const blk = (e.target as HTMLElement).closest?.<HTMLElement>('.blk[draggable="true"]'); if (!blk) return;
    dragId = blk.dataset.id ?? null; e.dataTransfer?.setData('text/plain', toMarkdown({ v: 1, blocks: [byId(dragId ?? '') ?? mk('p')] }));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    blk.classList.add('dragging');
  });
  const dropAt = (e: DragEvent): { b: Block; after: boolean; rect: DOMRect } | null => {
    const blk = (e.target as HTMLElement).closest?.<HTMLElement>('.blk'); if (!blk || !dragId) return null;
    const b = byId(blk.dataset.id ?? ''); const row = blk.querySelector<HTMLElement>(':scope > .brow'); if (!b || !row) return null;
    const rect = row.getBoundingClientRect(); return { b, after: e.clientY > rect.top + rect.height / 2, rect };
  };
  const filesIn = (e: DragEvent): boolean => !dragId && !ro && [...(e.dataTransfer?.types ?? [])].includes('Files');
  /** Bloc sous le pointeur pendant un dépôt de fichiers : l'image va avant ou après lui. */
  const fileAt = (e: DragEvent): { b: Block; after: boolean; rect: DOMRect } | null => {
    const blk = (e.target as HTMLElement).closest?.<HTMLElement>('.blk'), b = blk && byId(blk.dataset.id ?? ''), row = blk?.querySelector<HTMLElement>(':scope > .brow');
    if (!b || !row) return null; const rect = row.getBoundingClientRect(); return { b, after: e.clientY > rect.top + rect.height / 2, rect };
  };
  root.addEventListener('dragover', e => {
    if (filesIn(e)) {
      e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      const d = fileAt(e), rr = root.getBoundingClientRect(); dropLine.hidden = !d;
      if (d) dropLine.style.top = (d.after ? d.rect.bottom : d.rect.top) - rr.top + root.scrollTop + 'px';
      return;
    }
    if (!dragId) return; e.preventDefault();
    const d = dropAt(e), rr = root.getBoundingClientRect(); if (!d) { dropLine.hidden = true; return; }
    dropLine.hidden = false; dropLine.style.top = (d.after ? d.rect.bottom : d.rect.top) - rr.top + root.scrollTop + 'px';
  });
  root.addEventListener('dragleave', e => { if (!dragId && !root.contains(e.relatedTarget as Node | null)) dropLine.hidden = true; });
  root.addEventListener('drop', e => {
    if (!filesIn(e)) return;
    const imgs = imageFiles(e.dataTransfer); dropLine.hidden = true; if (!imgs.length) return; // .md… : import de notes (app.ts)
    // Sinon l'import de fichiers de la fenêtre (app.ts) en ferait une note et redessinerait la page sous l'éditeur.
    e.preventDefault(); e.stopPropagation();
    const d = fileAt(e);
    void addImages(imgs, d?.b.id ?? null, d ? (d.after ? Infinity : 0) : Infinity);
  });
  root.addEventListener('drop', e => { if (!dragId) return; e.preventDefault(); const d = dropAt(e), src = byId(dragId); dragId = null; dropLine.hidden = true; if (d && src) moveTo(src, d.b, d.after); });
  root.addEventListener('dragend', () => { dragId = null; dropLine.hidden = true; for (const el of root.querySelectorAll<HTMLElement>('.blk')) { el.draggable = false; el.classList.remove('dragging'); } });

  paint(null);
  return api;
}
