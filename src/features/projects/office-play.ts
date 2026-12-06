// Bureau en plein écran : la pièce des agents (office.ts) prend toute la fenêtre, avec de quoi travailler sans
// revenir à la discussion, comme dans un jeu : équipe à gauche (une carte par agent : modèle, étape en cours, chrono,
// tokens, fichiers, activité récente), panneau à droite (activité en direct, fiche d'un agent, plan, consommation),
// barre de commande en bas.
// Module à part et facultatif : le Salon l'ouvre (`open`), lui donne l'état du fil à chaque rendu (`update`) et
// reçoit ce que l'utilisateur fait (`PlayOut`). Rien n'est lu ici, ni fil ni agent : tout vient du Salon.
//   - clic sur un chat (ou 1 à 9, ← →) : il est choisi, la consigne lui est adressée (« @Nom ») ; double-clic : la caméra le suit ;
//   - molette = zoom, glisser = déplacer la caméra, 0 = recadrer ;
//   - objets de la pièce : tableau = plan, labo = lancer les tests, café = point d'étape, porte = nouveau fil, canapé = autres fils ;
//   - Entrée ou / = écrire, Échap = désélectionner puis quitter.
// Le Salon ne connaît d'un sous-agent que sa dernière étape : l'historique par agent s'accumule ici, tant que l'écran est ouvert.
import * as office from './office.ts';
import { fmt } from '../../integrations/usage.ts';
import { esc } from '../../lib/markdown.ts';
import { icon, paintIfChanged, target, toast } from '../../ui/kit.ts';

export type PlayTone = 'read' | 'edit' | 'run' | 'test' | 'team' | 'web' | 'done' | 'door';
/** Une étape d'un agent : « Modifie » + « css/app.css », à telle heure (ms). */
export interface PlayStep { at: number; verb: string; target: string; tone: PlayTone }
export interface PlayFile { path: string; add: number; del: number }
/** `t1` = 0 tant que l'agent travaille ; `out`/`read` : tokens écrits et lus ; `trail` : ses dernières étapes connues du Salon. */
export interface PlayMember {
  id: string; name: string; role: string; hue: string; face: string; state: office.OfficeAgent['state']; text: string;
  model: string; on: boolean; t0: number; t1: number; out: number; read: number; steps: number;
  files: PlayFile[]; add: number; del: number; mission: string; report: string; trail: PlayStep[];
}
export interface PlayQuota { label: string; pct: number | null; value: string; reset: string }
export interface PlayThread { id: string; pid: string; title: string; project: string; group: 'work' | 'mine' | 'recent'; cur: boolean }
/** Ce que le Salon sait du fil ouvert (`id` vide : fil à créer). `plan` est du HTML déjà échappé ; `door` : ce que le portier a transmis ; `last` : dernier message de l'agent, en clair ; `chat` : la discussion du fil, HTML déjà échappé (messages du Salon). */
export interface PlayIn { id: string; title: string; state: office.OfficeState; members: PlayMember[]; threads: PlayThread[]; door: PlayStep[]; plan: string; quotas: PlayQuota[]; working: boolean; ask: boolean; last: string; quick: string[]; chat: string }
/** `send` : `free` = consigne tapée (notes citées et modèle comme dans la discussion) ; rend faux si rien n'est parti. */
export interface PlayOut { send: (text: string, free: boolean) => boolean; select: (pid: string, id: string) => void; closed: () => void }

type Side = '' | 'chat' | 'feed' | 'agent' | 'plan' | 'cost';
const SIDES: [Exclude<Side, ''>, string, string, string][] = [['chat', 'Discussion', 'chat', 'D'], ['feed', 'Activité', 'activity', 'J'], ['agent', 'Agent', 'bot', 'I'], ['plan', 'Plan', 'list', 'P'], ['cost', 'Conso', 'bolt', 'C']];
const TONES: [PlayTone, string][] = [['read', 'Lectures'], ['edit', 'Écritures'], ['run', 'Commandes'], ['test', 'Tests'], ['team', 'Délégations'], ['web', 'Web']];
const WORD: Record<office.OfficeAgent['state'], string> = { type: 'écrit', read: 'lit', test: 'teste', handoff: 'délègue', wait: 'attend', idle: 'au repos', done: 'a fini' };
const BUSY = new Set<office.OfficeAgent['state']>(['type', 'read', 'test', 'handoff']);
const KEYS: [string, string][] = [
  ['Clic', 'choisir un chat, lui adresser la consigne'], ['Double-clic', 'suivre un chat de près'], ['Molette', 'zoomer'], ['Glisser', 'déplacer la caméra'],
  ['1 … 9', 'choisir un membre de l’équipe'], ['← →', 'membre précédent ou suivant'], ['Entrée', 'écrire une consigne'], ['F', 'suivre le chat choisi'],
  ['+ − 0', 'zoomer, dézoomer, recadrer'], ['D', 'discussion du fil'], ['J', 'activité de l’équipe'], ['I', 'fiche de l’agent choisi'], ['P', 'plan'], ['C', 'consommation'], ['T', 'changer de fil'], ['Échap', 'désélectionner, puis quitter'],
];

let el: HTMLElement | null = null, out: PlayOut | null = null, cur: PlayIn | null = null;
let off: (() => void) | null = null, api: office.OfficeApi | null = null, back: HTMLElement | null = null;
let sel = '', side: Side = '', menu = false, help = false, sent: { text: string; at: number; ko?: boolean } | null = null, sentTimer = 0;
let pad: [number, number, number, number] = [0, 0, 0, 0];
// Historique par agent, accumulé d'un rendu à l'autre (clé : fil ouvert) ; `clock` : minuterie des chronos.
const hist = new Map<string, PlayStep[]>(), KEEP = 216;
let histOf = '', clock = 0, sideKey = '';

export const isOpen = (): boolean => !!el;
const q = <T extends HTMLElement = HTMLElement>(s: string): T | null => el?.querySelector<T>(s) ?? null;
const who = (id: string): PlayMember | undefined => cur?.members.find(m => m.id === id);
const input = (): HTMLTextAreaElement | null => q<HTMLTextAreaElement>('.op-form textarea');
const wide = (): boolean => window.innerWidth >= 1100;
const stepKey = (s: PlayStep): string => `${s.at}|${s.verb}|${s.target}`;
/** Range les étapes que le Salon vient de donner dans l'historique de chacun (changement de fil : on repart de zéro). */
function learn(c: PlayIn): void {
  if (c.id !== histOf) { hist.clear(); histOf = c.id; }
  for (const m of c.members) {
    const h = hist.get(m.id) ?? [], seen = new Set(h.map(stepKey));
    let more = false;
    for (const s of m.trail) if (s.at && !seen.has(stepKey(s))) { h.push(s); seen.add(stepKey(s)); more = true; }
    if (more) { h.sort((a, b) => a.at - b.at); if (h.length > KEEP) h.splice(0, h.length - KEEP); }
    hist.set(m.id, h);
  }
}
/** Durée en clair : « 42 s », « 3 min 05 », « 1 h 12 ». */
function dur(msec: number): string {
  const s = Math.max(0, Math.round(msec / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 3600)} h ${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}`;
}
const hms = (at: number): string => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const hm = (at: number): string => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
/** Chrono : le texte est posé par `ticks` (chaque seconde), pas dans le HTML comparé, pour ne rien repeindre. */
const chrono = (t0: number, t1: number): string => t0 ? `<time class="op-clock" data-t0="${t0}" data-t1="${t1}"></time>` : '';
function ticks(): void {
  el?.querySelectorAll<HTMLElement>('time[data-t0]').forEach(n => { const x = dur((Number(n.dataset.t1) || Date.now()) - Number(n.dataset.t0)); if (n.textContent !== x) n.textContent = x; });
}
const SPAN = 20_000;
/** Activité récente en bâtons : étapes par tranche de 20 s, jusqu'à `end`. */
function spark(steps: PlayStep[], end: number, n: number): string {
  const b = new Array<number>(n).fill(0), e = Math.ceil(end / SPAN) * SPAN;
  for (const s of steps) { const i = n - 1 - Math.floor((e - s.at) / SPAN); if (i >= 0 && i < n) b[i] = (b[i] ?? 0) + 1; }
  const max = Math.max(1, ...b);
  return `<span class="op-spark" aria-hidden="true">${b.map(v => `<i${v ? ` class="on" style="height:${Math.max(22, Math.round(v / max * 100))}%"` : ''}></i>`).join('')}</span>`;
}
const endOf = (m: PlayMember, h: PlayStep[]): number => m.on ? Date.now() : h[h.length - 1]?.at || m.t1 || Date.now();
/** Répartition des étapes par nature (lecture, écriture, commandes…) : une barre et sa légende. */
function mix(steps: PlayStep[]): string {
  const n = new Map<PlayTone, number>(); for (const s of steps) n.set(s.tone, (n.get(s.tone) ?? 0) + 1);
  const rows = TONES.filter(([t]) => n.get(t));
  if (!rows.length) return '';
  return `<div class="op-mix"><span class="op-mix-bar" aria-hidden="true">${rows.map(([t]) => `<i class="t-${t}" style="flex:${n.get(t)}"></i>`).join('')}</span><span class="op-mix-leg">${rows.map(([t, label]) => `<span><i class="t-${t}" aria-hidden="true"></i>${label}<b>${n.get(t)}</b></span>`).join('')}</span></div>`;
}
const nFiles = (n: number): string => `${n} fichier${n > 1 ? 's' : ''}`;
const diff = (add: number, del: number): string => add || del ? `<i class="op-add">+${add}</i><i class="op-del">−${del}</i>` : '';
const stepLi = (s: PlayStep, name = '', id = '', hue = ''): string => `<li class="t-${s.tone}"><time>${hms(s.at)}</time>${name ? (id ? `<button type="button" class="op-nm" data-who="${esc(id)}" style="--c:var(--c-${esc(hue)})">${esc(name)}</button>` : `<span class="op-nm" style="--c:var(--c-${esc(hue)})">${esc(name)}</span>`) : ''}<span class="op-vb">${esc(s.verb)}</span>${s.target ? `<code title="${esc(s.target)}">${esc(s.target)}</code>` : ''}</li>`;
const none = (text: string): string => `<p class="op-none">${text}</p>`;

// ---------- Panneau de droite ----------
/** Tout ce que l'équipe fait, du plus récent au plus ancien : étapes de chacun, fins de mission, messages du portier. */
function feedHTML(c: PlayIn): string {
  const rows: { s: PlayStep; m?: PlayMember }[] = [];
  for (const m of c.members) {
    for (const s of hist.get(m.id) ?? []) rows.push({ s, m });
    if (m.id !== 'main' && !m.on && m.t1) rows.push({ s: { at: m.t1, verb: 'A fini', target: m.files.length ? nFiles(m.files.length) : '', tone: 'done' }, m });
  }
  for (const s of c.door) rows.push({ s });
  rows.sort((a, b) => b.s.at - a.s.at);
  if (!rows.length) return none('Rien pour l’instant : chaque étape des agents s’affiche ici, en direct.');
  const all = rows.flatMap(r => r.m && r.s.tone !== 'done' ? [r.s] : []);
  const head = all.length ? `<div class="op-card"><div class="op-h"><b>Dernières minutes</b><span>${all.length} étapes suivies</span></div>${spark(all, c.working ? Date.now() : all[0]?.at ?? Date.now(), 30)}${mix(all)}</div>` : '';
  return `${head}<ol class="op-feed">${rows.slice(0, 122).map(r => stepLi(r.s, r.m?.name ?? 'Portier', r.m?.id ?? '', r.m?.hue ?? 'amber')).join('')}</ol>`;
}
/** Fiche d'un agent : qui, sur quel modèle, depuis quand, combien de tokens, ce qu'on lui a confié, ce qu'il a fait et rendu. */
function agentHTML(c: PlayIn, m: PlayMember): string {
  const h = hist.get(m.id) ?? [], main = m.id === 'main', now = m.on ? h[h.length - 1] : undefined;
  const fact = (k: string, v: string, tip = ''): string => v ? `<span${tip ? ` title="${esc(tip)}"` : ''}><small>${k}</small><b>${v}</b></span>` : '';
  const facts = [fact('Modèle', esc(m.model)), fact(main ? 'Fil ouvert' : 'Parti', m.t0 ? hm(m.t0) : ''), fact('Durée', chrono(m.t0, m.t1)), fact('Étapes', m.steps ? String(m.steps) : ''),
    fact('Fichiers', m.files.length ? `${m.files.length} ${diff(m.add, m.del)}` : ''), fact('Tokens écrits', m.out ? fmt(m.out) : ''), fact('Tokens lus', m.read ? fmt(m.read) : '')].join('');
  const files = m.files.slice(0, 16).map(f => `<li><code title="${esc(f.path)}">${esc(f.path.split('/').filter(Boolean).slice(-2).join('/'))}</code>${diff(f.add, f.del)}</li>`).join('');
  return `<div class="op-ag" style="--c:var(--c-${esc(m.hue)})">
<header>${m.face}<div><b>${esc(m.name)}</b><small>${esc(m.role || 'agent')}</small></div>${c.members.length > 1 ? `<span class="op-ag-nav"><button type="button" class="op-tool" data-op="prev" title="Agent précédent (←)" aria-label="Agent précédent">‹</button><button type="button" class="op-tool" data-op="next" title="Agent suivant (→)" aria-label="Agent suivant">›</button></span>` : ''}</header>
<p class="op-ag-st"><i class="op-st ${m.state}" aria-hidden="true"></i><span>${now ? `<b>${esc(now.verb)}</b>${now.target ? ` <code>${esc(now.target)}</code>` : ''}` : esc(m.text || WORD[m.state])}</span></p>
${facts ? `<div class="op-facts">${facts}</div>` : ''}
${h.length ? `<div class="op-card"><div class="op-h"><b>Activité</b><span>${h.length} étapes suivies</span></div>${spark(h, endOf(m, h), 30)}${mix(h)}</div>` : ''}
${m.mission ? `<details class="op-mis"><summary>${main ? 'Ta consigne' : 'Sa mission'}</summary><p>${esc(m.mission)}</p></details>` : ''}
${m.report ? `<details class="op-mis" open><summary>Compte rendu</summary><p>${esc(m.report)}</p></details>` : ''}
${files ? `<div class="op-h"><b>Fichiers touchés</b><span>${m.files.length}</span></div><ul class="op-files">${files}${m.files.length > 16 ? `<li><small>+${m.files.length - 16}</small></li>` : ''}</ul>` : ''}
<div class="op-h"><b>Ses étapes</b><span>${h.length ? 'les plus récentes en tête' : ''}</span></div>
${h.length ? `<ol class="op-feed">${h.slice(-54).reverse().map(s => stepLi(s)).join('')}</ol>` : none(m.on ? 'Il réfléchit : ses étapes arrivent ici dès qu’il touche un fichier ou lance une commande.' : 'Aucune étape suivie pour cet agent.')}
<div class="op-ag-a"><button type="button" class="btn" data-op="write">Lui écrire</button><button type="button" class="btn btn-ghost" data-op="follow">Suivre dans la pièce</button></div></div>`;
}
/** Consommation : tokens par agent (barres comparées au plus gourmand), total du fil, limites de l'abonnement. */
function costHTML(c: PlayIn): string {
  const ms = c.members.filter(m => m.out || m.read), max = Math.max(1, ...ms.map(m => m.out));
  const out = ms.reduce((a, m) => a + m.out, 0), read = ms.reduce((a, m) => a + m.read, 0);
  const rows = ms.map(m => `<button type="button" class="op-cost-r" data-who="${esc(m.id)}" style="--c:var(--c-${esc(m.hue)})" title="${esc(m.name)}"><span>${esc(m.name)}</span><i class="op-bar" aria-hidden="true"><i style="width:${Math.max(2, Math.round(m.out / max * 100))}%"></i></i><b>${fmt(m.out)}</b><small>${m.read ? `${fmt(m.read)} lus` : ''}</small>${chrono(m.t0, m.t1)}</button>`).join('');
  const lim = c.quotas.map(x => x.pct !== null
    ? `<div class="op-lim"><span>${esc(x.label)}</span><i class="op-bar${x.pct >= 90 ? ' hot' : x.pct >= 70 ? ' warm' : ''}" aria-hidden="true"><i style="width:${Math.min(100, x.pct)}%"></i></i><b>${x.pct} %</b>${x.reset ? `<small>${esc(x.reset)}</small>` : ''}</div>`
    : x.value ? `<div class="op-lim"><span>${esc(x.label)}</span><b>${esc(x.value)}</b></div>` : '').join('');
  if (!rows && !lim) return none('Pas encore de consommation mesurée sur ce fil.');
  return `${rows ? `<div class="op-h"><b>Tokens écrits par agent</b><span>ce fil</span></div><div class="op-cost">${rows}</div><div class="op-facts"><span><small>Écrits</small><b>${fmt(out)}</b></span><span><small>Lus</small><b>${fmt(read)}</b></span><span><small>Agents</small><b>${c.members.length}</b></span></div>` : ''}${lim ? `<div class="op-h"><b>Limites de l’abonnement</b></div>${lim}` : ''}`;
}

/** Ouvre le plein écran par-dessus l'application. `first` : l'état du fil au moment de l'ouverture. */
export function open(first: PlayIn, o: PlayOut): void {
  if (el) return;
  back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  out = o; cur = first; sel = ''; side = wide() ? 'chat' : ''; menu = false; help = false; sent = null; sideKey = '';
  learn(first);
  el = document.createElement('div'); el.className = 'op'; el.tabIndex = -1;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Bureau en plein écran');
  const tool = (act: string, ic: string, label: string, key = ''): string => `<button type="button" class="op-tool" data-op="${act}" title="${esc(label)}${key ? ` (${key})` : ''}" aria-label="${esc(label)}">${icon(ic)}</button>`;
  el.innerHTML = `<div class="op-stage" data-op-stage></div>
<header class="op-top">
  <div class="op-thread" data-op-thread></div>
  <div class="op-status" data-op-status role="status"></div>
  <div class="op-tools" role="toolbar" aria-label="Caméra et panneaux">
    <button type="button" class="op-tool op-txt" data-op="zoom-out" title="Dézoomer (−)" aria-label="Dézoomer">−</button>
    <button type="button" class="op-tool op-txt" data-op="zoom-in" title="Zoomer (+)" aria-label="Zoomer">+</button>
    ${tool('reset', 'focus', 'Recadrer la pièce', '0')}
    <i class="op-sep" aria-hidden="true"></i>
    ${tool('chat', 'chat', 'Discussion du fil', 'D')}${tool('feed', 'activity', 'Activité de l’équipe', 'J')}${tool('agent', 'bot', 'Fiche de l’agent', 'I')}${tool('plan', 'list', 'Plan de l’équipe', 'P')}${tool('cost', 'bolt', 'Consommation', 'C')}${tool('help', 'keyboard', 'Raccourcis', '?')}
    <button type="button" class="op-quit" data-op="quit" title="Revenir à la discussion (Échap)">${icon('x')}<span>Quitter</span></button>
  </div>
</header>
<aside class="op-crew" data-op-crew aria-label="Équipe"></aside>
<aside class="op-side" data-op-side aria-label="Détail du travail" hidden><header data-op-side-h></header><div class="op-side-b" data-op-side-b></div></aside>
<footer class="op-cmd">
  <div class="op-ask" data-op-ask></div>
  <form class="op-form">
    <span class="op-to" data-op-to></span>
    <textarea rows="1" aria-label="Consigne" placeholder="Écrire à l’équipe…"></textarea>
    <button type="submit" class="op-send" title="Envoyer (Entrée)" aria-label="Envoyer">${icon('arrowUp')}</button>
  </form>
</footer>
<div class="op-help" data-op-help hidden></div>`;
  document.body.append(el);
  document.body.classList.add('op-on');
  el.addEventListener('click', onClick);
  el.querySelector('form')?.addEventListener('submit', e => { e.preventDefault(); submit(); });
  input()?.addEventListener('input', () => { grow(); });
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', measure);
  document.addEventListener('focusin', onFocus);
  const stage = q('[data-op-stage]');
  if (stage) off = office.mount(stage, () => cur?.state ?? first.state, id => { sel = id; menu = false; if (!id) api?.follow(''); chosen(); render(); }, {
    fill: true, pad: () => pad, selected: () => sel, api: a => { api = a; }, onSpot,
    spots: { board: 'Plan de l’équipe', lab: 'Lancer les tests', coffee: 'Point d’étape', door: 'Nouveau fil', sofa: 'Autres fils' },
  });
  render();
  clock = window.setInterval(() => { if (!document.hidden) render(); }, 1000);
  el.focus({ preventScroll: true });
}

/** Ferme le plein écran. `quiet` : sans prévenir le Salon (il s'en va lui-même). */
export function close(quiet = false): void {
  if (!el) return;
  document.removeEventListener('focusin', onFocus);
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', measure);
  if (sentTimer) { clearTimeout(sentTimer); sentTimer = 0; }
  if (clock) { clearInterval(clock); clock = 0; }
  off?.(); off = null; api = null;
  el.remove(); el = null; cur = null;
  document.body.classList.remove('op-on');
  const o = out, b = back; out = null; back = null;
  if (!quiet) o?.closed();
  if (b?.isConnected) b.focus({ preventScroll: true });
}

/** Nouvel état du fil (à chaque rendu du Salon). */
export function update(next: PlayIn): void {
  if (!el) return;
  cur = next; learn(next);
  if (sel && !who(sel)) { sel = ''; api?.follow(''); }
  render();
}

// ---------- Rendu : chaque zone n'est réécrite que si elle change ----------
function render(): void {
  if (!el || !cur) return;
  const c = cur, m = who(sel);
  const th = q('[data-op-thread]'), st = q('[data-op-status]'), crew = q('[data-op-crew]'), sd = q('[data-op-side]'), sh = q('[data-op-side-h]'), sb = q('[data-op-side-b]'), ask = q('[data-op-ask]'), to = q('[data-op-to]'), hp = q('[data-op-help]');
  if (!th || !st || !crew || !sd || !sh || !sb || !ask || !to || !hp) return;
  // Un rendu remplace les boutons : celui qui avait le focus le retrouve.
  const a = document.activeElement, keep = a instanceof HTMLElement && el.contains(a) && a.dataset.op ? `[data-op="${a.dataset.op}"]${a.dataset.id ? `[data-id="${CSS.escape(a.dataset.id)}"]` : ''}` : '';
  const dot = (g: PlayThread['group']): string => `<i class="op-dot ${g}" aria-hidden="true"></i>`;
  const curT = c.threads.find(t => t.cur);
  paintIfChanged(th, `<button type="button" class="op-pill" data-op="threads" aria-haspopup="menu" aria-expanded="${menu}" title="Changer de fil (T)">${dot(curT?.group ?? (c.working ? 'work' : 'recent'))}<span>${esc(c.title)}</span>${icon('chevron')}</button>`
    + (menu ? `<div class="op-menu" role="menu"><button type="button" role="menuitem" class="op-row new" data-op="new">${icon('plus')}<span>Nouveau fil</span></button>${c.threads.map(t => `<button type="button" role="menuitem" class="op-row${t.cur ? ' cur' : ''}" data-op="thread" data-pid="${esc(t.pid)}" data-id="${esc(t.id)}">${dot(t.group)}<span>${esc(t.title)}</span>${t.project ? `<small>${esc(t.project)}</small>` : ''}</button>`).join('')}</div>` : ''));
  // État d'ensemble : qui travaille, où en est le plan.
  const busy = c.members.filter(x => BUSY.has(x.state)).length, pl = c.state.plan;
  const line = c.ask ? `<b class="ask">${esc(c.members[0]?.name ?? 'L’équipe')} attend ta réponse</b>` : c.working ? `<b class="work">${busy > 1 ? `${busy} agents au travail` : 'Au travail'}</b>` : '<b>Au repos</b>';
  // Chiffres du fil : durée, tokens écrits par toute l'équipe, fichiers et lignes (ceux du fil, portés par l'agent principal).
  const lead = c.members[0], outAll = c.members.reduce((n, x) => n + x.out, 0);
  const stats = [lead?.t0 ? `<span class="op-stat" title="Durée du fil">${icon('clock')}${chrono(lead.t0, lead.t1)}</span>` : '',
    outAll ? `<span class="op-stat" title="Tokens écrits par l’équipe">${icon('bolt')}<b>${fmt(outAll)}</b><small>tokens</small></span>` : '',
    lead?.files.length ? `<span class="op-stat" title="Fichiers touchés par le fil">${icon('code')}<b>${lead.files.length}</b>${diff(lead.add, lead.del)}</span>` : ''].join('');
  paintIfChanged(st, `${line}${pl.total ? `<span class="op-plan" title="Plan de l’équipe"><i aria-hidden="true"><i style="width:${Math.round(pl.done / pl.total * 100)}%"></i></i>${pl.done} / ${pl.total}</span>` : ''}${stats}`);
  // Équipe : une carte par chat, numérotée comme sa touche.
  paintIfChanged(crew, c.members.map((x, i) => {
    const on = x.id === sel, txt = x.text || WORD[x.state], h = hist.get(x.id) ?? [], now = x.on ? h[h.length - 1] : undefined;
    const meta = [chrono(x.t0, x.t1), x.out ? `<span title="Tokens écrits">${fmt(x.out)} tok.</span>` : '', x.files.length ? `<span title="Fichiers touchés">${nFiles(x.files.length)}${diff(x.add, x.del)}</span>` : ''].filter(Boolean).join('');
    return `<div class="op-mem${on ? ' cur' : ''}${BUSY.has(x.state) ? ' busy' : ''}" style="--c:var(--c-${esc(x.hue)})">
<button type="button" class="op-mem-b" data-op="pick" data-id="${esc(x.id)}" aria-pressed="${on}" title="${esc(x.name)} : ${esc(now ? `${now.verb} ${now.target}` : txt)}">${i < 9 ? `<kbd>${i + 1}</kbd>` : ''}${x.face}<span class="op-mem-n"><b>${esc(x.name)}</b><small>${esc(x.role)}</small></span>${x.model ? `<em class="op-model">${esc(x.model)}</em>` : ''}<i class="op-st ${x.state}" aria-hidden="true"></i><span class="op-mem-t">${now ? `<b>${esc(now.verb)}</b>${now.target ? `<code>${esc(now.target)}</code>` : ''}` : esc(txt)}</span>${meta ? `<span class="op-mem-m">${meta}</span>` : ''}${h.length ? spark(h, endOf(x, h), 14) : ''}</button>
${on ? `<div class="op-mem-a"><button type="button" class="btn btn-ghost" data-op="write">Lui écrire</button><button type="button" class="btn btn-ghost" data-op="follow">Suivre</button><button type="button" class="btn btn-ghost" data-op="sheet">Fiche</button></div>` : ''}</div>`;
  }).join(''));
  // Panneau de droite : activité, fiche de l'agent choisi (à défaut l'agent principal), plan, consommation.
  // Le corps défile seul : son contenu change à chaque étape, sa position de lecture reste.
  sd.hidden = !side;
  const shown = m ?? c.members[0];
  const body = side === 'chat' ? (c.chat ? `<div class="op-chat">${c.chat}</div>` : none('Rien n’a encore été dit : écris une consigne en bas, la discussion s’affiche ici.')) : side === 'plan' ? c.plan || none('Pas encore de plan : il apparaît quand l’équipe se répartit le travail.') : side === 'feed' ? feedHTML(c) : side === 'cost' ? costHTML(c) : side === 'agent' && shown ? agentHTML(c, shown) : '';
  paintIfChanged(sh, side ? `<div class="op-tabs" role="tablist">${SIDES.map(([k, label]) => `<button type="button" role="tab" aria-selected="${side === k}" data-op="${k}">${label}</button>`).join('')}</div><button type="button" class="op-tool" data-op="side-off" title="Fermer le panneau" aria-label="Fermer le panneau">${icon('x')}</button>` : '');
  // Une <details> ouverte ou refermée à la main le reste d'un rendu à l'autre.
  // Discussion : collée en bas tant qu'on y est, comme une messagerie ; remontée à la main, elle ne bouge plus.
  const opened = [...sb.querySelectorAll('details')].map(x => x.open), stick = side === 'chat' && sb.scrollHeight - sb.scrollTop - sb.clientHeight < 48;
  const key = `${side}:${side === 'agent' ? shown?.id ?? '' : ''}`;
  if (paintIfChanged(sb, body)) sb.querySelectorAll('details').forEach((x, i) => { if (opened[i] !== undefined && sideKey === key) x.open = opened[i] ?? x.open; });
  if (sideKey !== key) { sideKey = key; sb.scrollTop = side === 'chat' ? sb.scrollHeight : 0; }
  else if (stick) sb.scrollTop = sb.scrollHeight;
  for (const [k] of SIDES) el.querySelector(`.op-tools [data-op="${k}"]`)?.setAttribute('aria-pressed', String(side === k));
  // Au-dessus du champ : ce qu'on vient d'envoyer, la question de l'agent, ou son dernier message.
  const fresh = sent && Date.now() - sent.at < 6000 ? sent : null;
  paintIfChanged(ask, fresh ? (fresh.ko ? `<p class="op-sent ko"><span>Pas encore parti : l’équipe démarre, réessaie dans un instant.</span></p>` : `<p class="op-sent">${icon('check')}<span>Envoyé : ${esc(fresh.text)}</span></p>`)
    : c.ask ? `<div class="op-q"><p>${esc(c.last)}</p><span class="op-quick">${c.quick.map(x => `<button type="button" class="btn" data-op="quick" data-text="${esc(x)}">${esc(x)}</button>`).join('')}<button type="button" class="btn btn-ghost" data-op="quit">Lire la discussion</button></span></div>`
    : c.last && !c.working && side !== 'chat' ? `<p class="op-last"><b>${esc(c.members[0]?.name ?? '')}</b><span>${esc(c.last)}</span></p>` : '');
  ask.classList.toggle('on', c.ask && !fresh);
  paintIfChanged(to, m && m.id !== 'main' ? `<button type="button" class="op-chip" data-op="unpick" style="--c:var(--c-${esc(m.hue)})" title="Écrire à toute l’équipe">@${esc(m.name)}${icon('x')}</button>` : '<span class="op-chip all">Équipe</span>');
  const ta = input(); if (ta) ta.placeholder = m && m.id !== 'main' ? `Écrire à ${m.name}…` : c.threads.some(t => t.cur) ? 'Écrire à l’équipe…' : 'Nouveau fil : que doit faire l’équipe ?';
  hp.hidden = !help;
  paintIfChanged(hp, help ? `<div class="op-help-b" role="dialog" aria-label="Raccourcis"><header><b>Raccourcis</b><button type="button" class="op-tool" data-op="help" aria-label="Fermer">${icon('x')}</button></header><dl>${KEYS.map(([k, v]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${esc(v)}</dd>`).join('')}</dl></div>` : '');
  if (keep && !a?.isConnected) q(keep)?.focus({ preventScroll: true });
  ticks();
  measure();
}

/** Marges que les panneaux prennent sur la scène : la pièce se cadre dans ce qui reste. */
function measure(): void {
  if (!el) return;
  const top = q('.op-top'), crew = q('[data-op-crew]'), sd = q('[data-op-side]'), cmd = q('.op-cmd');
  const w = el.clientWidth, strip = w < 900; // écran étroit : l'équipe passe en bandeau sous la barre, le panneau recouvre
  const t = (top?.offsetHeight ?? 0) + 12 + (strip ? (crew?.offsetHeight ?? 0) + 8 : 0);
  pad = [t, !strip && side && sd ? sd.offsetWidth + 20 : 8, (cmd?.offsetHeight ?? 0) + 20, !strip && crew ? crew.offsetWidth + 20 : 8];
}

// ---------- Gestes ----------
function grow(): void { const ta = input(); if (!ta) return; ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 132)}px`; measure(); }
function write(text = ''): void {
  const ta = input(); if (!ta) return;
  if (text && !ta.value.trim()) { ta.value = text; grow(); }
  ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
}
/** Un agent vient d'être choisi (ou lâché) : sa fiche prend le panneau s'il est ouvert, ou s'il y a la place de l'ouvrir. */
function chosen(): void {
  if (sel && (side || wide())) side = 'agent';
  else if (!sel && side === 'agent') side = 'chat';
}
function pick(id: string, near: boolean): void {
  sel = id && (near || sel !== id) ? id : '';
  api?.follow(sel, near && !!sel);
  menu = false; chosen(); render();
}
function step(by: number): void {
  const ms = cur?.members ?? []; if (!ms.length) return;
  const i = ms.findIndex(x => x.id === sel), n = (Math.max(i, 0) + by + ms.length) % ms.length;
  sel = ''; pick(ms[i < 0 && by > 0 ? 0 : n]?.id ?? '', false);
}
function setSide(s: Side): void { side = side === s ? '' : s; render(); }
function submit(): void {
  const ta = input(), text = ta?.value.trim() ?? ''; if (!ta || !text || !out) return;
  const m = who(sel), full = m && m.id !== 'main' && !text.startsWith('@') ? `@${m.name} ${text}` : text;
  if (!out.send(full, true)) { flash('', true); return; }
  ta.value = ''; grow();
  flash(full);
}
function flash(text: string, ko = false): void {
  sent = { text: text.length > 90 ? `${text.slice(0, 89)}…` : text, at: Date.now(), ko };
  if (sentTimer) clearTimeout(sentTimer);
  sentTimer = window.setTimeout(() => { sentTimer = 0; sent = null; render(); }, 6100);
  render();
}
function onSpot(s: office.OfficeSpot): void {
  if (s === 'board') { side = 'plan'; render(); }
  else if (s === 'lab') write('Lance les tests et dis-moi ce qui casse.');
  else if (s === 'coffee') write('Fais le point : où en est-on, et que reste-t-il à faire ?');
  else if (s === 'door') newThread();
  else { menu = true; render(); q<HTMLElement>('.op-menu .op-row')?.focus(); }
}
/** Nouveau fil dans le projet du fil ouvert (sans fil du tout : le champ suffit, le Salon est déjà sur « nouveau fil »). */
function newThread(): void {
  const pid = cur?.threads.find(t => t.cur)?.pid ?? cur?.threads[0]?.pid ?? '';
  menu = false; sel = ''; api?.follow('');
  if (pid) out?.select(pid, ''); else render();
  write();
}
function chatAct(g: HTMLElement): void {
  const act = g.dataset.sl;
  if (act === 'choice') { write(g.dataset.text ?? ''); return; }
  if (act !== 'copy' && act !== 'quote') return;
  const bd = g.closest('.sl-msg')?.querySelector('.sl-bd');
  const text = bd ? [...bd.querySelectorAll<HTMLElement>(':scope > .sl-bub, :scope > .sl-plain, :scope > .sl-fold .sl-bub, :scope > .sl-fold > .md')].map(x => x.innerText.trim()).filter(Boolean).join('\n\n') : '';
  if (!text) return;
  if (act === 'copy') void navigator.clipboard?.writeText(text).then(() => toast('Message copié'), () => toast('Copie impossible.'));
  else { const ta = input(); if (!ta) return; ta.value = `> ${text.replace(/\s+/g, ' ').slice(0, 240)}\n\n${ta.value}`; grow(); write(); }
}
function onClick(e: MouseEvent): void {
  const t = target(e);
  if (menu && !t.closest('[data-op-thread]')) { menu = false; render(); }
  if (help && !t.closest('.op-help-b, [data-op="help"]')) { help = false; render(); }
  // Dans le plan et le journal, les avatars du Salon désignent un agent : ici ils le choisissent.
  const w = t.closest<HTMLElement>('.op-side [data-who]');
  if (w) { e.preventDefault(); const id = w.dataset.who ?? ''; if (who(id)) pick(id, true); return; }
  // Discussion : les gestes d'un message du Salon (copier, citer, choisir une réponse) agissent ici sur le champ du plein écran.
  const g = t.closest<HTMLElement>('.op-chat [data-sl]');
  if (g) { chatAct(g); return; }
  const b = t.closest<HTMLElement>('[data-op]'); if (!b) return;
  const act = b.dataset.op;
  if (act === 'quit') close();
  else if (act === 'zoom-in') api?.zoom(1.35);
  else if (act === 'zoom-out') api?.zoom(1 / 1.35);
  else if (act === 'reset') api?.reset();
  else if (act === 'chat' || act === 'feed' || act === 'agent' || act === 'plan' || act === 'cost') setSide(act);
  else if (act === 'sheet') { side = 'agent'; render(); }
  else if (act === 'prev') step(-1);
  else if (act === 'next') step(1);
  else if (act === 'side-off') { side = ''; render(); }
  else if (act === 'help') { help = !help; render(); }
  else if (act === 'threads') { menu = !menu; render(); }
  else if (act === 'thread') { menu = false; sel = ''; api?.reset(); out?.select(b.dataset.pid ?? '', b.dataset.id ?? ''); }
  else if (act === 'new') newThread();
  else if (act === 'pick') pick(b.dataset.id ?? '', false);
  else if (act === 'unpick') { pick('', false); write(); }
  else if (act === 'write') write();
  else if (act === 'follow') { api?.follow(sel, true); }
  else if (act === 'quick') { const x = b.dataset.text ?? ''; if (x && out) flash(x, !out.send(x, false)); }
}
/** Le focus ne part pas sous la surcouche (Tab au bout des boutons). */
function onFocus(e: FocusEvent): void { if (el && e.target instanceof HTMLElement && e.target !== document.body && !el.contains(e.target) && e.target.closest('#app, main, .sl')) el.focus({ preventScroll: true }); }
function onKey(e: KeyboardEvent): void {
  if (!el || !cur) return;
  const t = e.target instanceof HTMLElement ? e.target : null, typing = !!t?.closest('textarea, input, [contenteditable]');
  const done = (): void => { e.preventDefault(); e.stopPropagation(); };
  if (e.isComposing || e.keyCode === 229) { e.stopPropagation(); return; } // saisie en cours de composition : Échap et Entrée sont à elle
  if (e.key === 'Escape') {
    done();
    if (help) { help = false; render(); } else if (menu) { menu = false; render(); } else if (typing) { t?.blur(); el.focus({ preventScroll: true }); } else if (sel) pick('', false); else close();
    return;
  }
  if (typing) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && t === input()) { done(); submit(); }
    else if (!e.metaKey && !e.ctrlKey && !e.altKey) e.stopPropagation(); // les raccourcis du Salon ne tapent pas dans le champ caché dessous
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return; // palette, ⌥↑/↓ (fil précédent ou suivant) : à l'application
  const k = e.key, ms = cur.members;
  // Un bouton ou la scène ont le focus : Entrée, Espace et les flèches restent à eux.
  if (t?.closest('button, a, .of-cv') && (k === 'Enter' || k === ' ' || k.startsWith('Arrow'))) return;
  if ((k === 'ArrowLeft' || k === 'ArrowRight') && ms.length) { done(); step(k === 'ArrowLeft' ? -1 : 1); return; }
  // Dézoom lu aussi sur la touche (`Minus`) : en AZERTY « - » est sur le 6, qui choisit le 6ᵉ membre.
  if (e.code === 'Minus' || e.code === 'NumpadSubtract') { done(); api?.zoom(1 / 1.35); return; }
  // Chiffres lus sur la touche (`code`) : en AZERTY, la rangée du haut donne « & é " » sans Maj.
  const dg = Number(/^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1] ?? /^\d$/.exec(k)?.[0] ?? -1), nth = dg > 0 ? ms[dg - 1] : undefined;
  if (nth) { done(); pick(nth.id, false); return; }
  if (k === 'Enter' || k === '/') { done(); write(); return; }
  if (k === '+' || k === '=') { done(); api?.zoom(1.35); return; }
  if (k === '-' || k === '−') { done(); api?.zoom(1 / 1.35); return; }
  if (dg === 0) { done(); api?.reset(); return; }
  const l = k.toLowerCase();
  if (l === 'd') { done(); setSide('chat'); } else if (l === 'j') { done(); setSide('feed'); } else if (l === 'p') { done(); setSide('plan'); } else if (l === 'i') { done(); setSide('agent'); } else if (l === 'c') { done(); setSide('cost'); }
  else if (l === 'f') { done(); if (sel) api?.follow(sel, true); }
  else if (l === 't') { done(); menu = !menu; render(); if (menu) q<HTMLElement>('.op-menu .op-row')?.focus(); }
  else if (k === '?') { done(); help = !help; render(); }
  else e.stopPropagation();
}
