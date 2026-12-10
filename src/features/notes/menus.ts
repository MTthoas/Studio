// Catalogue des blocs (menu « / », « Transformer en »), icônes, coloration du Markdown pendant la frappe et placement
// des menus flottants de l'éditeur en blocs (editor.ts). Aucun état ici.
import type { BlockType } from '../../types.ts';
import { esc } from '../../lib/markdown.ts';

const svg = (d: string): string => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const txt = (s: string, cls = ''): string => `<span class="ic-t${cls}">${s}</span>`;
export const IC = {
  p: txt('Aa'), h1: txt('H1'), h2: txt('H2'), h3: txt('H3', ' sm'),
  bullet: svg('<circle cx="3.5" cy="4.5" r=".8" fill="currentColor"/><circle cx="3.5" cy="11.5" r=".8" fill="currentColor"/><path d="M7 4.5h6M7 11.5h6"/>'),
  number: svg('<path d="M2.5 3.2 3.6 2.7v3.6M2.4 9.4c.3-.6 1.9-.8 1.9.3 0 .8-1.9 1.6-1.9 2.6h2M7 4.5h6M7 11.5h6"/>'),
  todo: svg('<rect x="2.5" y="2.5" width="11" height="11" rx="2.5"/><path d="m5.3 8.2 1.9 1.8 3.6-4"/>'),
  toggle: svg('<path d="m4 5 4 4 4-4" transform="rotate(-90 8 8)"/>'),
  quote: svg('<path d="M3 3.5v9M6.5 5h6.5M6.5 8h6.5M6.5 11h4"/>'),
  callout: svg('<rect x="2" y="3" width="12" height="10" rx="2.5"/><path d="M5 6.5h6M5 9.5h3.5"/>'),
  code: svg('<path d="m5.5 4.5-3 3.5 3 3.5M10.5 4.5l3 3.5-3 3.5"/>'),
  divider: svg('<path d="M2 8h12"/>'),
  image: svg('<rect x="2" y="3" width="12" height="10" rx="2"/><circle cx="5.8" cy="6.6" r="1"/><path d="m2.5 11.5 3.5-3 2.5 2 2-1.5 3 2.5"/>'),
  table: svg('<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6.5h12M6.5 6.5V13"/>'),
  link: svg('<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/>'),
  note: svg('<path d="M4 2.5h5l3 3V13a.5.5 0 0 1-.5.5h-7.5A.5.5 0 0 1 3.5 13V3a.5.5 0 0 1 .5-.5zM9 2.5v3h3M5.8 8.5h4.4M5.8 11h3"/>'),
  date: svg('<rect x="2.5" y="3.5" width="11" height="10" rx="2"/><path d="M2.5 6.5h11M5.5 2v2.5M10.5 2v2.5"/>'),
  timer: svg('<circle cx="8" cy="9" r="5"/><path d="M8 6.5V9l1.6 1.2M6.5 2h3"/>'),
  plus: svg('<path d="M8 3v10M3 8h10"/>'),
  dup: svg('<rect x="5" y="5" width="8.5" height="8.5" rx="2"/><path d="M3 10.5V4a1.5 1.5 0 0 1 1.5-1.5H11"/>'),
  up: svg('<path d="M8 13V3M4 7l4-4 4 4"/>'),
  down: svg('<path d="M8 3v10M4 9l4 4 4-4"/>'),
  copy: svg('<rect x="4.5" y="2.5" width="8" height="11" rx="2"/><path d="M6.8 6h3.4M6.8 8.5h3.4M6.8 11h2"/>'),
  trash: svg('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.4a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.4"/>'),
  clear: svg('<path d="M4 3h8M8 3l-2.5 10M3 13h5M10.5 9.5l3 3M13.5 9.5l-3 3"/>'),
  spark: svg('<path d="M7 2l1.2 3.3 3.3 1.2-3.3 1.2L7 11 5.8 7.7 2.5 6.5l3.3-1.2zM12.5 10l.5 1.5 1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5z"/>'),
  caret: '<svg viewBox="0 0 10 10" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2.5 4 2.5 2.5L7.5 4"/></svg>',
  enter: svg('<path d="M12.5 3.5v4a2 2 0 0 1-2 2h-7M6 6.5l-3 3 3 3"/>'),
};

/** Types de blocs proposés par « Transformer en » (le séparateur n'y est pas : il effacerait le texte). */
export interface Kind { type: BlockType; label: string; desc: string; hint: string; keys: string }
export const KINDS: Kind[] = [
  { type: 'p', label: 'Texte', desc: 'Paragraphe simple', hint: '⌘⌥0', keys: 'texte paragraphe p text' },
  { type: 'h1', label: 'Titre 1', desc: 'Grand titre de section', hint: '#', keys: 'titre h1 grand heading' },
  { type: 'h2', label: 'Titre 2', desc: 'Titre moyen', hint: '##', keys: 'titre h2 moyen heading' },
  { type: 'h3', label: 'Titre 3', desc: 'Petit titre', hint: '###', keys: 'titre h3 petit heading' },
  { type: 'bullet', label: 'Liste à puces', desc: 'Une liste simple', hint: '-', keys: 'liste puces bullet ul list' },
  { type: 'number', label: 'Liste numérotée', desc: 'Une liste ordonnée', hint: '1.', keys: 'liste numerotee ol numero number list' },
  { type: 'todo', label: 'Tâche', desc: 'Une case à cocher', hint: '[]', keys: 'tache todo case cocher checkbox task' },
  { type: 'toggle', label: 'Bloc repliable', desc: 'Du contenu à déplier', hint: '', keys: 'repliable toggle deplier' },
  { type: 'quote', label: 'Citation', desc: 'Un passage cité', hint: '>', keys: 'citation quote' },
  { type: 'callout', label: 'Encadré', desc: 'Un message mis en avant', hint: '', keys: 'encadre callout note info' },
  { type: 'code', label: 'Bloc de code', desc: 'Code avec coloration', hint: '```', keys: 'code bloc programme snippet' },
];
export const kindOf = (t: BlockType): Kind => KINDS.find(k => k.type === t) ?? KINDS[0];

/** Entrées du menu « / » : un type de bloc, ou un insert (Markdown de bloc, texte en ligne). */
export interface SlashItem { label: string; desc: string; hint: string; keys: string; icon: string; group: string; type?: BlockType; md?: () => string; inline?: () => string }
const today = (): string => new Date().toLocaleDateString(document.documentElement.lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
export const SLASH: SlashItem[] = [
  ...KINDS.map(k => ({ ...k, icon: IC[k.type as keyof typeof IC] ?? IC.p, group: 'Blocs' })),
  { type: 'divider', label: 'Séparateur', desc: 'Une ligne de séparation', hint: '---', keys: 'separateur ligne divider hr', icon: IC.divider, group: 'Blocs' },
  { type: 'image', label: 'Image', desc: 'Choisir une image (ou coller, déposer)', hint: '', keys: 'image photo capture ecran screenshot illustration', icon: IC.image, group: 'Insérer' },
  { label: 'Tableau', desc: 'Lignes et colonnes', hint: '', keys: 'tableau table grille colonnes', icon: IC.table, group: 'Insérer', md: () => '| Colonne 1 | Colonne 2 |\n| --- | --- |\n|  |  |' },
  { label: 'Lien vers une note', desc: 'Relier une autre note', hint: '[[', keys: 'lien note wikilink relier page', icon: IC.note, group: 'Insérer', inline: () => '[[' },
  { label: 'Date du jour', desc: 'Insère la date', hint: '', keys: 'date jour aujourdhui today', icon: IC.date, group: 'Insérer', inline: today },
  { label: 'Minuteur', desc: 'Un minuteur de 25 min', hint: '', keys: 'minuteur timer chrono pomodoro', icon: IC.timer, group: 'Insérer', inline: () => '[timer 25 min] ' },
];

// ---------- Coloration du Markdown dans le bloc en cours d'édition ----------
// Le texte du bloc reste exactement le même (textContent identique) : seules des balises de style s'y ajoutent,
// les marques (`**`, `[[`…) sont estompées. Le curseur est remis par offsets de texte (editor.ts `setCaret`).
const TOKEN = /`[^`\n]+`|\*\*(?!\s)[^\n]+?\*\*|~~[^\n]+?~~|==[^\n]+?==|<u>[^\n]+?<\/u>|\[\[[^[\]\n]+?\]\]|\[[^\][\n]+\]\([^)\s]+\)|https?:\/\/[^\s<]+[^\s<.,;:!?)]|\*(?!\s)[^*\n]+?\*|(?<![\p{L}\p{N}&\\])#[\p{L}\d](?:[\p{L}\d_/-]*[\p{L}\d_])?/gu;
const mark = (s: string): string => `<span class="lm">${esc(s)}</span>`;
function tok(s: string): string {
  if (s[0] === '`') return `<code class="lv-code">${mark('`')}${esc(s.slice(1, -1))}${mark('`')}</code>`;
  if (s.startsWith('**')) return `<strong>${mark('**')}${live(s.slice(2, -2))}${mark('**')}</strong>`;
  if (s.startsWith('~~')) return `<del>${mark('~~')}${live(s.slice(2, -2))}${mark('~~')}</del>`;
  if (s.startsWith('==')) return `<mark>${mark('==')}${live(s.slice(2, -2))}${mark('==')}</mark>`;
  if (s.startsWith('<u>')) return `<u>${mark('<u>')}${live(s.slice(3, -4))}${mark('</u>')}</u>`;
  if (s.startsWith('[[')) return `<span class="lv-wiki">${mark('[[')}${esc(s.slice(2, -2))}${mark(']]')}</span>`;
  if (s[0] === '[') { const i = s.indexOf(']('); return `${mark('[')}<span class="lv-a">${esc(s.slice(1, i))}</span>${mark(s.slice(i))}`; }
  if (s[0] === 'h') return `<span class="lv-a">${esc(s)}</span>`;
  if (s[0] === '*') return `<em>${mark('*')}${live(s.slice(1, -1))}${mark('*')}</em>`;
  return `<span class="lv-tag">${esc(s)}</span>`;
}
/** HTML du texte brut d'un bloc, marques Markdown stylées. */
export function live(t: string): string {
  let out = '', i = 0;
  for (const m of t.matchAll(TOKEN)) { out += esc(t.slice(i, m.index)) + tok(m[0]); i = (m.index ?? 0) + m[0].length; }
  // Un saut de ligne final ne crée pas de ligne en pre-wrap : le <br> (sans texte) y loge le curseur après ⇧Entrée.
  return out + esc(t.slice(i)) + (t.endsWith('\n') ? '<br>' : '');
}
/** Le texte contient-il une marque à styler ? (sinon le bloc reste un simple nœud texte : rien à refaire à la frappe) */
export const hasMarks = (t: string): boolean => { TOKEN.lastIndex = 0; return TOKEN.test(t); };

// ---------- Mise en forme en ligne ----------
export type Fmt = 'b' | 'i' | 'u' | 's' | 'code' | 'mark';
export const WRAP: Record<Fmt, [string, string]> = { b: ['**', '**'], i: ['*', '*'], u: ['<u>', '</u>'], s: ['~~', '~~'], code: ['`', '`'], mark: ['==', '=='] };

/** La plage [a, z] de `t` est-elle entourée (ou commence-t-elle et finit-elle) par ces marques ? */
export function wrapped(t: string, a: number, z: number, [o, c]: [string, string]): 'out' | 'in' | null {
  const single = o === '*';
  const okOut = t.slice(a - o.length, a) === o && t.slice(z, z + c.length) === c && (!single || (t[a - 2] !== '*' || t.slice(a - 3, a) === '***') && (t[z + 1] !== '*' || t.slice(z, z + 3) === '***'));
  if (okOut) return 'out';
  const okIn = z - a >= o.length + c.length && t.slice(a, a + o.length) === o && t.slice(z - c.length, z) === c && (!single || t[a + 1] !== '*' || t.slice(a, a + 3) === '***');
  return okIn ? 'in' : null;
}

/** Retire toute mise en forme en ligne d'une plage (marques autour et dedans, liens réduits à leur texte). */
export function stripRange(t: string, a: number, z: number): { text: string; a: number; z: number } {
  let changed = true;
  while (changed) {
    changed = false;
    for (const w of Object.values(WRAP)) {
      if (wrapped(t, a, z, w) === 'out') { t = t.slice(0, a - w[0].length) + t.slice(a, z) + t.slice(z + w[1].length); a -= w[0].length; z -= w[0].length; changed = true; }
    }
  }
  const mid = t.slice(a, z).replace(/\[([^\][\n]+)\]\([^)\s]+\)/g, '$1').replace(/\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+))?\]\]/g, (_, x, y) => y ?? x)
    .replace(/\*\*|~~|==|<\/?u>|`/g, '').replace(/(^|[^*])\*(?!\*)/g, '$1');
  return { text: t.slice(0, a) + mid + t.slice(z), a, z: a + mid.length };
}

/** Lien saisi dans la barre : une adresse devient un lien Markdown, sinon un lien vers une note. */
export function linkFor(label: string, target: string): string {
  const v = target.trim();
  if (/^(https?:|mailto:)/i.test(v)) return `[${label}](${v.replace(/\s/g, '%20')})`;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(v)) return `[${label}](https://${v})`;
  return v === label ? `[[${v}]]` : `[[${v}|${label}]]`;
}

// ---------- Menus flottants ----------
/** Place un menu `position: fixed` près d'un rectangle : dessous (ou dessus s'il manque de place), aligné à gauche, dans la fenêtre. */
export function placeNear(el: HTMLElement, r: { left: number; top: number; bottom: number; right?: number }, prefer: 'below' | 'above' = 'below', center = false): void {
  const w = el.offsetWidth, h = el.offsetHeight, gap = 8;
  let x = center && r.right != null ? (r.left + r.right) / 2 - w / 2 : r.left;
  x = Math.max(8, Math.min(x, innerWidth - w - 8));
  const below = r.bottom + gap, above = r.top - h - gap;
  let y = prefer === 'above' ? (above >= 8 ? above : below) : (below + h <= innerHeight - 8 ? below : above);
  y = Math.max(8, Math.min(y, innerHeight - h - 8));
  el.style.left = Math.round(x) + 'px'; el.style.top = Math.round(y) + 'px';
  el.dataset.side = y < r.top ? 'above' : 'below';
}
