// Questions à choix posées par un agent dans le Salon. L'agent écrit, en fin de message, un ou plusieurs blocs
//   ```studio-question La question ?
//   - Premier choix — précision facultative
//   - Second choix
//   ```
// (format dicté par `AgentTuning.chat`, côté Mac). Le Salon retire ces blocs du texte et montre chaque question en groupe
// de boutons radio (`role="radio"`, flèches et touches 1…6). Une seule question part au premier clic ; plusieurs se cochent,
// puis « Envoyer mes choix » les envoie ensemble (« Question → choix », une ligne chacune).
// Le Salon redessine un bloc dès que son HTML change (toutes les 1,2 s au plus) : les choix cochés vivent donc ici (`picks`),
// pas dans le DOM, et `restore` les remet après chaque rendu. Un message déjà répondu montre la réponse donnée (✓).
import { esc } from '../../lib/markdown.ts';

export interface Choice { label: string; hint: string }
export interface Question { q: string; options: Choice[] }

const BLOCK = /^[ \t]*```studio-question[ \t]*(.*)\n([\s\S]*?)^[ \t]*```[ \t]*$/gm;
const MAX_Q = 4, MAX_OPT = 6, SENDING_MS = 20e3;

/** Choix cochés par jeu de questions (`sig`), un index par question (-1 : pas encore répondu). */
const picks = new Map<string, number[]>();
/** Jeux de questions déjà envoyés (horodatage) : plus de second envoi le temps que la réponse arrive dans le fil. */
const sent = new Map<string, number>();

/** Le texte sans ses blocs de questions, et les questions qu'ils portaient (au plus 4, de 2 à 6 choix chacune). */
export function parse(t: string): { text: string; questions: Question[] } {
  if (!t.includes('```studio-question')) return { text: t, questions: [] };
  const questions: Question[] = [];
  const text = t.replace(/\r/g, '').replace(BLOCK, (_m, head: string, body: string) => {
    const options = body.split('\n').map(l => l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.+)$/)?.[1]?.trim() ?? '').filter(Boolean).slice(0, MAX_OPT).map(o => {
      const m = o.match(/^(.+?)\s+[—–]\s+(.+)$/) ?? o.match(/^(.+?)\s:\s+(.+)$/);
      return { label: (m?.[1] ?? o).replace(/\*\*/g, '').trim().slice(0, 80), hint: (m?.[2] ?? '').trim().slice(0, 160) };
    });
    const q = head.trim().slice(0, 240);
    if (q && options.length >= 2 && questions.length < MAX_Q) questions.push({ q, options });
    return '';
  });
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), questions };
}

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();
/** Empreinte d'un jeu de questions : la clé de ses choix cochés. */
function sigOf(qs: Question[]): string {
  const s = qs.map(x => `${x.q}\u0001${x.options.map(o => o.label).join('\u0002')}`).join('\u0003');
  let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Ce que l'utilisateur a répondu dans le message suivant (`reply`) : l'index choisi par question, ou null. */
function answered(qs: Question[], reply: string): number[] | null {
  if (!reply.trim()) return null;
  const find = (x: Question, a: string): number => x.options.findIndex(o => norm(o.label) === norm(a));
  if (qs.length === 1) { const i = find(qs[0] as Question, reply); return i >= 0 ? [i] : null; }
  const lines = reply.split('\n');
  const out = qs.map(x => {
    const l = lines.find(y => y.includes('→') && norm(y.slice(0, y.indexOf('→'))) === norm(x.q));
    return l ? find(x, l.slice(l.indexOf('→') + 1)) : -1;
  });
  return out.some(i => i >= 0) ? out : null;
}

/** Les questions en groupes de choix. Actives seulement dans le dernier message de l'agent qui attend une réponse
 *  (`.sl-msg.ask`) ; `reply` : le message de l'utilisateur qui a suivi, pour marquer la réponse donnée. */
export function html(qs: Question[], reply = ''): string {
  if (!qs.length) return '';
  const multi = qs.length > 1, done = answered(qs, reply);
  const opts = (x: Question, i: number): string => x.options.map((o, j) => {
    const on = done?.[i] === j;
    return `<button type="button" class="sl-ch${on ? ' was' : ''}" role="radio" aria-checked="${on}" tabindex="${j ? -1 : 0}" data-sl="choice" data-q="${i}" data-i="${j}" data-text="${esc(o.label)}"><i class="sl-ch-dot" aria-hidden="true"></i><span class="sl-ch-t"><b>${esc(o.label)}</b>${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</span><kbd aria-hidden="true">${j + 1}</kbd></button>`;
  }).join('');
  const qsH = qs.map((x, i) => `<fieldset class="sl-ask-q" data-q="${i}" data-q-text="${esc(x.q)}"><legend data-no-i18n>${multi ? `<span class="sl-ask-n" aria-hidden="true">${i + 1}</span>` : ''}<span>${esc(x.q)}</span></legend><div class="sl-ask-opts" role="radiogroup" aria-label="${esc(x.q)}" data-no-i18n>${opts(x, i)}</div></fieldset>`).join('');
  const foot = multi && !done ? `<div class="sl-ask-ft"><span class="sl-ask-left" data-ask-left>0/${qs.length} réponses</span><button type="button" class="btn btn-primary sl-ask-go" data-sl="choices" disabled>Envoyer mes choix</button></div>` : '';
  return `<div class="sl-ask-qs${multi ? ' multi' : ''}${done ? ' done' : ''}" data-sig="${sigOf(qs)}" data-n="${qs.length}">${qsH}${foot}</div>`;
}

/** Remet l'état d'un groupe dans le DOM : choix cochés, focus itinérant (`tabindex`), compteur et bouton d'envoi. */
function apply(box: Element): void {
  const sig = (box as HTMLElement).dataset.sig ?? '', got = picks.get(sig) ?? [], going = (sent.get(sig) ?? 0) > Date.now() - SENDING_MS;
  box.classList.toggle('sending', going);
  for (const f of box.querySelectorAll<HTMLElement>('.sl-ask-q')) {
    const q = Number(f.dataset.q), c = got[q] ?? -1, bs = [...f.querySelectorAll<HTMLElement>('.sl-ch')];
    f.classList.toggle('ok', c >= 0);
    bs.forEach((b, j) => { b.setAttribute('aria-checked', String(j === c)); b.tabIndex = j === (c >= 0 ? c : 0) ? 0 : -1; });
  }
  const n = Number((box as HTMLElement).dataset.n ?? 0), ok = got.filter(i => i >= 0).length;
  const left = box.querySelector<HTMLElement>('[data-ask-left]'), go = box.querySelector<HTMLButtonElement>('.sl-ask-go');
  if (left) { const t = `${ok}/${n} réponses`; if (left.textContent !== t) left.textContent = t; }
  if (go) { go.disabled = ok < n || going; go.textContent = going ? 'Envoi…' : 'Envoyer mes choix'; }
}

/** Après chaque rendu du fil : les choix cochés et les envois en cours, redessinés ou non, restent à l'écran. */
export function restore(root: ParentNode): void {
  for (const box of root.querySelectorAll('.sl-msg.ask .sl-ask-qs:not(.done)')) apply(box);
}

/** Un choix cliqué. Rend le message à envoyer, ou '' tant qu'il manque des réponses (questions multiples). */
export function pick(btn: HTMLElement): string {
  const box = btn.closest<HTMLElement>('.sl-ask-qs'); if (!box || box.classList.contains('done')) return '';
  const sig = box.dataset.sig ?? '', q = Number(btn.dataset.q), i = Number(btn.dataset.i);
  if ((sent.get(sig) ?? 0) > Date.now() - SENDING_MS) return '';
  const got = picks.get(sig) ?? Array.from({ length: Number(box.dataset.n ?? 1) }, () => -1), first = got[q] === -1;
  got[q] = i; picks.set(sig, got);
  if (!box.classList.contains('multi')) { sent.set(sig, Date.now()); apply(box); return btn.dataset.text ?? ''; }
  apply(box);
  // Première réponse à cette question : le focus passe à la suivante sans réponse, puis au bouton d'envoi.
  if (first) {
    const next = [...box.querySelectorAll<HTMLElement>('.sl-ask-q:not(.ok)')][0];
    const to = next?.querySelector<HTMLElement>('.sl-ch[tabindex="0"]') ?? box.querySelector<HTMLButtonElement>('.sl-ask-go:not(:disabled)');
    if (to && btn.matches(':focus-visible, :focus')) to.focus({ preventScroll: true });
    (next ?? box.querySelector('.sl-ask-ft'))?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  return '';
}

/** Les réponses cochées, une ligne par question (« Question → choix »). Le jeu passe en « envoi… ». */
export function answers(go: HTMLElement): string {
  const box = go.closest<HTMLElement>('.sl-ask-qs'); if (!box) return '';
  const sig = box.dataset.sig ?? '';
  if ((sent.get(sig) ?? 0) > Date.now() - SENDING_MS) return '';
  const text = [...box.querySelectorAll<HTMLElement>('.sl-ask-q')].map(f => {
    const c = f.querySelector<HTMLElement>('.sl-ch[aria-checked="true"]');
    return c ? `${f.dataset.qText ?? ''} → ${c.dataset.text ?? ''}` : '';
  }).filter(Boolean).join('\n');
  if (text) { sent.set(sig, Date.now()); apply(box); }
  return text;
}

/** Clavier dans un groupe de choix actif : flèches, Début/Fin pour se déplacer, 1…6 pour choisir. Rend true si géré. */
export function key(e: KeyboardEvent): boolean {
  const el = e.target instanceof Element ? e.target : null, grp = el?.closest<HTMLElement>('.sl-msg.ask .sl-ask-qs:not(.done) .sl-ask-opts');
  if (!grp || e.metaKey || e.ctrlKey || e.altKey) return false;
  const bs = [...grp.querySelectorAll<HTMLElement>('.sl-ch')], at = Math.max(0, bs.indexOf(el?.closest('.sl-ch') as HTMLElement));
  const n = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1;
  if (n >= 0) { if (!bs[n]) return false; e.preventDefault(); bs[n].focus(); bs[n].click(); return true; }
  const to = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? (at + 1) % bs.length : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? (at - 1 + bs.length) % bs.length
    : e.key === 'Home' ? 0 : e.key === 'End' ? bs.length - 1 : -1;
  if (to < 0) return false;
  e.preventDefault(); bs[to]?.focus();
  return true;
}
