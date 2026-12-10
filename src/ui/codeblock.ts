// Blocs de code des discussions d'agents : en-tête (langage, bouton Copier), et côté champ de consigne l'insertion
// d'un bloc (bouton, ⌥⌘C) et le gros collage qui devient un bloc. Le langage est posé en attribut (`data-lang`, rendu
// par CSS) et le bouton n'a qu'une icône : `innerText` d'un message ne ramène que le code, pas l'en-tête.
// Tout élément `[data-cb="copy"]` copie le code du `.cb` qui le contient, sinon le `data-copy` de son plus proche parent.
import { esc } from '../lib/markdown.ts';
import { icon, toast } from './kit.ts';

const LANG = /^[\w+#.-]{1,24}$/;
/** Bouton Copier, seul : à poser dans un élément qui porte `data-copy="texte"`. */
export const copyBtn = (label = 'Copier'): string => `<button type="button" class="cb-copy" data-cb="copy" title="${label}" aria-label="${label}">${icon('copy')}</button>`;
/** Bloc de code avec son en-tête. */
export const html = (lang: string, code: string): string =>
  `<div class="cb"><div class="cb-h" data-lang="${LANG.test(lang) ? esc(lang) : ''}">${copyBtn('Copier le code')}</div><pre><code>${esc(code)}</code></pre></div>`;

/** Un texte brut dont les ```blocs``` deviennent des blocs de code ; `null` s'il n'en contient aucun. */
export function split(text: string): { code: boolean; lang: string; text: string }[] | null {
  if (!text.includes('```')) return null;
  const out: { code: boolean; lang: string; text: string }[] = [], re = /(^|\n)```([\w+#.-]*)[^\n]*\n([\s\S]*?)(?:\n```[ \t]*(?=\n|$)|$)/g;
  let last = 0, m: RegExpExecArray | null, any = false;
  while ((m = re.exec(text))) {
    const before = text.slice(last, m.index).trim();
    if (before) out.push({ code: false, lang: '', text: before });
    out.push({ code: true, lang: m[2] ?? '', text: m[3] ?? '' }); any = true;
    last = re.lastIndex;
  }
  const rest = text.slice(last).trim();
  if (rest) out.push({ code: false, lang: '', text: rest });
  return any ? out : null;
}

/** Vrai si le curseur est dans un bloc ouvert (nombre impair de clôtures avant lui). */
const inFence = (ta: HTMLTextAreaElement): boolean => (ta.value.slice(0, ta.selectionStart).match(/^```/gm)?.length ?? 0) % 2 === 1;
/** Remplace la sélection en gardant l'annulation (⌘Z) quand le navigateur le permet. */
function put(ta: HTMLTextAreaElement, text: string, caret: number): void {
  const at = ta.selectionStart;
  ta.focus();
  if (!document.execCommand?.('insertText', false, text)) ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
  ta.setSelectionRange(at + caret, at + caret);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}
/** Entoure la sélection d'un bloc de code, ou en ouvre un vide, curseur dedans. */
export function insert(ta: HTMLTextAreaElement): void {
  const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd), before = ta.value.slice(0, ta.selectionStart);
  const lead = !before || before.endsWith('\n') ? '' : '\n', open = `${lead}\`\`\`\n`;
  put(ta, `${open}${sel}\n\`\`\`\n`, sel ? open.length + sel.length + 5 : open.length);
}
/** Lignes à partir desquelles un texte collé devient un bloc. */
export const PASTE_LINES = 12;
/** Collage d'un long texte dans le champ : il arrive dans un bloc de code. Rend vrai si le collage a été pris en main. */
export function paste(e: ClipboardEvent, ta: HTMLTextAreaElement): boolean {
  if (e.clipboardData?.files.length) return false;
  const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (text.split('\n').length < PASTE_LINES || text.includes('```') || inFence(ta)) return false;
  e.preventDefault();
  const before = ta.value.slice(0, ta.selectionStart), block = `${!before || before.endsWith('\n') ? '' : '\n'}\`\`\`\n${text}\n\`\`\`\n`;
  put(ta, block, block.length);
  return true;
}

/** Une seule écoute pour tous les boutons Copier (fil du Salon, espace agents, étapes). */
export function init(): void {
  document.addEventListener('click', e => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-cb="copy"]') : null; if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const text = b.closest('.cb')?.querySelector('pre')?.innerText ?? b.closest<HTMLElement>('[data-copy]')?.dataset.copy ?? '';
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(() => {
      b.classList.add('ok'); b.innerHTML = icon('check');
      setTimeout(() => { b.classList.remove('ok'); b.innerHTML = icon('copy'); }, 1400);
    }, () => toast('Copie impossible.'));
  });
}
