// Éditeur de notes en blocs (à la Notion) : un élément éditable par bloc, le document est une liste de blocs (types.ts `NoteDoc`).
// Le bloc actif s'affiche en texte brut (Markdown en ligne) ; les autres sont rendus. Aucun accès au store ici : l'application
// reçoit les changements par `onChange` et réécrit le Markdown de la note (blocks.ts `toMarkdown`).
import type { Block, BlockType, NoteDoc } from '../../types.ts';
import { esc, renderInline, renderBlocks } from '../../lib/markdown.ts';
import type { RenderState } from '../../lib/markdown.ts';
import { fold } from '../../lib/fuzzy.ts';
import * as i18n from '../../ui/i18n.ts';
import { mk, toMarkdown, fromMarkdown } from './blocks.ts';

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
interface Ref { b: Block; list: Block[]; parent: Block | null; hid: boolean }
const LISTY = new Set<BlockType>(['todo', 'bullet', 'number']);
const TEXTY = (t: BlockType): boolean => t !== 'divider' && t !== 'image';
const canNest = (p: Block | null, b: Block): boolean => !p || p.type === 'toggle' || (LISTY.has(p.type) && LISTY.has(b.type));
const PH: Record<string, string> = { p: 'Tape / pour les blocs', h1: 'Titre 1', h2: 'Titre 2', h3: 'Titre 3', todo: 'À faire', bullet: 'Liste', number: 'Liste', quote: 'Citation', callout: 'Encadré', toggle: 'Bloc repliable' };
/** Éléments d'un rendu qui restent cliquables : ils n'ouvrent pas le bloc en édition. */
const INTERACTIVE = 'a, button, input, select, textarea, summary, th, .timer, .calc, .wikilink, .tag, svg, .er-scroll, [data-no-edit]';

const SLASH: { label: string; hint: string; type: BlockType; keys: string }[] = [
  { label: 'Texte', hint: '', type: 'p', keys: 'texte paragraphe p' },
  { label: 'Titre 1', hint: '#', type: 'h1', keys: 'titre h1 grand' },
  { label: 'Titre 2', hint: '##', type: 'h2', keys: 'titre h2 moyen' },
  { label: 'Titre 3', hint: '###', type: 'h3', keys: 'titre h3 petit' },
  { label: 'Liste à puces', hint: '-', type: 'bullet', keys: 'liste puces bullet ul' },
  { label: 'Liste numérotée', hint: '1.', type: 'number', keys: 'liste numerotee ol numero' },
  { label: 'Tâche', hint: '[]', type: 'todo', keys: 'tache todo case cocher checkbox' },
  { label: 'Citation', hint: '>', type: 'quote', keys: 'citation quote' },
  { label: 'Encadré', hint: '', type: 'callout', keys: 'encadre callout note info' },
  { label: 'Bloc repliable', hint: '', type: 'toggle', keys: 'repliable toggle deplier' },
  { label: 'Bloc de code', hint: '```', type: 'code', keys: 'code bloc programme' },
  { label: 'Séparateur', hint: '---', type: 'divider', keys: 'separateur ligne divider hr' },
];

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
  let slash: { id: string; start: number; items: typeof SLASH; i: number } | null = null;

  // ---------- Modèle ----------
  const refs = (): Ref[] => {
    const out: Ref[] = [];
    const walk = (list: Block[], parent: Block | null, hid: boolean): void => {
      for (const b of list) { out.push({ b, list, parent, hid }); if (b.children?.length) walk(b.children, b, hid || (b.type === 'toggle' && collapsed.has(b.id))); }
    };
    walk(doc.blocks, null, false);
    return out;
  };
  const refOf = (id: string): Ref | undefined => refs().find(r => r.b.id === id);
  const byId = (id: string): Block | undefined => refOf(id)?.b;
  const ensureOne = (): void => { if (!doc.blocks.length) doc.blocks.push(mk('p')); };
  const removeBlock = (b: Block): void => {
    const r = refOf(b.id); if (!r) return;
    const i = r.list.indexOf(b);
    r.list.splice(i, 1, ...(b.children ?? []));
    delete b.children;
  };
  /** Place des blocs après `b`, au même niveau (ou après son parent si le parent ne peut pas les contenir). */
  const insertAfterBlock = (b: Block, nb: Block[]): void => {
    let r = refOf(b.id); if (!r) return;
    while (r.parent && !nb.every(x => canNest(r?.parent ?? null, x))) { const p = refOf(r.parent.id); if (!p) break; r = p; }
    r.list.splice(r.list.indexOf(r.b) + 1, 0, ...nb);
  };
  const startOf = (): Map<string, number> => { const m = new Map<string, number>(); let p = 0; for (const r of refs()) { m.set(r.b.id, p); p += r.b.text.length + 1; } return m; };
  const flat = (): string => refs().map(r => r.b.text).join('\n');
  const locate = (rs: Ref[], pos: number): { r: Ref; off: number } => {
    let p = 0;
    for (const r of rs) { const n = r.b.text.length; if (pos <= p + n) return { r, off: Math.max(0, pos - p) }; p += n + 1; }
    const r = rs[rs.length - 1]; return { r, off: r.b.text.length };
  };

  // ---------- Historique (annuler / rétablir) ----------
  type Snap = { j: string; f: Focus | null };
  const json = (): string => JSON.stringify(doc.blocks);
  let hist: Snap[] = [{ j: json(), f: null }], hp = 0, idle = 0;
  const commit = (): void => {
    clearTimeout(idle); idle = 0;
    const j = json(); if (j === hist[hp].j) return;
    hist.length = hp + 1; hist.push({ j, f: state() }); if (hist.length > 150) hist.shift(); hp = hist.length - 1;
  };
  const jump = (to: number): void => {
    commit(); if (to < 0 || to >= hist.length) return;
    hp = to; doc = { v: 1, blocks: JSON.parse(hist[hp].j) as Block[] }; ensureOne();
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
    const handle = ro ? '' : '<span class="bh" contenteditable="false" title="" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>';
    let body: string, w = '';
    if (b.type === 'divider') body = '<hr class="bhr">';
    else if (b.type === 'image') body = `<div class="bimg bw">${renderInline(`![${b.text}](${b.src ?? ''})`, st)}</div>`;
    else if (b.type === 'code') {
      const html = renderBlocks('```' + (b.lang ?? '') + '\n' + b.text + '\n```', st);
      if (!html.startsWith('<pre><code>') && !html.startsWith('<p>')) w = html;
      body = `<div class="bcode"><input class="blang" value="${esc(b.lang ?? '')}" placeholder="${esc(i18n.t('langage'))}" aria-label="${esc(i18n.t('Langage du code'))}" spellcheck="false" autocomplete="off"${ro ? ' disabled' : ''}><textarea class="bt bt-code raw" rows="1" spellcheck="false" ${ro ? 'readonly' : ''} aria-label="Code">${esc(b.text)}</textarea></div>`
        + (w ? `<div class="bw bwid">${w}${ro ? '' : `<button type="button" class="bedit" data-edit title="${esc(i18n.t('Modifier le code'))}" aria-label="${esc(i18n.t('Modifier le code'))}">&#9998;</button>`}</div>` : '');
    } else {
      const raw = b.id === activeId && !ro;
      body = `<div class="bt${raw ? ' raw' : ''}" contenteditable="${raw ? 'plaintext-only' : 'false'}" data-ph="${esc(i18n.t(PH[b.type] ?? ''))}" spellcheck="true">${raw ? esc(b.text) : inner(b, st)}</div>`;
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
    if (!(bt instanceof HTMLTextAreaElement) && !bt.classList.contains('raw')) { bt.classList.add('raw'); bt.textContent = b.text; bt.contentEditable = 'plaintext-only'; if (bt.contentEditable !== 'plaintext-only') bt.contentEditable = 'true'; }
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
    commit(); const f = fn(); paint(f); commit(); o.onChange(doc); o.onCaret();
  };
  function convert(b: Block, t: BlockType, x: Partial<Block> = {}): void {
    b.type = t; delete b.checked; delete b.doing; delete b.lang; delete b.src;
    Object.assign(b, x);
    if (t === 'divider') b.text = '';
    if (b.children?.length) {
      const stay = b.children.filter(c => canNest(b, c)), out = b.children.filter(c => !canNest(b, c));
      b.children = stay.length ? stay : undefined; if (!stay.length) delete b.children;
      if (out.length) insertAfterBlock(b, out);
    }
  }
  const visible = (): Ref[] => refs().filter(r => !r.hid);
  const neighbour = (b: Block, dir: -1 | 1): Block | null => { const v = visible(), i = v.findIndex(r => r.b === b); return v[i + dir]?.b ?? null; };
  function indent(b: Block): boolean {
    const r = refOf(b.id); if (!r) return false;
    const prev = r.list[r.list.indexOf(b) - 1]; if (!prev || !canNest(prev, b) || (prev.type !== 'toggle' && !LISTY.has(prev.type))) return false;
    r.list.splice(r.list.indexOf(b), 1); (prev.children ??= []).push(b); collapsed.delete(prev.id); return true;
  }
  function outdent(b: Block): boolean {
    const r = refOf(b.id); if (!r?.parent) return false;
    const p = refOf(r.parent.id); if (!p) return false;
    r.list.splice(r.list.indexOf(b), 1); if (!r.parent.children?.length) delete r.parent.children;
    p.list.splice(p.list.indexOf(p.b) + 1, 0, b); return true;
  }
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
    const before = rs.slice(0, first).reverse().find(r => !ids.has(r.b.id) && !r.hid);
    edit(() => {
      for (const r of rs) if (ids.has(r.b.id)) removeBlock(r.b);
      selIds = new Set(); pinned = false; ensureOne();
      return before && TEXTY(before.b.type) ? { id: before.b.id, s: before.b.text.length, e: before.b.text.length } : doc.blocks[0] && TEXTY(doc.blocks[0].type) ? { id: doc.blocks[0].id, s: 0, e: 0 } : null;
    });
  }
  /** Fusionne le bloc `b` dans le précédent (Retour arrière en début de bloc). */
  function mergeUp(b: Block): void {
    const p = neighbour(b, -1); if (!p) return;
    edit(() => {
      if (!TEXTY(p.type)) { removeBlock(p); return { id: b.id, s: 0, e: 0 }; }
      if (p.type === 'code') { if (b.text === '') { removeBlock(b); return { id: p.id, s: p.text.length, e: p.text.length }; } return { id: p.id, s: p.text.length, e: p.text.length }; }
      const at = p.text.length; p.text += b.text; removeBlock(b); return { id: p.id, s: at, e: at };
    });
  }
  function mergeDown(b: Block): void {
    const n = neighbour(b, 1); if (!n) return;
    edit(() => {
      const at = b.text.length;
      if (!TEXTY(n.type)) { removeBlock(n); return { id: b.id, s: at, e: at }; }
      if (n.type === 'code') return { id: b.id, s: at, e: at };
      b.text += n.text; removeBlock(n); return { id: b.id, s: at, e: at };
    });
  }
  function split(b: Block, off: number): void {
    const r = refOf(b.id); if (!r) return;
    const before = b.text.slice(0, off), after = b.text.slice(off);
    if ((LISTY.has(b.type) || b.type === 'quote' || b.type === 'callout') && b.text === '') {
      if (LISTY.has(b.type) && r.parent) { edit(() => { outdent(b); return { id: b.id, s: 0, e: 0 }; }); return; }
      edit(() => { convert(b, 'p'); return { id: b.id, s: 0, e: 0 }; }); return;
    }
    if (b.type === 'toggle' && off === b.text.length) {
      edit(() => { const c = mk('p'); (b.children ??= []).unshift(c); collapsed.delete(b.id); return { id: c.id, s: 0, e: 0 }; }); return;
    }
    edit(() => {
      const nb = mk(LISTY.has(b.type) ? b.type : 'p', after);
      b.text = before;
      if (b.children?.length && b.type !== 'toggle') { nb.children = b.children; delete b.children; }
      r.list.splice(r.list.indexOf(b) + 1, 0, nb);
      return { id: nb.id, s: 0, e: 0 };
    });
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
    menu.innerHTML = slash.items.map((it, k) => `<button type="button" role="option" class="slash-it${k === slash?.i ? ' on' : ''}" data-i="${k}" aria-selected="${k === slash?.i}"><span>${esc(i18n.t(it.label))}</span><kbd>${esc(it.hint)}</kbd></button>`).join('');
    menu.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  function slashCheck(b: Block, bt: HTMLElement): void {
    if (b.type === 'code') { closeSlash(); return; }
    const [off] = caretOf(bt), m = b.text.slice(0, off).match(/(?:^|\s)\/([^\s/]*)$/);
    if (!m) { closeSlash(); return; }
    const q = fold(m[1]);
    const items = SLASH.filter(it => !q || fold(i18n.t(it.label)).includes(q) || fold(it.label).includes(q) || it.keys.includes(q));
    if (!items.length) { closeSlash(); return; }
    slash = { id: b.id, start: off - m[1].length - 1, items, i: slash && slash.id === b.id ? Math.min(slash.i, items.length - 1) : 0 };
    const s = getSelection(); let x = 0, y = 0;
    if (s?.rangeCount) { const r = s.getRangeAt(0).cloneRange(); r.collapse(true); const rc = r.getClientRects()[0] ?? bt.getBoundingClientRect(); x = rc.left; y = rc.bottom; }
    menu.hidden = false; paintSlash();
    const h = menu.offsetHeight, w = menu.offsetWidth;
    menu.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
    menu.style.top = (y + 6 + h > innerHeight - 8 ? Math.max(8, y - h - 28) : y + 6) + 'px';
  }
  function pickSlash(k: number): void {
    const S = slash; if (!S) return;
    const it = S.items[k], b = byId(S.id), bt = btOf(S.id); closeSlash();
    if (!it || !b || !bt) return;
    const [off] = caretOf(bt);
    const rest = (b.text.slice(0, S.start) + b.text.slice(off)).replace(/\s+$/, '');
    edit(() => {
      let t = b;
      if (rest.trim() === '' || it.type === 'p') { b.text = rest; }
      else { b.text = rest; t = mk('p'); insertAfterBlock(b, [t]); }
      convert(t, it.type, it.type === 'todo' ? { checked: false } : {});
      if (it.type === 'divider') { const nb = mk('p'); insertAfterBlock(t, [nb]); return { id: nb.id, s: 0, e: 0 }; }
      return { id: t.id, s: t.text.length, e: t.text.length };
    });
  }

  // ---------- Sélection de blocs ----------
  function paintSel(): void {
    root.classList.toggle('multi', selIds.size > 0);
    for (const el of root.querySelectorAll<HTMLElement>('.blk')) el.classList.toggle('sel', selIds.has(el.dataset.id ?? ''));
  }
  const rangeIds = (a: string, z: string): Set<string> => {
    const v = visible(), i = v.findIndex(r => r.b.id === a), j = v.findIndex(r => r.b.id === z);
    if (i < 0 || j < 0) return new Set();
    return new Set(v.slice(Math.min(i, j), Math.max(i, j) + 1).map(r => r.b.id));
  };
  function onSelChange(): void {
    if (!root.isConnected) { document.removeEventListener('selectionchange', onSelChange); menu.remove(); return; }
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
    const bs = refs().filter(r => selIds.has(r.b.id)).map(r => ({ ...r.b, children: undefined }));
    return toMarkdown({ v: 1, blocks: bs });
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
    const rs = refs(); if (!rs.length) return;
    const a = locate(rs, Math.min(s, e)), z = locate(rs, Math.max(s, e));
    const ba = a.r.b, bz = z.r.b, pre = ba.text.slice(0, a.off), post = bz.text.slice(z.off);
    const drop = rs.slice(rs.indexOf(a.r) + 1, rs.indexOf(z.r) + 1).map(r => r.b);
    edit(() => {
      if (!text.includes('\n') || ba.type === 'code') {
        ba.text = pre + text + post; drop.forEach(removeBlock);
        return TEXTY(ba.type) ? { id: ba.id, s: pre.length + text.length, e: pre.length + text.length } : null;
      }
      const nb = fromMarkdown(text).blocks; ba.text = pre; drop.forEach(removeBlock);
      const lastB = nb[nb.length - 1];
      if (post) { if (TEXTY(lastB.type) && lastB.type !== 'code') lastB.text += post; else nb.push(mk('p', post)); }
      insertAfterBlock(ba, nb);
      if (pre === '' && ba.type === 'p') removeBlock(ba);
      const f = nb[nb.length - 1]; return TEXTY(f.type) ? { id: f.id, s: Math.max(0, f.text.length - post.length), e: Math.max(0, f.text.length - post.length) } : null;
    });
  }
  const api: NoteEditor = {
    el: root,
    doc: () => doc,
    markdown: () => toMarkdown(doc),
    setDoc(d) { commit(); const f = state(); doc = d; ensureOne(); selIds = new Set(); paint(f); commit(); },
    setReadOnly(v) { ro = v; paint(null); },
    readOnly: () => ro,
    focus() { const f = last && byId(last.id) ? last : null; if (f) { place(btOf(f.id) ?? root, f.s, f.e); return; } const b = doc.blocks.find(x => TEXTY(x.type)); if (b) focusAt(b.id, 'end'); },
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
    replaceAll(md) { edit(() => { doc = fromMarkdown(md); return null; }); },
    textBefore() { const f = state(), b = f && byId(f.id); return f && b && TEXTY(b.type) && b.type !== 'code' && f.s === f.e ? b.text.slice(0, f.s) : null; },
    textAfter() { const f = state(), b = f && byId(f.id); return f && b ? b.text.slice(f.e) : ''; },
    replaceNear(back, fwd, text) {
      const f = state(), b = f && byId(f.id), bt = f && btOf(f.id); if (ro || !f || !b || !bt) return;
      commit(); const at = f.s - back; b.text = b.text.slice(0, at) + text + b.text.slice(f.s + fwd);
      if (bt instanceof HTMLTextAreaElement) bt.value = b.text; else bt.textContent = b.text;
      setCaret(bt, at + text.length); changed();
    },
    caretPoint() {
      const s = getSelection(); if (!s?.rangeCount || !root.contains(s.anchorNode)) return null;
      const r = s.getRangeAt(0).cloneRange(); r.collapse(true);
      const rc = r.getClientRects()[0] ?? (s.anchorNode as Node).parentElement?.getBoundingClientRect(); return rc ? { x: rc.left, y: rc.bottom } : null;
    },
    wrap, link,
    repaint, scrollRoot: () => root,
    destroy() { document.removeEventListener('selectionchange', onSelChange); menu.remove(); clearTimeout(idle); root.remove(); },
  };
  /** Entoure la sélection du bloc de marques (gras, italique…), ou les retire si elles y sont déjà. */
  function wrap(open: string, close: string): void {
    const f = state(), b = f && byId(f.id), bt = f && btOf(f.id); if (!f || !b || !bt || ro) return;
    commit(); const t = b.text, a = f.s, z = f.e;
    if (t.slice(a - open.length, a) === open && t.slice(z, z + close.length) === close) { b.text = t.slice(0, a - open.length) + t.slice(a, z) + t.slice(z + close.length); setBt(bt, b.text); setCaret(bt, a - open.length, z - open.length); }
    else { b.text = t.slice(0, a) + open + t.slice(a, z) + close + t.slice(z); setBt(bt, b.text); setCaret(bt, a + open.length, z + open.length); }
    changed();
  }
  function link(): void {
    const f = state(), b = f && byId(f.id), bt = f && btOf(f.id); if (!f || !b || !bt || ro) return;
    commit(); const label = b.text.slice(f.s, f.e) || 'texte';
    b.text = b.text.slice(0, f.s) + `[${label}](https://)` + b.text.slice(f.e); setBt(bt, b.text);
    const u = f.s + label.length + 3; setCaret(bt, u, u + 8); changed();
  }
  function setBt(bt: Ed, text: string): void { if (bt instanceof HTMLTextAreaElement) { bt.value = text; fit(bt); } else bt.textContent = text; }

  // ---------- Événements ----------
  const toRaw = (bt: Ed): void => { if (!(bt instanceof HTMLTextAreaElement) && !bt.classList.contains('raw') && !ro) activate(bt); };
  root.addEventListener('focusin', e => {
    const bt = (e.target as HTMLElement).closest<Ed>('.bt'); if (!bt || painting) return;
    toRaw(bt); activeId = idOf(bt); blkOf(activeId)?.classList.add('editing'); anchorId = activeId; last = state() ?? last;
  });
  root.addEventListener('focusout', e => {
    const bt = (e.target as HTMLElement).closest<Ed>('.bt'); if (!bt || painting || !bt.isConnected) return;
    if (!document.hasFocus()) return;
    setTimeout(() => { if (bt.isConnected && document.activeElement !== bt && !(slash && menu.contains(document.activeElement))) { leave(bt); closeSlash(); } }, 0);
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
    slashCheck(b, bt); changed();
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
      if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSlash(); return; }
    }
    if ((e.target as HTMLElement).classList.contains('blang')) return; // champ de langue : ⌘Z et Entrée natifs
    if (mod && !e.altKey && (k === 'z' || k === 'Z')) { e.preventDefault(); if (ro) return; jump(e.shiftKey ? hp + 1 : hp - 1); return; }
    if (mod && !e.altKey && (k === 'y' || k === 'Y')) { e.preventDefault(); if (!ro) jump(hp + 1); return; }
    if (ro) return;
    if (selIds.size) {
      if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); deleteBlocks(selIds); return; }
      if (k === 'Escape') { selIds = new Set(); pinned = false; paintSel(); return; }
      if (mod && (k === 'c' || k === 'x' || k === 'a')) { if (k === 'a') { e.preventDefault(); selIds = new Set(visible().map(r => r.b.id)); pinned = true; paintSel(); } return; }
      if (k.length === 1 || k === 'Enter') { e.preventDefault(); selIds = new Set(); pinned = false; paintSel(); return; }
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
    if (mod && !e.altKey && !e.shiftKey && !code) {
      const kk = k.toLowerCase();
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
      e.preventDefault(); closeSlash(); if (!collapsedSel) { replace(flatPos(b, s), flatPos(b, z), ''); return; }
      split(b, s); return;
    }
    if (k === 'Enter' && mod && code) { e.preventDefault(); const nb = mk('p'); edit(() => { insertAfterBlock(b, [nb]); return { id: nb.id, s: 0, e: 0 }; }); return; }
    if (k === 'Backspace' && collapsedSel && s === 0) {
      e.preventDefault();
      if (b.type !== 'p') { edit(() => { convert(b, 'p'); return { id: b.id, s: 0, e: 0 }; }); return; }
      mergeUp(b); return;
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
    if (k === 'Escape' && !slash) { (bt as HTMLElement).blur(); }
  });
  const flatPos = (b: Block, off: number): number => (startOf().get(b.id) ?? 0) + off;

  root.addEventListener('mousedown', e => {
    const t = e.target as HTMLElement;
    if (t.closest('.bh') && !ro) { const blk = t.closest<HTMLElement>('.blk'); if (blk) blk.draggable = true; return; }
    if (e.shiftKey && !ro) {
      const blk = t.closest<HTMLElement>('.blk'), a = anchorId ?? last?.id;
      if (blk && a) { e.preventDefault(); selIds = rangeIds(a, blk.dataset.id ?? ''); pinned = true; paintSel(); root.focus({ preventScroll: true }); getSelection()?.removeAllRanges(); }
      return;
    }
    if (selIds.size && !t.closest('.bh')) { selIds = new Set(); pinned = false; paintSel(); }
    if (slash && !menu.contains(t)) closeSlash();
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
    if (t.closest('.bh')) { const blk = t.closest<HTMLElement>('.blk'); if (blk && !ro) { selIds = new Set([blk.dataset.id ?? '']); pinned = true; paintSel(); root.focus({ preventScroll: true }); } return; }
    if (ro) return;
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

  root.addEventListener('paste', e => {
    const bt = (e.target as HTMLElement).closest<Ed>('.bt'); if (!bt || ro) return;
    let text = e.clipboardData?.getData('text/plain') ?? ''; if (!text) return;
    e.preventDefault();
    const b = byId(idOf(bt)); text = text.replace(/\r\n?/g, '\n');
    if (!text.includes('\n') || !b || b.type === 'code') { document.execCommand('insertText', false, text); return; }
    if (!/^\s*(```|~~~|\|)/m.test(text)) text = text.replace(/\n(?!\n)/g, '\n\n');
    const [s, z] = caretOf(bt), base = flatPos(b, 0);
    replace(base + s, base + z, text.replace(/\n+$/, ''));
  });
  root.addEventListener('copy', e => { const md = selectedMd(); if (md == null) return; e.preventDefault(); e.clipboardData?.setData('text/plain', md); });
  root.addEventListener('cut', e => { const md = selectedMd(); if (md == null || ro) return; e.preventDefault(); e.clipboardData?.setData('text/plain', md); deleteBlocks(selIds); });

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
  root.addEventListener('dragover', e => {
    if (!dragId) return; e.preventDefault();
    const d = dropAt(e), rr = root.getBoundingClientRect(); if (!d) { dropLine.hidden = true; return; }
    dropLine.hidden = false; dropLine.style.top = (d.after ? d.rect.bottom : d.rect.top) - rr.top + root.scrollTop + 'px';
  });
  root.addEventListener('drop', e => { if (!dragId) return; e.preventDefault(); const d = dropAt(e), src = byId(dragId); dragId = null; dropLine.hidden = true; if (d && src) moveTo(src, d.b, d.after); });
  root.addEventListener('dragend', () => { dragId = null; dropLine.hidden = true; for (const el of root.querySelectorAll<HTMLElement>('.blk')) { el.draggable = false; el.classList.remove('dragging'); } });

  paint(null);
  return api;
}
