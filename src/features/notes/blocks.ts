// Conversion pure entre le Markdown d'une note et ses blocs. Aucun accès au DOM.
import type { Block, BlockType, Note, NoteDoc } from '../../types.ts';

let seq = 0;
/** Identifiant court et unique pour un bloc. */
export const newId = (): string => `b${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const mk = (type: BlockType, text = '', extra: Partial<Block> = {}): Block => ({ id: newId(), type, text, ...extra });

const LISTY = new Set<BlockType>(['todo', 'bullet', 'number']);
const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const FENCE_RE = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/;
/** Clôture d'un bloc de code : plus longue que toute suite de ` du contenu, pour qu'une ligne ``` à l'intérieur ne le coupe pas. */
const fenceFor = (text: string): string => '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map(r => r.length + 1)));
const HEAD_RE = /^(#{1,3})\s+(.*)$/;
const TASK_RE = /^(\s*)(?:[-*+]|\d{1,9}[.)])\s+\[([ xX/])\]\s?(.*)$/;
const LI_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const IMG_RE = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/;
const DET_OPEN = /^<details><summary>(.*)<\/summary>\s*$/;
const DET_CLOSE = /^<\/details>\s*$/;

/** Sérialise des blocs en Markdown. */
function ser(blocks: Block[], depth: number): string {
  const out: string[] = [];
  let prev: Block | null = null, num = 0;
  const pad = '  '.repeat(depth);
  for (const b of blocks.filter(x => x.type !== 'p' || x.text !== '')) {
    const sameRun = prev && LISTY.has(b.type) && LISTY.has(prev.type);
    if (b.type === 'number') num = prev?.type === 'number' ? num + 1 : 1;
    let s: string;
    switch (b.type) {
      case 'h1': s = `# ${b.text}`; break;
      case 'h2': s = `## ${b.text}`; break;
      case 'h3': s = `### ${b.text}`; break;
      case 'todo': s = `${pad}- [${b.doing ? '/' : b.checked ? 'x' : ' '}] ${b.text}`; break;
      case 'bullet': s = `${pad}- ${b.text}`; break;
      case 'number': s = `${pad}${num}. ${b.text}`; break;
      case 'quote': s = b.text.split('\n').map(l => `> ${l}`.trimEnd()).join('\n'); break;
      case 'callout': s = b.text.split('\n').map((l, i) => `> ${i ? '' : '[!note] '}${l}`.trimEnd()).join('\n'); break;
      case 'toggle': {
        const inner = ser(b.children ?? [], 0);
        s = `<details><summary>${b.text}</summary>\n${inner ? inner + '\n' : ''}</details>`; break;
      }
      case 'code': { const f = fenceFor(b.text); s = `${f}${b.lang ?? ''}\n${b.text}\n${f}`; break; }
      case 'divider': s = '---'; break;
      // Texte et chemin réduits à ce que la relecture comprend : un « ] » ou un espace les couperait.
      case 'image': s = `![${b.text.replace(/[\]\n]/g, ' ')}](${(b.src ?? '').replace(/\s/g, '%20').replace(/\)/g, '%29')})`; break;
      default: s = b.text;
    }
    if (LISTY.has(b.type) && b.children?.length) s += '\n' + ser(b.children, depth + 1);
    if (out.length) out.push(sameRun ? '\n' : '\n\n');
    out.push(s);
    prev = b;
  }
  return out.join('');
}

/** Blocs → Markdown. Un bloc vide sans contenu est omis (rien à écrire). */
export function toMarkdown(doc: NoteDoc): string {
  return ser(doc.blocks.filter(b => b.type !== 'p' || b.text !== ''), 0);
}

/** Markdown → blocs. Ce qui n'est pas reconnu devient un paragraphe (ou un bloc de code). */
export function fromMarkdown(md: string): NoteDoc {
  const blocks = parse(md.replace(/\r\n?/g, '\n').split('\n'));
  return { v: 1, blocks: blocks.length ? blocks : [mk('p')] };
}

function parse(lines: string[]): Block[] {
  const out: Block[] = [];
  const isStart = (l: string) => HEAD_RE.test(l) || FENCE_RE.test(l) || /^\s*>/.test(l) || LI_RE.test(l) || HR_RE.test(l) || IMG_RE.test(l.trim()) || DET_OPEN.test(l);
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m: RegExpMatchArray | null;
    if ((m = l.match(FENCE_RE))) {
      const buf: string[] = []; i++;
      const open = m[1], closes = (x: string) => { const t = x.trim(); return t.length >= open.length && t === t[0].repeat(t.length) && t[0] === open[0]; };
      while (i < lines.length && !closes(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(mk('code', buf.join('\n'), m[2] ? { lang: m[2] } : {}));
      continue;
    }
    if (HR_RE.test(l) && !LI_RE.test(l)) { out.push(mk('divider')); i++; continue; }
    if ((m = l.match(HEAD_RE))) { out.push(mk(`h${m[1].length}` as BlockType, m[2])); i++; continue; }
    if ((m = l.trim().match(IMG_RE))) { out.push(mk('image', m[1], { src: m[2] })); i++; continue; }
    if ((m = l.match(DET_OPEN))) {
      const buf: string[] = []; let depth = 1; i++;
      while (i < lines.length) {
        if (DET_OPEN.test(lines[i])) depth++;
        else if (DET_CLOSE.test(lines[i]) && --depth === 0) break;
        buf.push(lines[i++]);
      }
      i++;
      out.push(mk('toggle', m[1], { children: parse(buf) }));
      continue;
    }
    if (/^\s*>/.test(l)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*> ?/, ''));
      const call = buf[0]?.match(/^\[!note\] ?(.*)$/);
      if (call) { buf[0] = call[1]; out.push(mk('callout', buf.join('\n'))); } else out.push(mk('quote', buf.join('\n')));
      continue;
    }
    if (LI_RE.test(l)) {
      // Liste imbriquée par l'indentation (2 espaces = 1 niveau).
      const stack: { level: number; list: Block[] }[] = [{ level: 0, list: out }];
      let base = -1;
      while (i < lines.length && LI_RE.test(lines[i])) {
        const t = lines[i].match(TASK_RE), li = lines[i].match(LI_RE)!;
        const width = li[1].replace(/\t/g, '  ').length;
        if (base < 0) base = width;
        const level = Math.max(0, Math.round((width - base) / 2));
        let b: Block;
        if (t) b = mk('todo', t[3], { ...(t[2] === '/' ? { doing: true } : /x/i.test(t[2]) ? { checked: true } : {}) });
        else b = mk(/^\d/.test(li[2]) ? 'number' : 'bullet', li[3]);
        while (stack.length > 1 && stack[stack.length - 1].level >= level + 1) stack.pop();
        let top = stack[stack.length - 1];
        // Un niveau trop profond (saut d'indentation) : rattaché au dernier élément disponible.
        if (level > top.level && top.list.length) {
          const parent = top.list[top.list.length - 1];
          parent.children ??= [];
          // Le vrai niveau : avec une indentation de 4 espaces, les frères suivants restent frères (et non enfants du précédent).
          stack.push({ level, list: parent.children });
          top = stack[stack.length - 1];
        }
        top.list.push(b);
        i++;
      }
      continue;
    }
    // Paragraphe : tout jusqu'à la ligne vide ou au prochain bloc reconnu (tableaux compris).
    const buf = [l]; i++;
    const table = l.trim().startsWith('|');
    while (i < lines.length && lines[i].trim() && (table ? lines[i].trim().startsWith('|') : !isStart(lines[i]))) buf.push(lines[i++]);
    out.push(mk('p', buf.join('\n')));
  }
  return out;
}

/** Le doc de la note s'il correspond encore au body ; sinon un doc recalculé depuis le body (le body gagne). */
const TYPES = new Set<string>(['p', 'h1', 'h2', 'h3', 'todo', 'bullet', 'number', 'quote', 'callout', 'toggle', 'code', 'divider', 'image']);
/** Un bloc venu d'ailleurs (synchro, import) a-t-il une forme sûre ? Type connu, id simple (il finit dans un attribut HTML). */
const sane = (b: unknown): boolean => {
  if (!b || typeof b !== 'object') return false;
  const x = b as Partial<Block>;
  return TYPES.has(String(x.type)) && typeof x.id === 'string' && /^[\w-]{1,64}$/.test(x.id) && typeof x.text === 'string'
    && (x.lang == null || (typeof x.lang === 'string' && /^[\w+#.-]*$/.test(x.lang))) && (x.src == null || typeof x.src === 'string')
    && (x.children == null || (Array.isArray(x.children) && x.children.every(sane)));
};
export const validDoc = (d: unknown): d is NoteDoc => !!d && typeof d === 'object' && (d as NoteDoc).v === 1 && Array.isArray((d as NoteDoc).blocks) && (d as NoteDoc).blocks.every(sane);

export function docOf(n: Pick<Note, 'body' | 'doc'>, body = n.body): NoteDoc {
  if (validDoc(n.doc) && toMarkdown(n.doc) === body) return n.doc;
  return fromMarkdown(body);
}

/** Copie profonde d'une liste de blocs avec de nouveaux identifiants. */
export const cloneBlocks = (bs: Block[]): Block[] => bs.map(b => ({ ...b, id: newId(), children: b.children?.map(c => cloneBlocks([c])[0]) }));
