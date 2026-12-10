// Onglet « Pages » de la colonne de droite du Salon : les pages publiées sur claude.ai par l'outil Artifact de Claude Code
// pour le fil affiché. claude.ai interdit l'affichage en cadre (`frame-ancestors 'self'`) : pas d'aperçu, une carte par page
// (titre, demande d'origine, heure) avec « Ouvrir » (navigateur) et « Copier le lien ». Styles `.af-` en fin de css/salon.css.
import { esc } from '../../lib/markdown.ts';
import { icon, rel, toast } from '../../ui/kit.ts';
import type { AgentRun } from './sessions.ts';

/** Page relevée dans le transcript du fil (`project session`, Sessions.swift) : `title` souvent vide, `at` ISO, `prompt` = demande du tour. */
export interface Artifact { url: string; at: string; title: string; prompt: string }

const ms = (iso: string): number => Date.parse(iso) || 0;
/** Adresse sans ancre ni paramètres : clé de fusion (le Mac retire déjà l'ancre `#vue`, on reste prudent). */
const keyOf = (url: string): string => (url.split(/[?#]/)[0] ?? url).replace(/\/+$/, '');
/** Identifiant court d'une page (`…/code/artifact/<id>`) : les 8 premiers caractères du dernier segment. */
export const shortId = (url: string): string => (keyOf(url).split('/').pop() || url).slice(0, 8);

/** Seules adresses acceptées dans un `href` : une page claude.ai (jamais `javascript:` ou autre schéma). */
const PAGE = /^https:\/\/claude\.ai\/code\/artifact\//;

/** Pages du fil : celles du détail, complétées par celles des tours lancés depuis Studio, fusionnées par adresse, plus récentes en haut. */
export function merge(detail: readonly Artifact[] | undefined, runs: readonly AgentRun[]): Artifact[] {
  const by = new Map<string, Artifact>();
  for (const a of detail ?? []) if (a && typeof a.url === 'string' && PAGE.test(a.url)) {
    const k = keyOf(a.url), o = by.get(k);
    by.set(k, o ? { url: o.url, at: ms(a.at) > ms(o.at) ? a.at : o.at, title: o.title || a.title || '', prompt: o.prompt || a.prompt || '' } : { url: a.url, at: a.at || '', title: a.title || '', prompt: a.prompt || '' });
  }
  for (const r of runs) for (const u of r.artifacts ?? []) {
    if (!PAGE.test(u)) continue;
    const k = keyOf(u), o = by.get(k);
    if (o) { if (!o.prompt) o.prompt = r.prompt; if (!o.at) o.at = r.finished || r.started; continue; }
    by.set(k, { url: u, at: r.finished || r.started || '', title: '', prompt: r.prompt || '' });
  }
  return [...by.values()].sort((a, b) => ms(b.at) - ms(a.at));
}

/** Une ligne : blancs repliés (la demande peut tenir sur plusieurs lignes). */
const line = (s: string): string => s.replace(/\s+/g, ' ').trim();

function cardHTML(a: Artifact): string {
  const id = shortId(a.url), t = line(a.title), q = line(a.prompt), when = ms(a.at), what = esc(t ? `« ${t} »` : `la page ${id}`);
  const name = t ? `<b class="af-t" title="${esc(t)}">${esc(t)}</b>` : `<b class="af-t af-anon">Page <code>${esc(id)}</code></b>`;
  const meta = [when ? `<time datetime="${esc(a.at)}">${esc(rel(when))}</time>` : '', t ? `<code>${esc(id)}</code>` : ''].filter(Boolean).join('<span aria-hidden="true"> · </span>');
  return `<li class="af-card sl-card">
    <div class="af-head">${name}${meta ? `<small class="af-meta">${meta}</small>` : ''}</div>
    ${q ? `<p class="af-q" title="${esc(q)}"><span class="af-ql">Demande</span> ${esc(q)}</p>` : ''}
    <div class="af-a">
      <a class="btn btn-primary af-open" href="${esc(a.url)}" target="_blank" rel="noopener" title="${esc(a.url)}">${icon('link')}<span>Ouvrir</span><span class="af-sr"> ${what} dans le navigateur (nouvel onglet)</span></a>
      <button type="button" class="btn btn-ghost af-copy" data-af="copy" data-v="${esc(a.url)}" aria-label="Copier le lien de ${what}">${icon('copy')}<span>Copier le lien</span></button>
    </div>
  </li>`;
}

/** Contenu du panneau. `reading` : détail du fil pas encore lu (seules les pages des tours sont connues) ; `note` : message d'échec de lecture. */
export function html(list: readonly Artifact[], reading = false, note = ''): string {
  const n = list.length;
  const head = `<header class="af-top"><h4>${n} page${n > 1 ? 's' : ''} publiée${n > 1 ? 's' : ''}</h4><p>Privées à ton compte claude.ai, elles s’ouvrent dans le navigateur (pas d’aperçu ici : claude.ai refuse l’affichage dans Studio).</p></header>`;
  const state = reading ? `<p class="af-note" aria-busy="true">Lecture du fil… d’autres pages peuvent s’ajouter.</p>`
    : note ? `<p class="af-note af-err" role="status">${esc(note)} Seules les pages des lancements depuis Studio sont listées.</p>` : '';
  return `${head}${state}<ul class="af-list" aria-label="Pages publiées, plus récentes d’abord">${list.map(cardHTML).join('')}</ul>`;
}

/** Clic dans le panneau : « Copier le lien ». Rend vrai si le clic est traité (« Ouvrir » est un vrai lien, laissé au navigateur). */
export function click(e: Event): boolean {
  const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-af="copy"]') : null;
  const url = b?.dataset.v; if (!b || !url) return false;
  e.preventDefault();
  const done = (): void => { toast('Lien copié'); b.classList.add('ok'); setTimeout(() => b.classList.remove('ok'), 1400); };
  if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(url).then(done, () => toast('Copie impossible.'));
  else toast('Copie impossible.');
  return true;
}
