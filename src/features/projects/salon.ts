// Salon : l'équipe d'agents des projets vue comme une discussion, pas comme un terminal.
// Ce n'est PAS un nouveau protocole : ce sont les mêmes données que l'onglet Claude Code, l'ancien Espace agents et le fil
// « Échanges » (conversations du Mac, sous-agents, tableau d'équipe, copie du travail), présentées autrement.
//   - UN seul Salon pour tous les projets : la liste de gauche mêle les fils de tous les projets (« À toi », « Au travail »,
//     « Récents »), chacun avec la pastille de son projet ; des puces en haut filtrent sur un projet (⌥1…9). L'onglet Salon
//     d'un projet est ce même composant, filtre posé sur ce projet ;
//   - un fil appartient toujours à un projet : tout ce qu'on fait sur un fil (répondre, archiver, publier) utilise le projet
//     du fil, jamais le filtre. L'état de chaque projet est gardé à part (`states`, borné) : rien ne se mélange ;
//   - le projet du fil ouvert est le « projet actif » (`S`, `p`) ; les autres projets sont relus plus lentement en arrière-plan ;
//   - le centre montre un fil (⌥⌘1), deux côte à côte (⌥⌘2), une grille de quatre (⌥⌘4) ou Auto (les agents qui travaillent
//     s'ouvrent seuls) : les grilles sont celles de features/workspace.ts, embarquées ici ;
//   - les agents ne se parlent qu'au sein d'UNE consigne : l'agent principal (Moka) et ses sous-agents ; les messages
//     du tableau venus d'autres agents d'un groupe (« Agent 2 ») sont ignorés ici ;
//   - les agents portent des prénoms (`persona`), déterministes : le même sous-agent a toujours le même prénom ;
//   - pas de détail technique (outils, fichiers lus, commandes) : « Vue technique » ouvre l'onglet Claude Code.
// Disposition : à gauche les fils, au centre la discussion et le champ, à droite « En ce moment ». Relecture toutes les
// 2,5 s tant que le Salon est à l'écran (la liste des fils, plus lente, toutes les 30 s ; les autres projets, 10 à 60 s) ; le
// fil est mis à jour bloc par bloc (syncFeed) et le champ n'est jamais redessiné : texte tapé, défilement et blocs dépliés restent en place.
// Styles : css/salon.css (préfixe `sl-`). Tout ce qui vient du Mac passe par `esc()`.
import * as bridge from '../../integrations/remote.ts';
import * as quota from '../../integrations/quota.ts';
import * as usage from '../../integrations/usage.ts';
import { syncFeed, short, FEED_MAX, nameOf, live, working, copyStage, copyAct, answerHTML, modelName, modelOptions, loadLocalModels, EFFORTS, cleanUp, sideMenu, machineOptions, keepMachine, forceQueued } from './sessions.ts';
import * as infra from './infra.ts';
import * as monitor from './monitor.ts';
import * as artifacts from './artifacts.ts';
import type { Artifact } from './artifacts.ts';
import * as pub from './pubcard.ts';
import * as archived from './archive.ts';
import { fold } from '../../lib/fuzzy.ts';
import * as saved from './drafts.ts';
import * as subagents from './subagents.ts';
import * as attach from './attach.ts';
import * as choices from './choices.ts';
import { AUTO, pickFor, label as autoLabel, TIERS, routes, setRoute } from './autopick.ts';
import { exchanges, diffHTML, hasDiff } from './team.ts';
import * as codeblock from '../../ui/codeblock.ts';
import * as flux from './flux.ts';
import * as catface from '../../ui/catface.ts';
import * as projIcons from '../../ui/projicons.ts';
import * as compose from './compose.ts';
import * as voice from '../voice.ts';
import * as design from './design.ts';
import * as office from './office.ts';
import * as play from './office-play.ts';
import * as porter from './porter.ts';
import type { CodeIn } from './codeview.ts';
import * as store from '../../core/store.ts';
import * as model from './model.ts';
import * as noteseal from '../../integrations/noteseal.ts';
import * as ai from '../../integrations/ai.ts';
import { startAgent, reply } from '../workspace.ts';
import * as grid from '../workspace.ts';
import { esc } from '../../lib/markdown.ts';
import { hue, icon, need, rel, toast, target, paintIfChanged, morphIfChanged, modal, popover, menu } from '../../ui/kit.ts';
import type { Block, Session, Action, AgentRun, Queued, Worktree, SubAgent } from './sessions.ts';
import type { BoardMsg } from './team.ts';
import type { Project } from './model.ts';
import { t as tr } from '../../ui/i18n.ts';
import * as grips from '../../ui/grip.ts';

// ---------- Les prénoms ----------
export interface Persona { name: string; role: string; hue: string }
const FIXED: [RegExp, Persona][] = [
  [/^(|principal|agent principal|main|claude|moka|maya)$/, { name: 'Moka', role: 'cheffe d’équipe', hue: 'orange' }],
  [/explor/, { name: 'Filou', role: 'explorateur', hue: 'teal' }],
  [/design|maquett|\bui\b|\bux\b/, { name: 'Mochi', role: 'designer', hue: 'blue' }],
  [/relec|review/, { name: 'Réglisse', role: 'relecteur', hue: 'violet' }],
  [/test|qualite|\bqa\b/, { name: 'Griffe', role: 'testeur', hue: 'pink' }],
  [/integr/, { name: 'Sacha', role: 'intégrateur', hue: 'indigo' }],
  [/redact|writer|documentation/, { name: 'Zoé', role: 'rédacteur', hue: 'amber' }],
];
// Des noms de chats, comme leurs portraits (src/ui/catface.ts).
const NAMES = ['Caramel', 'Noisette', 'Pixel', 'Plume', 'Gribouille', 'Chaussette', 'Praline', 'Biscotte', 'Olive', 'Pompon', 'Sushi', 'Cannelle'];
const HUES = ['blue', 'green', 'amber', 'orange', 'violet', 'pink', 'teal', 'indigo'];
const flat = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
/** Prénom, rôle et couleur d'un agent d'après son nom (agent principal : « principal » ou vide ; sous-agent : son type).
 *  Déterministe : un nom inconnu reçoit toujours le même prénom, par hachage stable du nom. */
export function persona(nom: string): { name: string; role: string; hue: string } {
  const n = flat(nom), known = FIXED.find(([re]) => re.test(n));
  if (known) return { ...known[1] };
  let h = 5381; for (const c of n) h = (Math.imul(h, 33) + (c.codePointAt(0) ?? 0)) >>> 0;
  return { name: NAMES[h % NAMES.length] ?? 'Caramel', role: nom.trim(), hue: HUES[(h >>> 8) % HUES.length] ?? 'blue' };
}
/** Sous-agent sans rôle propre : type vide, « general-purpose », « claude », « fork »… `persona` y verrait l'agent principal
 *  (d'où « Moka a confié une tâche à Moka », puis Moka qui se répondait) : ceux-là sont des renforts, jamais Moka. */
const GENERIC = /^(|claude|general[- ]purpose|general|generaliste|fork|agent|default|principal|agent principal|main|moka|maya)$/;
const generic = (type: string): boolean => GENERIC.test(flat(type));
/** Clé des renforts dans `Crew.byBase` (les autres y sont rangés par prénom de rôle). */
const HELP = '~';
/** Le k-ième renfort du fil : un prénom et une couleur à lui, dans l'ordre des départs. */
const helper = (k: number): Persona => ({ name: NAMES[k % NAMES.length] ?? 'Caramel', role: 'renfort', hue: HUES[(k + 1) % HUES.length] ?? 'blue' });
/** Prénoms choisis à la main, par prénom d'origine (« Moka », « Filou », « Caramel »…), valables dans tous les fils.
 *  Seul l'affichage change : clés de `byBase` et chat (`Who.look`) gardent le prénom d'origine. */
const ALIASES = 'studio.salon.names';
let aliasMap: Record<string, string> | null = null;
function aliases(): Record<string, string> {
  if (!aliasMap) { try { aliasMap = JSON.parse(localStorage.getItem(ALIASES) ?? '{}') as Record<string, string>; } catch { aliasMap = {}; } }
  return aliasMap;
}
const alias = (base: string): string => aliases()[base] || base;
function setAlias(base: string, name: string): void {
  const m = { ...aliases() }; if (name && name !== base) m[base] = name; else delete m[base];
  aliasMap = m; try { localStorage.setItem(ALIASES, JSON.stringify(m)); } catch { /* plein */ }
}

// ---------- État (rattaché à un projet : remis à zéro quand on en monte un autre) ----------
interface Tok { input: number; output: number; cacheRead: number; cacheWrite: number }
interface Detail { actions: Action[]; tokens?: Tok; subagents?: SubAgent[]; live?: boolean; worktree?: string; models?: string[]; files?: string[]; lines?: { add: number; del: number }; message?: string; /** Pages publiées par l'outil Artifact (absent avec une app Mac ancienne). */ artifacts?: Artifact[] }
interface Thread { id: string; pid: string; s: Session; group: 'work' | 'mine' | 'recent'; act: number }
interface Who extends Persona { id: string; base: string; model?: string; me?: boolean; look?: string }
const TICK = 2500, TICK_WORK = 1200, SEEN = 'studio.salon.seen', MORE = 8, TEAM_OFF = 'studio.salon.teamOff';
const ms = (iso?: string): number => Date.parse(iso || '') || 0;
const seen: Record<string, number> = (() => { try { return JSON.parse(localStorage.getItem(SEEN) || '{}') as Record<string, number>; } catch { return {}; } })();
let firstUse = !Object.keys(seen).length;
const keepSeen = (): void => { try { localStorage.setItem(SEEN, JSON.stringify(seen)); } catch { /* plein */ } };

interface State { pid: string; sessions: Session[]; runs: AgentRun[]; queued: Queued[]; trees: Worktree[]; treesRead: boolean; loaded: boolean; detail: Map<string, Detail>; board: Map<string, BoardMsg[]> }
const blank = (pid: string): State => ({ pid, sessions: [], runs: [], queued: [], trees: [], treesRead: false, loaded: false, detail: new Map(), board: new Map() });
let S: State = blank('');
/** Filtre de la liste : '' = tous les projets, sinon l'id d'un projet. Gardé d'une visite à l'autre. */
const SCOPE = 'studio.salon.scope';
let scope: string = (() => { try { return localStorage.getItem(SCOPE) ?? ''; } catch { return ''; } })();
const keepScope = (): void => { try { localStorage.setItem(SCOPE, scope); } catch { /* stockage bloqué */ } };
/** Projets du Salon : ceux qui ont des agents (pas les projets de réseaux sociaux), en nombre borné. */
const STATES_MAX = 24;
const projs = (): Project[] => model.projects().filter(x => x.kind !== 'social').slice(0, STATES_MAX);
/** Pastille d'un projet : sa teinte, sinon une teinte stable tirée de son id. */
const pjColor = (pid: string): string => { const h = model.byId(pid)?.hue; return `var(--c-${h && /^[a-z]+$/.test(h) ? h : hue(pid)})`; };

// ---------- Cache ----------
// Le Salon s'affiche tout de suite avec ce qu'il a lu la dernière fois, puis se met à jour en arrière-plan :
//   - en mémoire, l'état de chaque projet visité reste tel quel (changer d'onglet ou de projet ne relit rien d'avance) ;
//   - sur disque (localStorage, une clé par projet, CACHE_PROJECTS projets au plus), un instantané allégé : la liste
//     des fils, les lancements, les copies et les CACHE_THREADS derniers fils lus, sans les étapes techniques.
// Écrit au plus toutes les 5 s, et quand la fenêtre passe en arrière-plan. Trop gros : on retire des fils jusqu'à passer.
const CACHE = 'studio.salon.cache', CACHE_PROJECTS = 6, CACHE_THREADS = 8, CACHE_BYTES = 1_200_000, CACHE_ACTIONS = 300;
const states = new Map<string, State>();
interface Snap { at: number; sessions: Session[]; runs: AgentRun[]; queued: Queued[]; trees: Worktree[]; detail: [string, Detail][]; board: [string, BoardMsg[]][] }
/** Ce que le cache garde d'un fil : messages, passations et étapes d'outils (une ligne chacune, sans le texte des diffs). */
function slim(d: Detail): Detail {
  const actions = d.actions.slice(-CACHE_ACTIONS).map(a => a.kind.startsWith('tool:') && a.kind !== 'tool:Agent' && a.kind !== 'tool:Task'
    ? { at: a.at, kind: a.kind, text: a.text.slice(0, 400), ...(a.add != null ? { add: a.add } : {}), ...(a.del != null ? { del: a.del } : {}) }
    : { at: a.at, kind: a.kind, text: a.text.slice(0, 20000), ...(a.to ? { to: a.to } : {}), ...(a.body ? { body: a.body.slice(0, 4000) } : {}) });
  return { ...d, actions, subagents: d.subagents?.map(x => ({ ...x, report: x.report?.slice(0, 8000), prompt: x.prompt?.slice(0, 4000) })) };
}
function fromDisk(pid: string): State | null {
  try {
    const o = JSON.parse(localStorage.getItem(`${CACHE}.${pid}`) || 'null') as Snap | null;
    if (!o || !Array.isArray(o.sessions)) return null;
    return { pid, sessions: o.sessions, runs: o.runs ?? [], queued: o.queued ?? [], trees: o.trees ?? [], treesRead: true, loaded: true, detail: new Map(o.detail ?? []), board: new Map(o.board ?? []) };
  } catch { return null; }
}
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function toDisk(): void {
  clearTimeout(saveTimer); saveTimer = undefined;
  const st = S; if (!st.pid || !st.loaded) return;
  const recent = threads().map(t => t.id).filter(id => st.detail.has(id)).slice(0, CACHE_THREADS);
  const wts = new Set(recent.map(id => st.detail.get(id)?.worktree).filter(Boolean));
  for (let n = recent.length; n >= 0; n--) {
    const ids = recent.slice(0, n);
    const snap: Snap = { at: Date.now(), sessions: st.sessions, runs: st.runs, queued: st.queued, trees: st.trees,
      detail: ids.map(id => [id, slim(st.detail.get(id) as Detail)]), board: [...st.board].filter(([w]) => wts.has(w) && ids.some(id => st.detail.get(id)?.worktree === w)) };
    const json = JSON.stringify(snap);
    if (json.length > CACHE_BYTES && n > 0) continue;
    try {
      localStorage.setItem(`${CACHE}.${st.pid}`, json);
      // Les projets les plus récents en dernier ; au-delà de CACHE_PROJECTS, le plus ancien est oublié.
      const list = (JSON.parse(localStorage.getItem(CACHE) || '[]') as string[]).filter(x => x !== st.pid).concat(st.pid);
      for (const old of list.splice(0, Math.max(0, list.length - CACHE_PROJECTS))) localStorage.removeItem(`${CACHE}.${old}`);
      localStorage.setItem(CACHE, JSON.stringify(list));
      return;
    } catch { if (n === 0) return; /* plein : un fil de moins */ }
  }
}
const saveSoon = (): void => { saveTimer ??= setTimeout(toDisk, 5000); };
addEventListener('pagehide', toDisk);
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) toDisk(); });

// ---------- Fil choisi et brouillons (retenus d'une visite à l'autre) ----------
/** Fil choisi, par projet : absent = automatique (celui qui travaille, sinon celui qui t'attend), '' = nouvelle consigne. */
const CHOSEN = 'studio.salon.chosen';
const chosen = new Map<string, string>((() => { try { return Object.entries(JSON.parse(localStorage.getItem(CHOSEN) || '{}') as Record<string, string>); } catch { return []; } })());
function choose(pid: string, id: string): void {
  chosen.set(pid, id); curAll = { pid, id };
  // Un lancement pas encore devenu conversation (`run:`) ne survit pas à l'app : on ne le retient pas.
  if (!id.startsWith('run:')) try { localStorage.setItem(CHOSEN, JSON.stringify(Object.fromEntries(chosen))); localStorage.setItem(CUR_ALL, `${pid}\0${id}`); } catch { /* plein */ }
}
/** Fil ouvert quand le filtre est « Tous » (le fil et son projet), retenu d'une visite à l'autre. */
const CUR_ALL = 'studio.salon.curAll';
let curAll: { pid: string; id: string } | null = (() => { try { const [a = '', b = ''] = (localStorage.getItem(CUR_ALL) ?? '').split('\0'); return a ? { pid: a, id: b } : null; } catch { return null; } })();
/** Retour au choix automatique du fil (celui au travail, sinon le plus récent). */
function unchoose(pid: string): void {
  chosen.delete(pid); if (curAll?.pid === pid) curAll = null;
  try { localStorage.setItem(CHOSEN, JSON.stringify(Object.fromEntries(chosen))); } catch { /* plein */ }
}
/** Brouillon du champ, par fil (`<projet>/<fil>`, fil vide = nouvelle consigne) : dans drafts.ts, comme ceux de Claude Code. */
const DRAFT = 'salon:';
const drafts = {
  get: (key: string): string => saved.draft(DRAFT + key)?.text ?? '',
  mode: (key: string): string => saved.draft(DRAFT + key)?.mode ?? 'edit',
  set: (key: string, text: string): void => { if (key) saved.saveDraft(DRAFT + key, { text, notes: [], mode: root?.querySelector<HTMLSelectElement>('.sl-comp select[name=mode]')?.value === 'read' ? 'read' : 'edit', tests: false }); },
  delete: (key: string): void => saved.dropDraft(DRAFT + key),
};
let root: HTMLElement | null = null, p: Project | null = null, timer: ReturnType<typeof setTimeout> | undefined;
let listing = false, busy = false, refreshing = false, moreOpen = false, shown = '', quotaHooked = false;
/** Filtre et recherche de la liste des fils (gardés d'un projet à l'autre, le temps de la session). */
type Filt = 'all' | 'work' | 'mine' | 'done' | 'codex' | 'arch';
let filt: Filt = 'all', query = '';
/** Dernière lecture de chaque source (ms) : chacune a son rythme, aucune n'attend l'autre. */
let last = { sessions: 0, trees: 0, detail: 0, board: 0 };
const fetching = new Set<string>();
let openTech: (session: string) => void = () => undefined, openNote: (id: string) => void = () => undefined, openSkills: () => void = () => undefined;
/** Colonne de droite (28 nov. 2026, maquette C, « code doit être en dessous de Team ») : trois onglets, Team (l'équipe et sa
 *  consommation), Code (activité et diff de la copie, codeview.ts) et Aperçu (captures et site local, design.ts). La discussion
 *  garde toute la largeur. L'onglet est gardé d'un fil à l'autre et d'une ouverture à l'autre (`COL_TAB`) ; `wide` agrandit la
 *  colonne par-dessus la discussion (clic sur un fichier, bouton de la barre ; Échap referme). */
// Le bureau (scène des chats) n'est plus un onglet : il ouvre l'onglet Team (un ancien choix « office » y retombe).
// « Pages » (`art`) : pages publiées sur claude.ai par l'outil Artifact (artifacts.ts), onglet montré seulement si le fil en a.
type ColTab = 'team' | 'code' | 'look' | 'mon' | 'art';
const asTab = (v: string | null | undefined): ColTab => v === 'code' || v === 'look' || v === 'mon' || v === 'art' ? v : 'team';
/** Pages du fil : celles lues dans son transcript, plus celles des tours lancés depuis Studio (fusion par adresse, récentes d'abord). */
const pagesOf = (t: Thread, d: Detail | undefined): Artifact[] => artifacts.merge(d?.artifacts, stOf(t).runs.filter(r => r.session === t.id || `run:${r.run}` === t.id));
const COL_TAB = 'studio.salon.colTab';
let colTab: ColTab = ((): ColTab => { try { return asTab(localStorage.getItem(COL_TAB)); } catch { return 'team'; } })();
const keepTab = (): void => { try { localStorage.setItem(COL_TAB, colTab); } catch { /* stockage bloqué */ } };
let wide = false;
/** Largeur de la colonne de droite et de la liste des fils (px) : réglées à la poignée, gardées. */
const COL_W = 'studio.salon.colw', SIDE_W = 'studio.salon.sidew', COL_DEF = 360, SIDE_DEF = 248;
const clampCol = (px: number): number => Math.round(Math.min(720, Math.max(300, px)));
const clampSide = (px: number): number => Math.round(Math.min(440, Math.max(180, px)));
/** Fiche ouverte : 'main' (l'agent principal) ou l'id d'un sous-agent ; '' = aucune. */
let prof = '', profAt: { box: DOMRect; side: DOMRect | null } | null = null;

/** Monte l'état du projet : celui gardé en mémoire, sinon l'instantané du disque, sinon rien (première visite). */
function reset(pid: string): void {
  if (S.pid && S.pid !== pid) toDisk();
  S = stFor(pid);
  moreOpen = false; shown = ''; last = { sessions: 0, trees: 0, detail: 0, board: 0 }; prof = '';
}

/** État d'un projet : en mémoire, sinon l'instantané du disque, sinon vide. Les plus récemment servis restent (STATES_MAX au plus). */
function stFor(pid: string): State {
  const st = states.get(pid) ?? fromDisk(pid) ?? blank(pid);
  states.delete(pid); states.set(pid, st);
  for (const k of states.keys()) { if (states.size <= STATES_MAX) break; if (k !== S.pid && k !== pid) states.delete(k); }
  return st;
}
/** L'état du projet d'un fil. */
const stOf = (t: Thread): State => t.pid === S.pid ? S : stFor(t.pid);

// ---------- Lecture ----------
function threads(st: State = S): Thread[] {
  const known = new Set(st.sessions.map(s => s.id));
  // Un agent qui vient d'être lancé : affiché tout de suite d'après son lancement, avant que le Mac ait lu ses journaux.
  const fresh = st.runs.filter(r => !known.has(r.session || `run:${r.run}`) && (live(r) || Date.now() - ms(r.finished || r.started) < 36e5))
    .map((r): Session => ({ id: r.session || `run:${r.run}`, title: r.prompt, firstPrompt: r.prompt, branch: '', worktree: r.worktree, started: r.started, updated: r.finished || r.started, active: r.finished || r.started, live: live(r), models: [], prompts: 1, lastPrompt: r.prompt, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, tools: {}, files: [] }));
  return [...st.sessions, ...fresh].map((s): Thread => {
    const mine = st.runs.filter(r => r.session === s.id || `run:${r.run}` === s.id), last = mine.reduce<AgentRun | undefined>((a, r) => !a || ms(r.started) > ms(a.started) ? r : a, undefined);
    const act = ms(s.active || s.updated), w = s.worktree ? st.trees.find(t => t.name === s.worktree) : undefined;
    // Le dernier mot est une question : le tour est fini pour l'utilisateur, même si le processus met encore une
    // minute à sortir (résultat, nettoyage). On ne la garde pas « au travail », elle est à lui tout de suite.
    const dt = st.detail.get(s.id), tail = dt?.actions[dt.actions.length - 1];
    const asking = !!tail && tail.kind !== 'prompt' && !tail.kind.startsWith('tool:') && asks(tail.text) && !awake(s.id) && !(dt?.subagents ?? []).some(x => x.live);
    const group = asking ? 'mine' : working(s, mine) || awake(s.id) ? 'work' : last?.status === 'error' || (w && copyStage(w) === 'review') || (act > (seen[s.id] ?? 0) && Date.now() - act < 3 * 864e5) ? 'mine' : 'recent';
    return { id: s.id, pid: st.pid, s, group, act };
  }).sort((a, b) => b.act - a.act);
}
function curId(th = threads()): string {
  const c = chosen.get(S.pid);
  // Un fil retenu qui n'existe plus (conversation effacée) : retour au choix automatique.
  if (c !== undefined && (!c || c.startsWith('run:') || !S.loaded || th.some(t => t.id === c))) return c;
  const vis = th.filter(t => t.group === 'work' || !archived.isArchived(S.pid, t.id));
  return (vis.find(t => t.group === 'work') ?? vis.find(t => t.group === 'mine') ?? vis[0])?.id ?? '';
}
async function loadSessions(pid: string): Promise<void> {
  const r = await bridge.call('project', 'sessions', { project: pid }, 20000);
  if (!r.ok) return;
  const st = stFor(pid);
  // Conversations Codex (OpenAI) : à part dans la réponse (`codex`), seul le Salon les montre.
  st.sessions = [...(r.found ? (r.sessions as Session[] | undefined) ?? [] : []), ...((r.codex as Session[] | undefined) ?? [])];
  // Première ouverture : l'existant compte comme lu, sinon « À toi » serait rempli d'anciennes conversations.
  if (firstUse) { for (const x of st.sessions) if (!x.live) seen[x.id] = ms(x.active || x.updated); keepSeen(); firstUse = false; }
  st.loaded = true;
}
async function loadDetail(pid: string, id: string): Promise<void> {
  const d = await bridge.call('project', 'session', { project: pid, session: id }, 20000);
  stFor(pid).detail.set(id, d.ok ? { ...(d as unknown as Partial<Detail>), actions: (d.actions as Action[] | undefined) ?? [] } : { actions: [], message: d.message ?? 'Conversation introuvable.' });
}
async function loadTrees(pid: string): Promise<void> {
  const r = await bridge.call('agent', 'worktrees', { project: pid }, 30000);
  if (r.ok) { const st = stFor(pid); st.trees = (r.worktrees as Worktree[] | undefined) ?? []; st.treesRead = true; }
}
async function loadBoard(pid: string, wt: string): Promise<void> {
  const r = await bridge.call('agent', 'board', { project: pid, worktree: wt }, 10000);
  if (r.ok && Array.isArray(r.messages)) stFor(pid).board.set(wt, r.messages as BoardMsg[]);
}
async function refresh(): Promise<void> {
  if (!root?.isConnected || !p) { stop(); return; }
  if (document.hidden || refreshing) return; // fenêtre cachée ou tour précédent pas fini : on saute, le suivant rattrape tout
  refreshing = true;
  try { focus(); await refreshOnce(p.id); } finally { refreshing = false; }
}
/** Lit une source sans faire attendre les autres ni l'affichage : une seule lecture à la fois par clé, puis le Salon se repeint. */
function inBackground(key: string, load: () => Promise<void>): void {
  if (fetching.has(key)) return;
  fetching.add(key);
  void load().catch(() => undefined).finally(() => { fetching.delete(key); if (root?.isConnected) paint(); });
}
/** Ouvre un fil sans attendre le tour de relecture : sa conversation est lue tout de suite (ou déjà là, par le survol). */
function fetchThread(pid: string, id: string): void {
  if (!id || id.startsWith('run:')) return;
  inBackground(`d:${id}`, () => loadDetail(pid, id));
}
async function refreshOnce(pid: string): Promise<void> {
  const now = Date.now(), id0 = curId(), work0 = threads().find(t => t.id === id0)?.group === 'work';
  // Rien n'attend rien : la liste des fils, les copies et le tableau sont lus à côté, chacun à son rythme ; seuls les
  // lancements et la conversation ouverte (lus ensemble) précèdent l'affichage.
  if (!listing && (now - last.sessions > 30e3 || !S.loaded)) { listing = true; last.sessions = now; void loadSessions(pid).finally(() => { listing = false; if (root?.isConnected) paint(); }); }
  if (now - last.trees > 15e3 || !S.treesRead) { last.trees = now; inBackground(`t:${pid}`, () => loadTrees(pid)); }
  const real = (id: string): boolean => !!id && !id.startsWith('run:');
  const wantDetail = real(id0) && !fetching.has(`d:${id0}`) && (!S.detail.has(id0) || work0 || now < fastUntil || now - last.detail > 10e3);
  if (wantDetail) last.detail = now;
  const [l] = await Promise.all([bridge.call('agent', 'list', { project: pid }, 10000), wantDetail ? loadDetail(pid, id0) : undefined]);
  if (pid !== S.pid || !root?.isConnected) return;
  if (l.ok) { S.runs = (l.runs as AgentRun[] | undefined) ?? []; S.queued = (l.queued as Queued[] | undefined) ?? []; }
  // La consigne qui vient de partir n'avait pas encore de conversation : on la suit dès que le Mac l'a créée.
  const c = chosen.get(pid);
  if (c?.startsWith('run:')) { const r = S.runs.find(x => `run:${x.run}` === c); if (r?.session) { choose(pid, r.session); shown = `${pid}/${r.session}`; fetchThread(pid, r.session); } }
  const id = curId(), wt = real(id) ? S.detail.get(id)?.worktree : undefined;
  if (wt && (!S.board.has(wt) || now - last.board > (work0 ? 2400 : 8e3))) { last.board = now; inBackground(`b:${wt}`, () => loadBoard(pid, wt)); }
  others(now);
  saveSoon();
  paint();
}
/** Arrête la relecture périodique (appelé quand on quitte l'onglet ; elle s'arrête aussi seule si le Salon n'est plus à l'écran). */
export function stop(): void { stopTimers(); grid.stop(); gridKey = ''; play.close(true); playGet = null; officeOff?.(); officeOff = null; }
function stopTimers(): void { clearTimeout(timer); timer = undefined; clearTimeout(fastTimer); fastTimer = undefined; if (techTimer !== undefined) { clearInterval(techTimer); techTimer = undefined; } if (saveTimer) toDisk(); }
/** Relecture en boucle : plus serrée quand le fil ouvert travaille (ses messages arrivent en une seconde). */
function start(): void {
  stopTimers(); last = { sessions: 0, trees: 0, detail: 0, board: 0 };
  const loop = (): void => {
    if (!root?.isConnected || !p) { stop(); return; }
    void refresh();
    const id = curId(), work = !!id && threads().some(t => t.id === id && t.group === 'work');
    timer = setTimeout(loop, work ? TICK_WORK : TICK);
  };
  loop();
}

// ---------- Les autres projets (filtre « Tous ») ----------
/** Projets qui ne sont pas à l'écran : lus plus lentement (`agent list` ~10 s, fils ~45 s, copies ~60 s), trois appels au plus en même temps. */
const SLOW = { list: 10e3, sessions: 45e3, trees: 60e3 }, FLIGHT = 3;
const slowAt = new Map<string, { list: number; sessions: number; trees: number }>();
let flight = 0;
async function loadRuns(pid: string): Promise<void> {
  const l = await bridge.call('agent', 'list', { project: pid }, 10000);
  if (l.ok) { const st = stFor(pid); st.runs = (l.runs as AgentRun[] | undefined) ?? []; st.queued = (l.queued as Queued[] | undefined) ?? []; }
}
function others(now: number): void {
  if (scope) return;
  for (const pr of projs()) {
    if (pr.id === S.pid) continue;
    const st = stFor(pr.id), at = slowAt.get(pr.id) ?? { list: 0, sessions: 0, trees: 0 }; slowAt.set(pr.id, at);
    const run = (k: 'list' | 'sessions' | 'trees', load: () => Promise<void>): void => {
      if (flight >= FLIGHT) return;
      at[k] = now; flight++;
      void load().catch(() => undefined).finally(() => { flight--; if (root?.isConnected) paint(); });
    };
    if (now - at.sessions > SLOW.sessions || !st.loaded && now - at.sessions > 5e3) run('sessions', () => loadSessions(pr.id));
    if (now - at.list > SLOW.list) run('list', () => loadRuns(pr.id));
    if (st.loaded && (now - at.trees > SLOW.trees || !st.treesRead && now - at.trees > 5e3)) run('trees', () => loadTrees(pr.id));
  }
}

// ---------- Fil ouvert, projet actif, filtre ----------
/** Fils de la liste : ceux du projet filtré, ou ceux de tous les projets, du plus récent au plus ancien. */
function byPid(list: Thread[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const t of list) m.set(t.pid, [...m.get(t.pid) ?? [], t.id]);
  return m;
}
function listThreads(): Thread[] {
  if (scope) return threads();
  return projs().flatMap(pr => threads(pr.id === S.pid ? S : stFor(pr.id))).sort((a, b) => b.act - a.act);
}
/** Le projet du fil ouvert devient le projet actif (`S`, `p`) : tout le reste du Salon travaille sur lui, sans rien savoir du filtre. */
function activate(pid: string): void {
  const proj = model.byId(pid);
  if (!root || !proj || (S.pid === pid && p?.id === pid)) return;
  const ta = root.querySelector<HTMLTextAreaElement>('.sl-comp textarea');
  if (ta && shown) drafts.set(shown, ta.value); // le brouillon du fil quitté est gardé avant que `reset` oublie sa clé
  reset(pid); p = proj;
  if (bridge.local() && !infra.knownServers(pid).length) void infra.list(proj).then(() => { if (root?.isConnected && p === proj) paint(); }).catch(() => undefined);
}
/** Règle le fil ouvert et le projet actif d'après le filtre : un projet filtré est actif ; avec « Tous », c'est le projet du fil retenu
 *  (sinon, au choix automatique : celui qui travaille, puis celui qui attend une réponse, puis le plus récent). */
function focus(): void {
  if (!root) return;
  if (scope && !model.byId(scope)) { scope = ''; keepScope(); }
  if (scope) { if (S.pid !== scope) activate(scope); return; }
  const all = listThreads();
  const c = curAll;
  if (c && c.id && !c.id.startsWith('run:') && !all.some(t => t.pid === c.pid && t.id === c.id) && stFor(c.pid).loaded) curAll = null;
  if (!curAll || !model.byId(curAll.pid)) {
    const vis = all.filter(t => t.group === 'work' || !archived.isArchived(t.pid, t.id));
    const hit = vis.find(t => t.group === 'work') ?? vis.find(t => t.group === 'mine') ?? vis[0];
    curAll = hit ? { pid: hit.pid, id: hit.id } : null; // en mémoire seulement : persisté au premier clic
  }
  if (!curAll) return;
  if (S.pid !== curAll.pid) activate(curAll.pid);
  chosen.set(curAll.pid, curAll.id);
}
/** Ouvre un fil (`id` vide = nouvelle consigne) de son projet : le projet du fil devient actif, quel que soit le filtre. */
function select(pid: string, id: string): void {
  root?.classList.remove('sl-threads');
  choose(pid, id);
  if (S.pid !== pid) activate(pid);
  paint(); fetchThread(pid, id); void refresh();
  if (id && !id.startsWith('run:') && mode !== '1') grid.show(pid, id);
}
/** Filtre posé depuis le Salon (puces, ⌥1…9) : un projet, ou '' pour tous. */
function setScopeLive(x: string): void {
  if (x === scope) return;
  scope = x; keepScope(); moreOpen = false; paint(); void refresh();
}
/** Filtre posé de l'extérieur (barre latérale, palette) avant d'ouvrir le Salon. */
export function setScope(x: string): void { scope = x && model.byId(x) ? x : ''; keepScope(); if (root?.isConnected) { paint(); void refresh(); } }
/** Ouvre le Salon sur tous les projets, dans le mode donné (⇧⌘A et la palette : la grille de quatre). */
export function openAll(m: Mode = '4'): void {
  scope = ''; keepScope(); setMode(m, false);
  const pid = p?.id ?? (() => { try { return localStorage.getItem('studio.salon.last') ?? ''; } catch { return ''; } })();
  const to = model.byId(pid)?.id ?? projs()[0]?.id ?? '';
  if (root?.isConnected) { paint(); void refresh(); } else void go(to, 'salon');
}
/** Fil ouvert (projet et fil) : la barre latérale s'en sert pour marquer la ligne choisie. */
/** Projet sur lequel le Salon est filtré ('' = tous) : le rail y ramène tel qu'on l'a laissé. */
export const scopeOf = (): string => scope;
export const current = (): { pid: string; id: string; all: boolean } => ({ pid: S.pid, id: curId(), all: !scope });
/** Mode du centre : un fil, deux côte à côte, quatre en grille, ou Auto (les agents qui travaillent ouvrent leur vue). */
export type Mode = '1' | '2' | '4' | 'auto';
const MODE = 'studio.salon.mode';
let mode: Mode = ((): Mode => { try { const v = localStorage.getItem(MODE); return v === '2' || v === '4' || v === 'auto' ? v : '1'; } catch { return '1'; } })();
let gridKey = '';
const MODES: [Mode, string, string][] = [['1', 'Un fil', 'Un fil (⌥⌘1)'], ['2', 'Côte à côte', 'Côte à côte (⌥⌘2)'], ['4', 'Grille', 'Grille de quatre (⌥⌘4)'], ['auto', 'Auto', 'Ouvre d’office les agents qui travaillent']];
/** Un seul bouton « Affichage » dans la barre (les modes et la vue technique sont dans son menu, `viewMenu`). Hors mode « un fil », il en montre le nom. */
const modesHTML = (): string => `<button type="button" class="btn btn-ghost sl-viewbtn" data-sl="view" aria-haspopup="menu" title="Affichage : un fil, côte à côte, grille, vue technique" aria-label="Affichage">${icon('split')}${mode === '1' ? '' : `<span>${esc(MODES.find(x => x[0] === mode)?.[1] ?? '')}</span>`}</button>`;
/** Fil dont la vue technique est proposée dans le menu « Affichage » (posé par `paint` ; vide pour un nouveau fil, un lancement ou Codex). */
let techId = '';
function viewMenu(at: Element): void {
  menu(at, [{ label: 'Affichage' }, ...MODES.map(([k, , t]) => ({ label: k === 'auto' ? 'Auto (agents au travail)' : t, checked: k === mode, run: () => setMode(k) })),
    ...(techId ? ['-' as const, { label: 'Vue technique : les étapes, une par une', icon: 'terminal', run: () => openTech(techId) }] : [])]);
}
function setMode(m: Mode, repaint = true): void {
  mode = m; try { localStorage.setItem(MODE, m); } catch { /* stockage bloqué */ }
  if (repaint && root?.isConnected) paint();
}
/** Pose la grille embarquée (features/workspace.ts) quand le mode n'est pas « un fil » ; la retire sinon. */
function syncMode(): void {
  if (!root) return;
  const multi = mode !== '1', box = root.querySelector<HTMLElement>('[data-sl-gridbox]');
  root.classList.toggle('sl-multi', multi);
  for (const b of root.querySelectorAll<HTMLElement>('[data-sl-modes]')) paintIfChanged(b, modesHTML());
  if (!box) return;
  if (!multi) { if (gridKey) { grid.stop(); box.replaceChildren(); gridKey = ''; } return; }
  if (gridKey !== mode) { gridKey = mode; grid.mount(box, { layout: mode === '2' ? 2 : 4, auto: mode === 'auto' }); }
}
/** « Nouveau fil » : le projet se choisit au clavier (1…9, Entrée). Filtré sur un projet, c'est lui, sans question. */
function newThread(anchor?: Element | null): void {
  const to = (pid: string): void => {
    if (mode !== '1') setMode('1', false);
    select(pid, ''); if (root) need('.sl-comp textarea', root).focus();
  };
  if (scope) { to(scope); return; }
  const ps = projs(); if (!ps.length) return;
  if (ps.length === 1) { to(ps[0]?.id ?? ''); return; }
  const dflt = (() => { try { return localStorage.getItem('studio.salon.last') ?? ''; } catch { return ''; } })() || p?.id || '';
  const at = anchor ?? root;
  if (!at) return;
  menu(at, [{ label: 'Nouveau fil dans…' }, ...ps.slice(0, 9).map((x, i) => ({ label: x.name, hint: String(i + 1), checked: x.id === dflt, run: () => to(x.id) }))]);
  const onKey = (e: KeyboardEvent): void => {
    if (!document.querySelector('.menu-backdrop')) { document.removeEventListener('keydown', onKey, true); return; }
    const k = Number(e.key), hit = ps[k - 1];
    if (k >= 1 && k <= 9 && hit && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); document.removeEventListener('keydown', onKey, true); document.querySelector<HTMLElement>('.menu-backdrop')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); to(hit.id); }
  };
  document.addEventListener('keydown', onKey, true);
}

// ---------- Les gens du fil ----------
/** Famille du modèle en un mot : « opus », « sonnet », « haiku » ; sinon le nom court. */
const family = (m: string | undefined): string => m ? (/(opus|sonnet|haiku)/i.exec(m)?.[1]?.toLowerCase() ?? modelName(m)) : '';
interface Crew { main: Who; me: Who; subs: Map<string, Who>; byBase: Map<string, string[]>; raw: SubAgent[] }
function crewOf(subs: SubAgent[], models: string[], codex = false): Crew {
  // Un fil Codex n'a pas d'équipe Studio : l'agent s'appelle Codex et garde le nom de son modèle (gpt-5-codex…).
  const main: Who = codex ? { ...persona('principal'), name: 'Codex', role: 'OpenAI', id: 'main', base: 'Codex', model: models[models.length - 1] ?? '' }
    : { ...persona('principal'), name: alias('Moka'), look: 'Moka', id: 'main', base: 'Moka', model: family(models[models.length - 1]) };
  const me: Who = { name: 'Toi', role: '', hue: 'gray', id: '', base: 'Toi', me: true };
  const by = new Map<string, Who>(), count = new Map<string, number>(), byBase = new Map<string, string[]>();
  // Plusieurs agents du même rôle : « Filou », « Filou 2 », dans l'ordre où ils sont partis.
  count.set(main.name, 1); // personne d'autre ne s'appelle comme l'agent principal
  for (const s of [...subs].sort((a, b) => ms(a.started) - ms(b.started))) {
    const g = generic(s.type), key = g ? HELP : persona(s.type).name, ps = g ? helper(byBase.get(HELP)?.length ?? 0) : persona(s.type), n = (count.get(ps.name) ?? 0) + 1;
    count.set(ps.name, n); byBase.set(key, [...(byBase.get(key) ?? []), s.id]);
    by.set(s.id, { ...ps, name: n > 1 ? `${alias(ps.name)} ${n}` : alias(ps.name), look: n > 1 ? `${ps.name} ${n}` : ps.name, id: s.id, base: ps.name });
  }
  return { main, me, subs: by, byBase, raw: subs };
}
const initials = (w: Who): string => w.me ? 'T' : w.name.replace(/\s+/g, '').slice(0, 2).replace(/^./, c => c.toUpperCase());
/** Pastille d'un agent ; celle d'un agent du fil ouvre sa fiche (`data-sl="who"`). */
/** Le chat d'un agent (même prénom = même chat), dans l'humeur donnée ; moi, je garde mon initiale. */
const cat = (w: Who, mood: catface.Mood = 'idle', look = false): string => w.me ? esc(initials(w)) : catface.face(w.look ?? w.name, mood, { look });
/** Rond d'un agent sans geste (pile de l'en-tête, panneau, passations). `cls` : `mini`, `big`, `cf-live` (le chat bouge en boucle). */
const face = (w: Who, mood: catface.Mood = 'idle', cls = ''): string => `<i class="sl-av${cls ? ` ${cls}` : ''}" style="--c:var(--c-${w.hue})" aria-hidden="true">${cat(w, mood, cls.includes('big'))}</i>`;
const avatar = (w: Who, big = false, mood: catface.Mood = 'idle', live = false): string => w.id && !w.me
  ? `<button type="button" class="sl-av${big ? ' big' : ''}${live ? ' cf-live' : ''}" style="--c:var(--c-${w.hue})" data-sl="who" data-who="${esc(w.id)}" title="Voir la fiche de ${esc(w.name)}" aria-label="Fiche de ${esc(w.name)}">${cat(w, mood, big)}</button>`
  : face(w, mood, `${big ? 'big' : ''}${live ? ' cf-live' : ''}`.trim());
/** Prénom cliquable (ouvre la fiche), sinon en gras. */
const nameBtn = (w: Who, cls = ''): string => w.id && !w.me
  ? `<button type="button" class="sl-who${cls ? ` ${cls}` : ''}" style="--c:var(--c-${w.hue})" data-sl="who" data-who="${esc(w.id)}">${esc(w.name)}</button>`
  : `<b${cls ? ` class="${cls}"` : ''}>${esc(w.name)}</b>`;
const hm = (at: number): string => {
  const d = new Date(at), today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString('fr-FR', today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const oneLine = (s: string, n = 90): string => { const t = s.replace(/[#>*`_]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
/** Le dernier paragraphe de l'agent contient une question : il attend une réponse. */
const asks = (t: string): boolean => {
  const q = choices.parse(t); // des questions à choix (blocs studio-question) valent une question
  return q.questions.length > 0 || (q.text.trim().split(/\n{2,}/).pop() ?? '').includes('?');
};
const TESTS = /\b(npm (run )?test|npm run (typecheck|e2e)|vitest|jest|pytest|go test|cargo test|swift test|xcodebuild test|phpunit|rspec)\b/;
const VERB: Record<string, string> = { Read: 'lit', Grep: 'cherche dans', Glob: 'cherche', Edit: 'modifie', MultiEdit: 'modifie', Write: 'écrit', NotebookEdit: 'modifie', Bash: 'lance une commande', Agent: 'confie une tâche', Task: 'confie une tâche', WebSearch: 'cherche sur le web', WebFetch: 'lit une page' };
/** Ce que fait un agent, en clair : « lit app.ts » (jamais la commande ni le chemin complet). */
function doing(kind: string, text: string): string {
  const k = kind.replace(/^tool:/, ''), v = VERB[k]; if (!v) return '';
  return /^(Read|Edit|MultiEdit|Write|NotebookEdit)$/.test(k) ? `${v} ${text.split('/').pop()?.trim() ?? ''}`.trim() : v;
}

// ---------- Le fil de discussion ----------
const mention = (w: Who): string => w.id && !w.me
  ? `<button type="button" class="sl-to" style="--c:var(--c-${w.hue})" data-sl="who" data-who="${esc(w.id)}">@${esc(w.name)}</button>`
  : `<span class="sl-to" style="--c:var(--c-${w.hue})">@${esc(w.name)}</span>`;
/** Insère la mention au début du premier paragraphe d'un message rendu. */
const withTo = (html: string, to: Who | null): string => !to ? html : /<p[\s>]/.test(html) ? html.replace(/<p(\s[^>]*)?>/, m => `${m}${mention(to)} `) : `<p>${mention(to)}</p>${html}`;
/** Texte brut comparable : casse et espaces normalisés. */
const norm = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase();
/** Gestes d'un message, montrés au survol ou au focus : copier, citer dans le champ, garder en note du projet (agents seulement). */
const actsHTML = (me: boolean): string => `<span class="sl-acts" role="toolbar" aria-label="Actions du message"><button type="button" data-sl="copy" title="Copier" aria-label="Copier le message">${icon('copy')}</button><button type="button" data-sl="quote" title="Citer dans ma réponse" aria-label="Citer dans ma réponse">${icon('share')}</button>${me ? '' : `<button type="button" data-sl="keep" title="Garder en note du projet" aria-label="Garder en note du projet">${icon('notes')}</button>`}</span>`;
/** `act` : bouton posé dans l'en-tête, après l'heure (« Forcer » d'un message en file). */
function msgHTML(w: Who, at: number, body: string, o: { cls?: string; tag?: string; mood?: catface.Mood; act?: string } = {}): string {
  return `<article class="sl-msg${w.me ? ' me' : ''}${o.cls ? ` ${o.cls}` : ''}">${avatar(w, false, o.mood)}<div class="sl-bd">${o.cls === 'sending' ? '' : actsHTML(!!w.me)}<header>${nameBtn(w)}${w.role ? `<span class="sl-role">${esc(w.role)}</span>` : ''}${w.model ? `<em class="sl-model" title="Modèle">${esc(w.model)}</em>` : ''}${o.tag ? `<em class="sl-tag">${o.tag}</em>` : ''}<time>${esc(at ? hm(at) : '')}</time>${o.act ?? ''}</header>${body}</div></article>`;
}
const noteHTML = (html: string, at: number, brief = ''): string => brief
  ? `<details class="sl-note"><summary><span>${html}</span><time>${esc(hm(at))}</time>${icon('chevron')}</summary><div class="sl-brief">${esc(brief)}</div></details>`
  : `<p class="sl-note"><span>${html}</span><time>${esc(hm(at))}</time></p>`;
/** Mon message : texte brut, et ses ```blocs``` rendus en blocs de code (copiables). */
const plain = (t: string): string => {
  const parts = codeblock.split(t);
  return parts ? `<div class="sl-plain sl-mine">${parts.map(x => x.code ? codeblock.html(x.lang, x.text) : `<span>${esc(x.text)}</span>`).join('')}</div>` : `<p class="sl-plain">${esc(t)}</p>`;
};

// ---------- Étapes de l'agent (outils), comme dans Claude Code : une ligne par étape, le diff d'une écriture dessous ----------
const STEP: Record<string, string> = { Read: 'Lu', Grep: 'Cherché', Glob: 'Cherché', Bash: 'Lancé', Edit: 'Modifié', MultiEdit: 'Modifié', NotebookEdit: 'Modifié', Write: 'Fichier écrit', WebSearch: 'Cherché sur le web', WebFetch: 'Page lue', TodoWrite: 'Plan mis à jour' };
/** Au-delà, le groupe d'étapes se replie sous son résumé. */
const STEPS_OPEN = 4;
const brief = (t: string, n: number): string => { const one = t.replace(/\s*\n\s*/g, ' ⏎ ').trim(); return one.length > n ? `${one.slice(0, n - 1)}…` : one; };
function actHTML(a: Action): string {
  const k = a.kind.slice(5), file = FILE_TOOL.test(k);
  if (hasDiff(a)) return `<li class="sl-tool sl-tool-diff">${diffHTML(a, short(a.file ?? '', null)).replace('<details class="tm-diff" open>', '<details class="tm-diff">')}</li>`; // replié dans le fil : la ligne suffit, le diff est à un clic
  const text = file ? short(a.text, null) : k === 'Bash' ? noCd(a.text) : a.text, n = file && (a.add != null || a.del != null) ? `<span class="tm-n"><b class="tm-add">+${esc(String(a.add ?? 0))}</b><b class="tm-del">−${esc(String(a.del ?? 0))}</b></span>` : '';
  return `<li class="sl-tool" data-copy="${esc(a.text)}"><b>${esc(STEP[k] ?? k)}</b>${text.trim() ? `<code title="${esc(a.text.slice(0, 600))}">${esc(brief(text, 140))}</code>` : ''}${n}${a.text.trim() ? codeblock.copyBtn() : ''}</li>`;
}
function stepsHTML(g: Action[]): string {
  const rows = `<ul>${g.map(actHTML).join('')}</ul>`;
  if (g.length <= STEPS_OPEN) return `<div class="sl-tools">${rows}</div>`;
  const files = [...new Set(g.filter(a => FILE_TOOL.test(a.kind.slice(5))).map(a => (a.file ?? a.text).split('/').pop() ?? '').filter(Boolean))];
  const gist = files.length ? `${files.slice(0, 3).join(', ')}${files.length > 3 ? ` +${files.length - 3}` : ''}` : brief(g[0]?.text ?? '', 60);
  return `<details class="sl-tools"><summary>${icon('chevron')}<strong>${g.length} étapes</strong><span data-no-i18n>${esc(gist)}</span></summary>${rows}</details>`;
}
/** Markdown d'un paragraphe, gardé en mémoire : le fil est recalculé à chaque relecture (toutes les secondes quand
 *  l'équipe travaille), le texte déjà rendu ne l'est pas une seconde fois. */
const rendered = new Map<string, string>();
function rich(t: string): string {
  let h = rendered.get(t);
  if (h === undefined) { h = answerHTML(t); if (rendered.size > 1500) rendered.clear(); rendered.set(t, h); }
  return h;
}
const md = (t: string): string => `<div class="md">${rich(t)}</div>`;

// ---------- Parler comme dans une discussion ----------
/** Paragraphes d'un message (un bloc de code reste entier ; un titre et une liste restent avec ce qui les suit). */
function chunks(t: string): string[] {
  const out: string[] = []; let cur = '', fence = false;
  for (const line of t.replace(/\r/g, '').split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence;
    if (!fence && !line.trim()) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += (cur ? '\n' : '') + line;
  }
  if (cur.trim()) out.push(cur.trim());
  const merged: string[] = [];
  for (const c of out) {
    const prev = merged[merged.length - 1];
    if (prev !== undefined && (/^#{1,6}\s/.test(prev) && !prev.includes('\n') || /^\s*([-*•]|\d+[.)])\s/.test(c) && /^\s*([-*•]|\d+[.)])\s/m.test(prev))) merged[merged.length - 1] = `${prev}\n\n${c}`;
    else merged.push(c);
  }
  return merged;
}
const SHORT = 480, LEAD = 320;
const bubble = (x: string, i: number): string => `<div class="sl-bub md" style="--i:${i}">${rich(x)}</div>`;
/** Un message d'agent en bulles courtes, une par paragraphe. Un pavé ne montre que son début (et sa question finale,
 *  s'il en pose une) : le reste se déplie sous « Lire la suite ». */
function talk(t: string, reply = ''): string {
  const q = choices.parse(t), { text, shots } = captures(q.text), pics = shots.length ? `<div class="sl-shots">${attach.galleryHTML(shots)}</div>` : '';
  return bubbles(text) + choices.html(q.questions, reply) + pics;
}
/** Captures d'écran citées par un agent (`![légende](/…/.git/studio-images/…)`, voir `AgentImages.captureNote` côté Mac) :
 *  retirées du texte et montrées en vignettes sous le message, toujours visibles (jamais sous « Lire la suite »). */
const SHOT_RE = /!\[[^\]\n]*\]\(<?(\/[^)\s>]*\/\.git\/studio-images\/[^)\s>]+\.(?:png|jpe?g|webp|gif))>?\)/gi;
function captures(t: string): { text: string; shots: string[] } {
  if (!t.includes('studio-images/')) return { text: t, shots: [] };
  const shots: string[] = [];
  const text = t.replace(SHOT_RE, (_m, path: string) => { if (!shots.includes(path) && shots.length < 12) shots.push(path); return ''; });
  return { text: text.replace(/\n{3,}/g, '\n\n'), shots };
}
function bubbles(t: string): string {
  const c = chunks(t); if (!c.length) return '';
  if (c.reduce((n, x) => n + x.length, 0) <= SHORT && c.length <= 4) return c.map(bubble).join('');
  const head: string[] = []; let n = 0;
  for (const x of c) { if (head.length && (n + x.length > LEAD || head.length >= 2)) break; head.push(x); n += x.length; }
  const rest = c.slice(head.length), last = rest[rest.length - 1];
  const tail = rest.length > 1 && last && last.length < 400 && asks(last) ? [rest.pop() as string] : [];
  const words = rest.join(' ').split(/\s+/).length;
  return head.map(bubble).join('')
    + (rest.length ? `<details class="sl-fold sl-rest"><summary>Lire la suite · ${words} mots${icon('chevron')}</summary>${rest.map(bubble).join('')}</details>` : '')
    + tail.map((x, i) => bubble(x, head.length + i)).join('');
}
/** Messages envoyés d'ici, montrés tout de suite, jusqu'à ce que le Mac les ait dans la conversation (ou 3 min). */
const pend = new Map<string, { text: string; at: number; sent?: boolean; pics?: number }[]>();
/** Nouveau fil en cours de création : la consigne et « Moka écrit… » s'affichent avant que le Mac ait répondu. */
let opening: { pid: string; text: string; at: number; pics?: number } | null = null;
/** Envoi récent par fil : l'agent paraît au travail dès l'envoi, sans attendre que le Mac le dise (45 s au plus). */
const woke = new Map<string, number>();
function awake(id: string): boolean {
  const at = woke.get(id); if (!at) return false;
  // L'agent a déjà répondu après l'envoi, ou rien n'est venu à temps : l'état du Mac reprend la main.
  if (Date.now() - at > 45e3 || (S.detail.get(id)?.actions ?? []).some(a => a.kind !== 'prompt' && ms(a.at) > at + 1000)) { woke.delete(id); return false; }
  return true;
}
/** Juste après un envoi, le fil est relu toutes les 0,9 s pendant 20 s (au lieu de 2,5 s) : la réponse apparaît dès qu'elle existe. */
let fastUntil = 0, fastTimer: ReturnType<typeof setTimeout> | undefined;
function hurry(): void {
  fastUntil = Date.now() + 20e3; if (fastTimer) return;
  const go = (): void => { fastTimer = undefined; if (Date.now() > fastUntil || !root?.isConnected) return; void refresh(); fastTimer = setTimeout(go, 900); };
  fastTimer = setTimeout(go, 400);
}
const PEND_TTL = 3 * 6e4;

/** Membre du fil d'après un nom du tableau (« Agent 2 · explorateur », « explorateur ») : jamais un agent d'un autre groupe. */
function crewMember(crew: Crew, name: string): Who | null {
  const n = name.replace(/^Agent \d+ · /, '').trim();
  if (/^Agent \d+$/.test(n) || !n) return null;
  // Par son rôle, sinon par son fichier du tableau (« schemas.md »), que la consigne reçue de l'agent principal nomme.
  const id = (generic(n) ? undefined : crew.byBase.get(persona(n).name)?.[0])
    ?? crew.raw.find(s => flat(s.prompt ?? '').includes(`${flat(n)}.md`))?.id;
  return id ? crew.subs.get(id) ?? null : null;
}

interface Item { at: number; key: string; html: string; who: string }
/** Empreinte courte d'un texte (djb2) : clé stable d'un message. */
const hashOf = (t: string): string => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 + t.charCodeAt(i)) >>> 0; return h.toString(36); };
/** Tout ce qui se dit dans le fil, du plus ancien au plus récent ; `ask` : la dernière chose écrite est une réponse de l'agent qui pose une question. */
function itemsOf(d: Detail, crew: Crew, board: BoardMsg[]): { items: Item[]; ask: boolean } {
  const out: Item[] = [], seq = new Map<string, number>(), nth = new Map<string, number>();
  const add = (at: number, k: string, html: string, who = '', id = String(at)): void => { const key = `${k}|${id}`, n = seq.get(key) ?? 0; seq.set(key, n + 1); out.push({ at, key: n ? `${key}|${n}` : key, html, who }); };
  let lastText = -1, steps: Action[] = [];
  const spoken: string[] = [];
  // Étapes d'outils consécutives : un seul bloc, posé avant ce qui les suit (clé = première étape, stable quand le groupe grandit).
  const flush = (): void => { const f = steps[0]; if (f) add(ms(f.at), 'steps', stepsHTML(steps)); steps = []; };
  if (d.actions.length >= FEED_MAX) add(ms(d.actions[0]?.at ?? '') - 1, 'cut', '<p class="sl-note"><span>Début du fil masqué : seules les dernières étapes sont affichées</span></p>');
  d.actions.forEach((a, i) => {
    const at = ms(a.at);
    if (a.kind.startsWith('tool:') && a.kind !== 'tool:Agent' && a.kind !== 'tool:Task') { steps.push(a); return; }
    flush();
    if (a.kind === 'prompt') { const u = porter.unwrap(a.text); add(at, 'me', msgHTML(crew.me, at, plain(u.text) + attach.galleryHTML(a.images), u.forced ? { tag: 'forcé' } : {}), 'me'); return; }
    if (a.kind === 'compact') { add(at, 'compact', noteHTML('Contexte plein : conversation résumée', at)); return; }
    if (a.kind === 'loop') { add(at, 'loop', noteHTML(esc(a.text), at)); return; } // garde-fou de boucle (Agents.swift, AgentLoop)
    if (a.kind === 'tool:Agent' || a.kind === 'tool:Task') {
      // Passation : « Moka a confié … à Filou » ; la consigne complète se déplie. Le n-ième envoi d'un rôle est le n-ième agent de ce rôle.
      if (!a.body && !a.to) return;
      const g = generic(a.to || ''), key = g ? HELP : persona(a.to || '').name, k = nth.get(key) ?? 0; nth.set(key, k + 1);
      const ps = g ? helper(k) : persona(a.to || '');
      const w = crew.subs.get(crew.byBase.get(key)?.[k] ?? '') ?? { ...ps, name: alias(ps.name), look: ps.name, id: '', base: ps.name };
      const what = a.text ? ` « ${esc(oneLine(a.text, 70))} »` : ' une tâche';
      add(at, 'delegate', noteHTML(`${face(crew.main, 'idle', 'mini')}${nameBtn(crew.main)} a confié${what} à ${face(w, 'idle', 'mini')}${nameBtn(w, 'sl-nm')}`, at, a.body ?? ''));
      return;
    }
    lastText = i; spoken.push(norm(a.text));
    // Le message suivant de l'utilisateur : la réponse à ses questions à choix, marquée d'un ✓.
    const next = a.text.includes('```studio-question') ? d.actions.slice(i + 1).find(x => x.kind === 'prompt') : undefined;
    add(at, 'ai', msgHTML(crew.main, at, talk(a.text, next ? porter.unwrap(next.text).text : ''), { cls: 'ai' }), 'main');
  });
  flush();
  // Comptes rendus des sous-agents : un message de leur part à l'agent principal, replié s'il est long.
  for (const s of d.subagents ?? []) {
    const w = crew.subs.get(s.id); if (s.live || !s.report || !w) continue;
    spoken.push(norm(s.report));
    const at = ms(s.updated), long = s.report.length > 378 || s.report.split('\n').length > 8;
    add(at, 'report', msgHTML(w, at, long
      ? `<div class="sl-bub"><p class="sl-gist">${mention(crew.main)} ${esc(oneLine(s.report, 162))}</p></div><details class="sl-fold"><summary>Lire le compte rendu${icon('chevron')}</summary>${md(s.report)}</details>`
      : withTo(talk(s.report), crew.main), { mood: 'done' }), s.id, s.id); // clé : le sous-agent, pas sa date (qui peut bouger)
  }
  // Tableau d'équipe : seulement l'utilisateur, l'agent principal et les sous-agents de CE fil.
  for (const e of exchanges([], [], board)) {
    const w = e.from === 'Toi' ? crew.me : e.from === 'principal' ? crew.main : crewMember(crew, e.from);
    if (!w || !e.text.trim() || (norm(e.text).length > 0 && spoken.some(x => x.includes(norm(e.text).slice(0, 60))))) continue; // déjà dit (compte rendu, message)
    const dest = e.to === 'principal' ? crew.main : e.to && e.to !== 'Toi' ? crewMember(crew, e.to) : null, to = dest && dest.id !== w.id ? dest : null;
    // Clé tirée de l'auteur et du texte, pas de l'heure : celle-ci dépend de la date du fichier (lignes sans « [HH:MM] »),
    // qui bouge à chaque écriture d'un sous-agent ; une clé nouvelle rejouerait l'entrée du message.
    add(e.at, 'board', msgHTML(w, e.at, w.me ? plain(e.text) : withTo(talk(e.text), to)), w.me ? 'me' : w.id, `${e.from}|${hashOf(e.text)}`);
  }
  out.sort((a, b) => a.at - b.at);
  // Plusieurs messages de suite du même agent : un seul en-tête, comme dans une messagerie.
  out.forEach((x, i) => { const prev = out[i - 1]; if (prev && x.who && prev.who === x.who && x.at - prev.at < 5 * 6e4) x.html = x.html.replace('class="sl-msg', 'class="sl-msg cont'); });
  return { items: out, ask: lastText >= 0 && lastText === d.actions.length - 1 && asks(d.actions[lastText]?.text ?? '') };
}

/** PR précédentes de la copie (publiées depuis ce fil, branches livrées lues sur le Mac) : une ligne repliée, pas une carte. */
function prsHTML(w: Worktree): string {
  const seen = new Set<string>([w.branch]);
  const rows: string[] = [];
  for (const x of pub.past(p?.id ?? '', w.name)) {
    if (seen.has(x.branch)) continue; seen.add(x.branch);
    const h = w.history?.find(y => y.branch === x.branch);
    rows.push(`<p><b>${esc(x.title)}</b> <code>${esc(x.branch)}</code> · ${h?.merged ? 'fusionnée' : 'en attente de fusion'}${x.links.map(l => ` · <a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('')}</p>`);
  }
  for (const h of w.history ?? []) {
    if (seen.has(h.branch)) continue; seen.add(h.branch);
    rows.push(`<p><b>${esc(h.subject || h.branch)}</b> <code>${esc(h.branch)}</code> · ${h.merged ? 'fusionnée' : 'en attente de fusion'}</p>`);
  }
  return rows.length ? `<details class="sl-fold"><summary>${icon('pr')}<span>PR précédentes</span><small>${rows.length}</small>${icon('chevron')}</summary><div class="md">${rows.join('')}</div></details>` : '';
}

/** « Terminal dans sa copie » : seulement si le tiroir de terminaux est branché (app Mac, voir `onTerminal`). */
const termBtn = (wt: string): string => termHook ? `<button class="btn btn-ghost" data-sl="term" data-wt="${wt}" title="Ouvre un terminal dans la copie de l’agent">${icon('terminal')}Terminal dans sa copie</button>` : '';
/** Carte « résultat » d'après l'état de la copie de l'agent : à publier, PR ouverte, fusionné.
 *  Jamais de carte à publier tant que l'agent attend une réponse (`ask`). La PR suit la BRANCHE de la copie : une copie repartie sur
 *  une nouvelle branche n'a plus la carte de l'ancienne ; les précédentes sont une ligne repliée (`prsHTML`). */
function resultHTML(t: Thread, d: Detail, ask: boolean, agent: string): string {
  const wt = d.worktree || t.s.worktree, w = wt ? S.trees.find(x => x.name === wt) : undefined;
  if (!w) return '';
  const st = copyStage(w), n = (d.files ?? t.s.files).length, lines = d.lines ?? t.s.lines;
  const title = w.subject || (t.s.firstPrompt ? oneLine(t.s.firstPrompt, 80) : '') || 'Le travail de l’équipe';
  const counts = [n ? `${n} fichier${n > 1 ? 's' : ''}` : '', lines && (lines.add || lines.del) ? `+${lines.add} −${lines.del}` : ''].filter(Boolean);
  // « Publier la PR » ouvre la carte de publication à la place de celle-ci (pubcard.ts), même si l'équipe s'est remise au travail.
  if (p && pub.shown(p.id, w.name, st === 'merged', w)) return pub.html(p.id, w.name, { title, meta: counts.map(esc).join(' · '), files: d.files ?? t.s.files, agent });
  if (t.group === 'work') return '';
  const meta = [...counts, w.branch].filter(Boolean).map(esc).join(' · ');
  const a = esc(w.name);
  const all = d.files ?? t.s.files, fl = all.length ? `<details class="sl-files"><summary>${icon('chevron')}<span>Fichiers</span></summary><div>${all.slice(0, 14).map(f => `<code title="${esc(f)}">${esc(shortPath(f))}</code>`).join('')}${all.length > 14 ? `<small>+${all.length - 14}</small>` : ''}</div></details>` : '';
  if (st === 'review' && (ask || waits(t))) return ''; // l'agent attend une réponse : rien à publier tant qu'il n'a pas fini
  const left = st === 'review' ? unfinished(t) : '';
  if (left) return `<div class="sl-card res"><span class="sl-pill" style="--c:var(--c-orange)">pas fini</span><div class="sl-card-t"><b>${esc(title)}</b><small><span>${esc(left)}</span>${meta ? ` · ${meta}` : ''}</small>${fl}</div><div class="sl-card-a">${termBtn(a)}<button class="btn" data-sl="review" data-wt="${a}">Relire</button><button class="btn btn-ghost" data-sl="publish" data-wt="${a}" title="Le travail n’a pas l’air fini : relis-le avant de publier">${icon('upload')}Publier quand même</button></div></div>`;
  if (st === 'review') return `<div class="sl-card res"><span class="sl-pill" style="--c:var(--c-green)">prêt à publier</span><div class="sl-card-t"><b>${esc(title)}</b>${meta ? `<small>${meta}</small>` : ''}${fl}</div><div class="sl-card-a">${termBtn(a)}<button class="btn" data-sl="review" data-wt="${a}">Relire</button><button class="btn btn-primary" data-sl="publish" data-wt="${a}">${icon('upload')}Publier la PR</button></div></div>`;
  // Étape « PR » héritée de la dernière branche livrée (la copie est repartie sur une autre, sans commit) : rien à montrer.
  if (st === 'pr' && !w.pushed && !(w.sisters ?? []).some(x => x.pushed && !x.merged)) return '';
  if (st === 'pr' && w.pushed && !w.pr) return `<div class="sl-card res"><span class="sl-pill" style="--c:var(--c-green)">branche poussée</span><div class="sl-card-t"><b>${esc(title)}</b><small>Sans pull request${meta ? ` · ${meta}` : ''}</small></div><div class="sl-card-a">${termBtn(a)}<button class="btn btn-primary" data-sl="pr" data-wt="${a}">${icon('github')}Ouvrir la PR</button></div></div>`;
  if (st === 'pr') return `<div class="sl-card res"><span class="sl-pill" style="--c:var(--c-blue)">PR ouverte</span><div class="sl-card-t"><b>${esc(title)}</b><small>En attente de fusion${meta ? ` · ${meta}` : ''}</small></div><div class="sl-card-a">${termBtn(a)}<button class="btn" data-sl="pr" data-wt="${a}">${icon('pr')}Voir la PR</button></div></div>`;
  // Fusionné : la carte suit la livraison en direct (vérifications sur la branche principale, release), voir `flux.deliveryHTML`.
  if (st === 'merged') {
    const live = flux.deliveryHTML({ repo: p?.stack[0]?.name ?? '', repos: p?.stack.map(x => x.name), branch: w.pr?.branch ?? w.history?.find(h => h.merged)?.branch ?? w.branch, title, meta, pr: w.pr ? { number: w.pr.number, url: w.pr.url } : undefined });
    if (live) return live;
  }
  if (st === 'merged') return `<div class="sl-card res"><span class="sl-pill" style="--c:var(--c-violet)">fusionné</span><div class="sl-card-t"><b>${esc(title)}</b><small>Livré dans la branche principale</small></div></div>`;
  return '';
}

/** « Moka écrit… » avec trois points qui sautillent ; les sous-agents au travail sont nommés. */
function typing(crew: Crew, d: Detail | undefined): string {
  const on = (d?.subagents ?? []).filter(s => s.live).map(s => crew.subs.get(s.id)?.name).filter((x): x is string => !!x);
  const who = on.length ? `${on.length > 1 ? `${on.slice(0, -1).join(', ')} et ${on[on.length - 1]}` : on[0]} ${on.length > 1 ? 'travaillent' : 'travaille'}` : '';
  const cats = (d?.subagents ?? []).filter(s => s.live).map(s => crew.subs.get(s.id)).filter((x): x is Who => !!x).slice(0, 3);
  // Seul l'agent principal travaille : ce qu'il fait à l'instant (« modifie app.ts »), dans son propre nœud de texte pour la traduction.
  const acts = d?.actions ?? [], lastA = acts[acts.length - 1], now = lastA?.kind.startsWith('tool:') ? doing(lastA.kind, lastA.text) : '';
  // Combien d'actions depuis le dernier message de l'agent : le silence se voit comme du travail, pas comme un blocage.
  let n = 0; for (let i = acts.length - 1; i >= 0 && acts[i].kind.startsWith('tool:'); i--) n++;
  const line = who ? `${esc(who)}…` : `${esc(crew.main.name)} <span>${esc(now || 'écrit')}</span>${n > 2 ? ` <span>· ${n} actions</span>` : ''}…`;
  // Où en est chacun : sous-agents au travail (ce qu'ils font ou disent à l'instant), sinon les étapes d'avant de l'agent principal, la plus récente en tête.
  const going = (d?.subagents ?? []).filter(s => s.live), trail: string[] = [];
  if (going.length) for (const s of going.slice(0, 4)) { const w = crew.subs.get(s.id); if (w) trail.push(`<li style="--c:var(--c-${esc(w.hue)})"><b>${esc(w.name)}</b><span>${esc(subNow(s))}</span></li>`); }
  else for (const a of acts.slice(acts.length - n, -1).reverse()) { const x = doing(a.kind, a.text); if (x) trail.push(`<li><span>${esc(x)}</span></li>`); if (trail.length >= 3) break; }
  return `<div class="sl-typing cf-live"><span class="sl-stack">${(cats.length ? cats : [crew.main]).map(w => avatar(w, false, 'work')).join('')}</span><span class="sl-dots" aria-hidden="true"><i></i><i></i><i></i></span><div class="sl-typing-b"><small>${line}</small>${trail.length ? `<ol class="sl-trail${going.length ? '' : ' past'}">${trail.join('')}</ol>` : ''}</div></div>`;
}
/** Ce que fait un sous-agent au travail : son outil du moment, sinon le début de ce qu'il vient d'écrire, sinon « réfléchit ». */
function subNow(s: SubAgent): string {
  const l = s.last;
  return (l?.kind.startsWith('tool:') ? doing(l.kind, l.text) : l?.kind === 'text' ? oneLine(l.text, 120) : '') || 'réfléchit';
}
/** Plan de l'équipe, dans le fil : une ligne par sous-agent (ce qu'on lui a confié, ce qu'il fait, combien de temps), une
 *  jauge de ce qui est fini. Remplace la colonne de droite, masquée par défaut ; un clic ouvre la fiche de l'agent.
 *  Pas de chrono pour un agent au travail : le bloc serait redessiné à chaque seconde (voir `syncFeed`). */
function planHTML(t: Thread, d: Detail, crew: Crew): string {
  const subs = [...(d.subagents ?? [])].sort((a, b) => ms(a.started) - ms(b.started)); if (!subs.length) return '';
  const done = subs.filter(x => !x.live).length;
  const rows = subs.map(x => {
    const w = crew.subs.get(x.id); if (!w) return '';
    const act = x.live ? subNow(x) : x.files?.length ? `${x.files.length} fichier${x.files.length > 1 ? 's' : ''} touché${x.files.length > 1 ? 's' : ''}` : 'a fini';
    return `<button type="button" class="sl-step${x.live ? ' on' : ''}" data-sl="who" data-who="${esc(x.id)}" title="Voir la fiche de ${esc(w.name)}"><i class="sl-step-i" aria-hidden="true">${x.live ? '<i class="spin"></i>' : icon('check')}</i><span class="sl-step-b"><span class="sl-step-t">${esc(oneLine(x.title || x.prompt || w.role, 122))}</span><small>${esc(act)}</small></span><span class="sl-step-w">${face(w, x.live ? 'work' : 'done', 'mini')}<span>${esc(w.name)}</span></span>${x.live ? '' : `<time>${esc(subTook(x))}</time>`}</button>`;
  }).join('');
  return `<section class="sl-plan${t.group === 'work' && done < subs.length ? ' on' : ''}" aria-label="Plan de l’équipe"><header><b>Plan de l’équipe</b><span>${done} / ${subs.length}</span></header><i class="sl-prog" aria-hidden="true"><i style="width:${Math.round(done / subs.length * 100)}%"></i></i>${rows}</section>`;
}
/** Messages partis d'ici que le Mac n'a pas encore rendus (`known` : textes déjà présents dans la conversation). */
function pending(id: string, known: { text: string; at?: string }[], crew: Crew): Block[] {
  // Un message rendu par le Mac n'en solde qu'un, et jamais un envoi plus récent que lui (« Oui, vas-y » deux fois de suite).
  const ks = known.map(x => ({ n: norm(porter.unwrap(x.text).text), at: ms(x.at), used: false }));
  const list = (pend.get(id) ?? []).filter(x => {
    if (Date.now() - x.at >= PEND_TTL) return false;
    const t = norm(x.text), k = ks.find(y => !y.used && y.n === t && (!y.at || y.at >= x.at - 15e3));
    if (k) k.used = true;
    return !k;
  });
  if (list.length) pend.set(id, list); else pend.delete(id);
  return list.map(x => ({ key: `me|p|${x.at}`, html: msgHTML(crew.me, x.at, plain(x.text) + picsNote(x.pics), x.sent ? { cls: 'sent', tag: `${icon('check')}envoyé` } : { cls: 'sending', tag: 'envoi…' }) }));
}
/** « 2 images jointes » sous un message pas encore rendu par le Mac (ses vignettes viennent avec la conversation). */
const picsNote = (n = 0): string => n ? `<p class="sl-pics">+ ${n} image${n > 1 ? 's' : ''} jointe${n > 1 ? 's' : ''}</p>` : '';
/** Réponses d'un clic quand l'agent pose une question. */
const QUICK = ['Oui, vas-y', 'Non, attends', 'Explique-moi'];
function blocksOf(t: Thread, d: Detail | undefined, crew: Crew): { blocks: Block[]; ask: boolean } {
  const id = t.id, blocks: Block[] = [], work = t.group === 'work';
  if (!d) {
    const run = S.runs.find(r => `run:${r.run}` === id || r.session === id);
    // Même clé que le message affiché à l'envoi : il reste en place au lieu de rejouer son entrée.
    const p0 = run && pend.get(id)?.find(x => norm(x.text) === norm(run.prompt));
    if (run) blocks.push({ key: p0 ? `me|p|${p0.at}` : 'first', html: msgHTML(crew.me, ms(run.started), plain(run.prompt)) });
    blocks.push(...pending(id, run ? [{ text: run.prompt }] : [], crew));
    blocks.push(work || !run ? { key: 'working', html: typing(crew, d) } : { key: 'wait', html: '<p class="sl-wait"><span class="spin"></span>Lecture de la conversation…</p>' });
    return { blocks, ask: false };
  }
  const { items, ask } = itemsOf(d, crew, d.worktree ? S.board.get(d.worktree) ?? [] : []);
  for (const i of items) blocks.push({ key: i.key, html: i.html });
  if (!items.length) blocks.push({ key: 'none', html: `<p class="sl-wait">${esc(d.message ?? 'Rien n’a encore été dit dans ce fil.')}</p>` });
  // La dernière réponse de l'agent pose une question : elle est mise en avant, avec un geste pour répondre.
  // Le fil reste « au travail » jusqu'à ~1 min après la question (fin du processus) : ses choix sont déjà cliquables.
  if (ask) {
    let i = blocks.length - 1; while (i >= 0 && !blocks[i]?.key.startsWith('ai|')) i--;
    const b = blocks[i];
    if (b && work) { if (b.html.includes('class="sl-ask-qs')) blocks[i] = { key: b.key, html: b.html.replace('class="sl-msg', 'class="sl-msg ask') }; }
    else if (b) blocks[i] = { key: b.key, html: b.html.replace('class="sl-msg', 'class="sl-msg ask cf-live').replace('cf cf-idle', 'cf cf-ask').replace('</div></article>', `<div class="sl-ask"><span>${icon('sparkle')}${esc(crew.main.name)} attend ta réponse</span>${b.html.includes('class="sl-ask-qs') ? '' : `<span class="sl-quick">${QUICK.map(q => `<button type="button" class="btn btn-ghost" data-sl="quick" data-text="${esc(q)}">${esc(q)}</button>`).join('')}</span>`}<button class="btn" data-sl="reply">${b.html.includes('class="sl-ask-qs') ? 'Autre réponse…' : 'Répondre…'}</button></div></div></article>`) };
  }
  const plan = planHTML(t, d, crew);
  if (plan) blocks.push({ key: 'plan', html: plan });
  const queued = S.queued.filter(x => x.session === id);
  for (const q of queued)
    blocks.push({ key: `q|${q.id}`, html: msgHTML(crew.me, ms(q.at), plain(q.text) + attach.galleryHTML(q.images), { cls: 'queued', tag: `${icon('history')}en attente`, ...(work && !q.sealed ? { act: `<button type="button" class="q-force" data-sl="forceq" data-q="${esc(q.id)}" title="Forcer : le portier le remet à l’agent maintenant, sans couper son tour">Forcer</button>` } : {}) }) });
  blocks.push(...pending(id, [...d.actions.filter(a => a.kind === 'prompt').slice(-5), ...queued], crew));
  if (work) blocks.push({ key: 'working', html: typing(crew, d) });
  const wtc = d.worktree || t.s.worktree, wc = wtc ? S.trees.find(x => x.name === wtc) : undefined, prs = wc ? prsHTML(wc) : '';
  if (prs) blocks.push({ key: 'prs', html: prs });
  const res = resultHTML(t, d, ask, crew.main.name);
  if (res) blocks.push({ key: 'result', html: res });
  return { blocks, ask };
}

/** Captures d'écran citées dans le fil (réponses de l'agent principal, comptes rendus), la plus récente d'abord, avec leur auteur. */
function shotsOf(d: Detail | undefined, crew: Crew | null): design.Shot[] {
  if (!d || !crew) return [];
  const out: design.Shot[] = [], had = new Set<string>();
  const take = (text: string, at: number, who: string): void => { for (const path of captures(text).shots) if (!had.has(path)) { had.add(path); out.push({ path, at, who }); } };
  for (const a of d.actions) if (a.kind !== 'prompt' && a.kind !== 'compact' && a.kind !== 'loop' && !a.kind.startsWith('tool:')) take(a.text, ms(a.at), crew.main.name);
  for (const x of d.subagents ?? []) if (x.report) take(x.report, ms(x.updated), crew.subs.get(x.id)?.name ?? x.title);
  return out.sort((a, b) => b.at - a.at);
}

// ---------- Champ : mentions, notes liées, commandes (compose.ts) ----------
const noteTitle = (n: { title: string }): string => n.title.trim() || 'Sans titre';
/** Skills : des notes portant `#skill` (savoir-faire réutilisable : marche à suivre, conventions, liste de contrôle). On les
 *  écrit et on les range comme n'importe quelle note ; « / » dans le champ en insère un, son contenu part scellé avec le
 *  message. Ceux du projet d'abord, puis ceux sans projet (valables partout). Ce ne sont pas les skills du dossier
 *  `.claude/skills` : les agents de Studio sont lancés sans réglages ni commandes de l'utilisateur (Agents.swift). */
export const SKILL_TAG = 'skill';
function skills(): { id: string; title: string; mine: boolean }[] {
  if (!p) return [];
  const pid = p.id;
  return store.index().live.filter(n => store.meta(n).tags.some(t => t.toLowerCase() === SKILL_TAG))
    .map(n => ({ id: n.id, title: noteTitle(n), mine: model.projectOfNote(n)?.id === pid, other: !!model.projectOfNote(n) && model.projectOfNote(n)?.id !== pid }))
    .filter(x => !x.other).sort((a, b) => Number(b.mine) - Number(a.mine) || a.title.localeCompare(b.title, 'fr'));
}
/** Notes citées `[[Titre]]` dans le message (notes du projet et skills) : leur contenu part scellé avec lui (noteseal.ts), jamais en clair. */
function linkedNotes(text: string): string[] {
  if (!p || !text.includes('[[')) return [];
  const cited = new Set([...text.matchAll(/\[\[([^\]\n]+)\]\]/g)].map(m => (m[1] ?? '').trim().toLowerCase()));
  const ids = [...model.notesOf(p).map(n => ({ id: n.id, title: noteTitle(n) })), ...skills()].filter(n => cited.has(n.title.toLowerCase())).map(n => n.id);
  return [...new Set(ids)].slice(0, 6);
}
/** Crée un skill du projet (note `#skill`) avec une trame, et l'ouvre pour l'écrire. */
function newSkill(): void {
  if (!p) return;
  void store.createNote({ title: 'Nouveau skill', body: `Quand l’utiliser :\n\nMarche à suivre :\n1. \n\nÀ vérifier avant de rendre :\n- \n\n#${SKILL_TAG} #${p.tag}` }).then(n => openNote(n.id), () => toast('Note impossible à créer.'));
}
/** Fenêtre « Auto » : le modèle de chaque niveau de l'orchestrateur (autopick.ts), réglable ; tout modèle de la liste convient. */
function routesMenu(anchor: Element): void {
  const r = routes(), opts = (cur: string): string => modelOptions(cur, false).replace(/<option value="auto"[^>]*>[^<]*<\/option>/, '').replace(/<option value=""[^>]*>[^<]*<\/option>/, '');
  const lay = popover(anchor, `<div class="sl-route-h"><b>Choix automatique du modèle</b><small>L’orchestrateur range chaque consigne dans un niveau ; à toi de dire quel modèle sert chaque niveau.</small></div>${TIERS.map(([k, l, d]) => `<label class="sl-route-r"><span><b>${l}</b><small>${d}</small></span><select name="${k}" aria-label="${l}">${opts(r[k])}</select></label>`).join('')}`, 'sl-route');
  lay.panel.addEventListener('change', e => { const x = e.target; if (x instanceof HTMLSelectElement) { setRoute(x.name as typeof TIERS[number][0], x.value); showAuto(); } });
}
/** Ce que propose le champ quand on tape « @ », « [[ » ou « / ». */
const composeSource: compose.Source = {
  agents: () => {
    const th = threads(), cur = th.find(t => t.id === curId(th)), d = cur ? S.detail.get(cur.id) : undefined;
    const crew = crewOf(d?.subagents ?? [], d?.models ?? cur?.s.models ?? []);
    const here = [crew.main, ...crew.subs.values()].map(w => ({ label: w.name, hint: w.role, hue: w.hue, insert: `@${w.name} ` }));
    // Spécialistes de l'équipe du projet pas encore dans le fil : les citer invite l'agent principal à leur confier la tâche.
    const team = saved.team(S.pid).members.map(m => persona(m.name)).filter(x => !here.some(h => h.label === alias(x.name))).map(x => ({ label: alias(x.name), hint: x.role, hue: x.hue, insert: `@${alias(x.name)} ` }));
    return [...here, ...team];
  },
  notes: () => p ? model.notesOf(p).slice(0, 40).map(n => ({ label: noteTitle(n), hint: n.id === p?.id ? 'note du projet' : rel(n.updated), icon: 'notes', insert: `[[${noteTitle(n)}]] ` })) : [],
  commands: () => {
    if (!root) return [];
    const r = root, th = threads(), cur = th.find(t => t.id === curId(th)), act = (sel: string): (() => void) => () => r.querySelector<HTMLElement>(sel)?.click();
    const has = (sel: string): boolean => !!r.querySelector(sel);
    return [
      { label: 'Nouveau fil', hint: '⌥N', icon: 'plus', run: act('[data-sl="new"]') },
      ...(has('[data-sl="ctab"]') ? [{ label: 'Voir le code de l’équipe', hint: 'diff en direct', icon: 'code', run: act('[data-sl="ctab"][data-v="code"]') }, { label: 'Aperçu du site', hint: 'captures et site local', icon: 'devices', run: act('[data-sl="ctab"][data-v="look"]') }] : []),
      ...(cur ? [{ label: 'Afficher ou masquer l’équipe', icon: 'bot', run: act('[data-sl="now"]') }] : []),
      ...(has('[data-sl="tech"]') ? [{ label: 'Vue technique', hint: 'les étapes, une par une', icon: 'terminal', run: act('[data-sl="tech"]') }] : []),
      ...(has('[data-sl="stop"]') ? [{ label: 'Arrêter l’équipe', icon: 'stop', run: act('[data-sl="stop"]') }] : []),
      ...(has('[data-sl="review"]') ? [{ label: 'Relire le travail', icon: 'eye', run: act('[data-sl="review"]') }] : []),
      ...(has('[data-sl="publish"]') ? [{ label: 'Publier la PR', icon: 'upload', run: act('[data-sl="publish"]') }] : []),
      { label: 'Outils du projet', hint: 'code, site, notes…', icon: 'more', run: act('[data-pj="tabs-more"]') },
      { label: 'Choix automatique du modèle', hint: 'un modèle par niveau', icon: 'cpu', run: () => routesMenu(r.querySelector('.sl-comp select[name=model]') ?? r) },
      // Skills : un savoir-faire écrit en note (#skill), joint au message d'un geste.
      ...skills().map(k => ({ label: k.title, hint: 'skill', icon: 'bolt', insert: `[[${k.title}]] ` })),
      { label: 'Nouveau skill', hint: 'une note #skill', icon: 'plus', run: newSkill },
      { label: 'Gérer les skills', hint: 'les notes #skill', icon: 'bolt', run: () => openSkills() },
    ];
  },
};

// ---------- Pièces de la page ----------
/** Un fil au travail n'est jamais caché, même archivé. */
const isArch = (t: Thread): boolean => t.group !== 'work' && archived.isArchived(t.pid, t.id);
/** Conversation OpenAI Codex : lue sur ce Mac, reprise dans le Terminal ou l'app Codex (pas de réponse depuis Studio). */
const isCodex = (t: Thread | undefined): boolean => t?.s.engine === 'codex';
const OLD_DAYS = 7;
const oldOnes = (th: Thread[]): Thread[] => th.filter(t => t.group === 'recent' && !isArch(t) && Date.now() - t.act > OLD_DAYS * 864e5);
const FILTS: [Filt, string, (t: Thread) => boolean][] = [
  ['all', 'Tous', t => !isArch(t)], ['work', 'En cours', t => t.group === 'work'], ['mine', 'À toi', t => t.group === 'mine' && !isArch(t)],
  ['done', 'Terminés', t => t.group === 'recent' && !isArch(t)], ['codex', 'Codex', t => isCodex(t) && !isArch(t)], ['arch', 'Archivés', isArch],
];
const matches = (t: Thread, q: string): boolean => !q || fold([scope ? '' : model.byId(t.pid)?.name ?? '', nameOf(t.s), t.s.firstPrompt ?? '', t.s.lastPrompt, t.s.branch, t.s.worktree, isCodex(t) ? `codex ${t.s.sub ?? ''}` : ''].join(' ')).includes(q);
function filtHTML(th: Thread[]): string {
  return FILTS.map(([k, l, f]) => { const n = th.filter(f).length; return k !== 'all' && k !== filt && !n ? '' : `<button type="button" class="sl-ft${k === filt ? ' on' : ''}" data-sl="filt" data-f="${k}" aria-pressed="${k === filt}">${l}${k === 'all' ? '' : `<span>${n}</span>`}</button>`; }).join('');
}
/** Rang d'un fil dans la liste, du plus pressant au moins pressant : il t'attend, il travaille, il est prêt à publier, il est fini. */
type Lane = 'ask' | 'work' | 'ready' | 'done';
function laneOf(t: Thread): Lane {
  if (t.group === 'work') return 'work';
  if (t.group === 'recent') return 'done';
  const w = t.s.worktree ? stOf(t).trees.find(x => x.name === t.s.worktree) : undefined;
  return w && copyStage(w) === 'review' && !waits(t) && !unfinished(t) ? 'ready' : 'ask';
}
/** Pourquoi le travail d'un fil n'est pas fini, ou '' : son dernier tour s'est arrêté (erreur, arrêt, quota), ou le compte rendu
 *  finit sur « Inachevé : … » ou sans la ligne « Commit: » que l'agent n'écrit que si tout est fait et vérifié (consigne `edit`,
 *  Agents.swift). Tant que c'est le cas, pas de carte « prêt à publier » : seulement « Publier quand même ». Codex n'a pas cette consigne. */
const EDITS = /^tool:(Edit|Write|MultiEdit|NotebookEdit)$/;
function unfinished(t: Thread): string {
  const st = stOf(t), r = st.runs.filter(x => x.session === t.id || `run:${x.run}` === t.id).sort((a, b) => b.started.localeCompare(a.started))[0];
  if (r?.status === 'error') return 'arrêté sur une erreur';
  if (r?.status === 'stopped') return 'arrêté avant la fin';
  const d = st.detail.get(t.id);
  if (!d || isCodex(t)) return '';
  // Le dernier marqueur du fil tranche : un tour suivant sans modification (« merci ») n'écrit ni l'un ni l'autre.
  let edited = false;
  for (let i = d.actions.length - 1; i >= 0; i--) {
    const a = d.actions[i];
    if (a.kind === 'prompt') continue;
    if (a.kind.startsWith('tool:')) { edited ||= EDITS.test(a.kind); continue; }
    const ls = a.text.split('\n');
    for (let j = ls.length - 1; j >= 0; j--) {
      const x = ls[j].replace(/^[\s>*_`-]+/, '').replace(/[*_`]/g, '').trim();
      if (/^commit\s*:/i.test(x)) return '';
      const left = x.match(/^inachev[ée]\s*:\s*(.+)$/i)?.[1]?.trim();
      if (left) return `inachevé : ${left.length > 90 ? left.slice(0, 89).trimEnd() + '…' : left}`;
    }
  }
  // Aucun marqueur : suspect seulement si l'agent a modifié des fichiers dans ce qu'on voit du fil (un fil d'avant la consigne,
  // ou une réponse sans modification, reste publiable).
  return edited ? 'compte rendu sans ligne « Commit: »' : '';
}
/** La dernière réponse de l'agent pose une question : le fil attend l'utilisateur, même si sa copie a déjà des changements. */
function waits(t: Thread): boolean {
  const d = stOf(t).detail.get(t.id), last = d?.actions[d.actions.length - 1];
  return !!last && last.kind !== 'prompt' && !last.kind.startsWith('tool:') && asks(last.text);
}
/** Seconde ligne d'un fil : ce que l'agent fait à l'instant, ou ce qu'il attend de toi. Rien pour un fil fini. */
function subLine(t: Thread, lane: Lane): string {
  const d = stOf(t).detail.get(t.id);
  if (lane === 'work') { const last = [...(d?.actions ?? [])].reverse().find(a => a.kind.startsWith('tool:') && doing(a.kind, a.text)); return last ? doing(last.kind, last.text) : 'au travail'; }
  if (lane === 'ready') return 'prêt à publier';
  if (lane !== 'ask') return '';
  if (waits(t)) return 'attend ta réponse';
  return unfinished(t) || 'nouveau message';
}
function listHTML(th: Thread[], id: string): string {
  if (!th.length && !(scope ? S.loaded : projs().some(x => stFor(x.id).loaded))) return '<p class="sl-empty-s"><span class="spin"></span>Lecture des fils…</p>';
  const arch = filt === 'arch';
  // Le nom du projet sous chaque fil ne sert que si la liste mêle plusieurs projets.
  const multi = !scope && new Set(th.map(t => t.pid)).size > 1;
  const row = (t: Thread): string => { const lane = laneOf(t), sub = subLine(t, lane), on = t.pid === S.pid && t.id === id, pj = multi ? model.byId(t.pid)?.name ?? '' : ''; return `<div class="sl-row${on ? ' cur' : ''}${sub || pj ? ' two' : ''}"${pj ? ` style="--pj:${pjColor(t.pid)}"` : ''} data-id="${esc(t.id)}" data-pid="${esc(t.pid)}" data-k="${esc(t.pid)}/${esc(t.id)}"><button type="button" class="sl-pick" data-sl="pick" data-id="${esc(t.id)}" data-pid="${esc(t.pid)}"${on ? ' aria-current="true"' : ''} title="${esc(nameOf(t.s))}"><i class="sl-dot ${lane}" aria-hidden="true"></i><span class="sl-row-b"><span class="sl-row-t">${esc(nameOf(t.s))}</span>${sub || pj ? `<small class="sl-row-s">${pj ? `<i class="sl-pjdot" style="--pj:${pjColor(t.pid)}" aria-hidden="true"></i><b>${esc(pj)}</b>${sub ? ' · ' : ''}` : ''}${esc(sub)}</small>` : ''}</span>${isCodex(t) ? `<span class="sl-tag" title="${esc(`Codex · ${t.s.sub ?? ''}`)}">Codex</span>` : ''}<time>${esc(rel(t.act))}</time></button>${t.group === 'work' || t.id.startsWith('run:') ? '' : arch
    ? `<button type="button" class="sl-x" data-sl="unarch" data-id="${esc(t.id)}" data-pid="${esc(t.pid)}" title="Remettre dans la liste" aria-label="Remettre dans la liste">${icon('restore')}</button>`
    : `<button type="button" class="sl-x" data-sl="arch" data-id="${esc(t.id)}" data-pid="${esc(t.pid)}" title="Archiver (rien n’est effacé)" aria-label="Archiver ce fil">${icon('inbox')}</button>`}</div>`; };
  const grp = (title: string, list: Thread[], extra = ''): string => list.length ? `<section class="sl-grp"><h4>${title}<span>${list.length}</span></h4>${list.map(row).join('')}${extra}</section>` : '';
  const q = fold(query.trim()), f = FILTS.find(x => x[0] === filt)?.[2] ?? FILTS[0][2], shownTh = th.filter(t => f(t) && matches(t, q));
  // Ranger et supprimer sont dans le pied replié de la colonne (`sideToolsHTML`) ; seul « Tout remettre » reste ici, propre au filtre Archivés.
  const foot = arch && shownTh.length > 1 ? `<div class="sl-foot"><button type="button" class="sl-more" data-sl="unarch-all">Tout remettre dans la liste</button></div>` : '';
  if (!shownTh.length) return `<p class="sl-empty-s">${q ? 'Aucun fil ne correspond.' : arch ? 'Aucun fil archivé.' : 'Aucun fil pour l’instant.'}</p>`;
  // Codex : un groupe par sous-projet (dépôt ou sous-dossier où le fil a tourné), comme dans l'app Codex.
  if (filt === 'codex' && !q) { const subs = [...new Set(shownTh.map(t => t.s.sub || 'Projet'))]; return subs.map(n => grp(esc(n), shownTh.filter(t => (t.s.sub || 'Projet') === n))).join('') + foot; }
  // Recherche ou filtre : une liste à plat, du plus récent au plus ancien.
  if (q || filt !== 'all') return grp(q ? 'Résultats' : FILTS.find(x => x[0] === filt)?.[1] ?? '', shownTh) + foot;
  const lane = (l: Lane): Thread[] => shownTh.filter(t => laneOf(t) === l), rec = lane('done');
  const more = rec.length > MORE ? `<button type="button" class="sl-more" data-sl="more">${moreOpen ? 'Moins' : `${rec.length - MORE} de plus`}</button>` : '';
  // Par urgence (28 nov. 2026) : ce qui t'attend d'abord, puis ce qui travaille, ce qui est prêt, ce qui est fini.
  return grp('À toi', lane('ask')) + grp('Au travail', lane('work')) + grp('Prêts à publier', lane('ready')) + grp('Récents', moreOpen ? rec : rec.slice(0, MORE), more) + foot;
}
/** Rangement de la liste (archiver les vieux fils, supprimer des fils) : dans le pied replié de la colonne, avec le VPS et la consommation. */
function sideToolsHTML(th: Thread[]): string {
  const old = filt === 'arch' || query.trim() ? 0 : oldOnes(th).length;
  return `${old ? `<button type="button" class="sl-more" data-sl="tidy" title="Les fils terminés depuis plus de ${OLD_DAYS} jours passent dans « Archivés »">${icon('inbox')}<span>Archiver les fils de plus de ${OLD_DAYS} jours (${old})</span></button>` : ''}${scope ? `<button type="button" class="sl-more" data-sl="clean" title="Choisir des conversations terminées à supprimer pour de bon">${icon('trash')}<span>Supprimer des fils…</span></button>` : ''}`;
}
type Mood = 'work' | 'ask' | 'ready' | 'done';
const MOOD: Record<Mood, [string, string]> = { work: ['au travail', 'amber'], ask: ['attend ta réponse', 'orange'], ready: ['prêt à publier', 'green'], done: ['terminé', 'gray'] };
function moodOf(t: Thread, ask: boolean): Mood {
  if (t.group === 'work') return 'work';
  if (ask && waits(t)) return 'ask';
  const w = t.s.worktree ? stOf(t).trees.find(x => x.name === t.s.worktree) : undefined;
  return w && copyStage(w) === 'review' ? 'ready' : 'done';
}
/** Bascule Discussion | Design, et « Outils » du projet (menu de la fiche projet, `data-pj`). */
const toolsHTML = (): string => `<button type="button" class="btn btn-ghost sl-ic" data-pj="tabs-more" aria-haspopup="menu" title="Outils du projet" aria-label="Outils du projet">${icon('more')}</button>`;
function headHTML(t: Thread | undefined, crew: Crew | null, ask: boolean): string {
  if (!t || !crew) return `<h2><span>Nouveau fil</span></h2><i class="sl-grow"></i>${toolsHTML()}`;
  // L'état se lit à la couleur du point (au travail, attend ta réponse, prêt à publier) ; son libellé est dans l'infobulle.
  const mood = moodOf(t, ask), [label] = MOOD[mood], dot = `<i class="sl-dot ${mood === 'done' ? '' : mood}" title="${label}"></i>`;
  const run = S.runs.find(r => live(r) && (r.session === t.id || `run:${r.run}` === t.id));
  const faces = [crew.main, ...crew.subs.values()].slice(0, 5).map(w => face(w)).join('');
  const far = S.runs.find(r => (r.session === t.id || `run:${r.run}` === t.id) && r.machine === 'server');
  const title = `<h2 title="${esc(nameOf(t.s))}">${dot}<span>${esc(nameOf(t.s))}</span></h2>${far ? `<span class="sl-srv" title="Ce fil travaille sur un serveur du projet">${icon('server')}<span>${esc(far.host || 'serveur')}</span></span>` : ''}`;
  if (isCodex(t)) return `${title}<i class="sl-grow"></i><button type="button" class="btn" data-sl="codex" data-app="terminal" data-id="${esc(t.id)}" title="Ouvre le Terminal dans le dossier du fil et lance codex resume">${icon('terminal')}<span>Reprendre dans le Terminal</span></button><button type="button" class="btn btn-ghost" data-sl="codex" data-app="app" data-id="${esc(t.id)}" title="Ouvrir l’app Codex">${icon('share')}<span>App Codex</span></button>${toolsHTML()}`;
  return `${title}<i class="sl-grow"></i>${run ? `<button type="button" class="btn btn-ghost" data-sl="stop" data-run="${esc(run.run)}" title="Arrêter l’équipe">${icon('stop')}<span>Arrêter</span></button>` : ''}<button type="button" class="btn btn-ghost sl-nowbtn" data-sl="now" aria-pressed="false" title="Afficher ou masquer l’équipe" aria-label="Afficher ou masquer l’équipe"><span class="sl-stack">${faces}</span></button>${toolsHTML()}`;
}
// ---------- Consommation de tokens du fil ----------
// Le journal de la session ne compte que l'agent principal ; chaque sous-agent a le sien (`tok`, app Mac récente,
// sinon ses seuls tokens écrits). Lus = entrée + écriture en cache (comme l'onglet Claude Code), à part les relectures du cache.
const NO_TOK: Tok = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const mainTok = (t: Thread, d: Detail | undefined): Tok => ({ ...NO_TOK, ...t.s.tokens, ...d?.tokens });
const subTok = (s: SubAgent): Tok => s.tok ? { ...NO_TOK, ...s.tok } : { ...NO_TOK, output: s.tokens || 0 };
const read = (k: Tok): number => k.input + k.cacheWrite;
// Les relectures du cache (contexte déjà lu, resservi par Claude à prix réduit) ne s'affichent pas : peu parlantes, presque gratuites.
const tokTip = (k: Tok): string => `${usage.fmt(k.output)} ${tr('tokens écrits')} · ${usage.fmt(read(k))} ${tr('lus')}`;
/** Temps passé, en clair : « 40 s », « 12 min », « 1 h 05 ». */
function took(from: number, to: number): string {
  const sec = Math.max(0, Math.round((to - from) / 1000));
  if (!from || !sec) return '';
  const m = Math.round(sec / 60);
  return sec < 60 ? `${sec} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
const mainTook = (t: Thread): string => took(ms(t.s.started), t.group === 'work' ? Date.now() : ms(t.s.updated));
const subTook = (s: SubAgent): string => took(ms(s.started), s.live ? Date.now() : ms(s.updated));
/** Détail par agent replié, ouvert ou non d'un rendu à l'autre (le Salon repeint toutes les secondes ou presque). */
let useOpen = false;
function useHTML(t: Thread, d: Detail | undefined, crew: Crew): string {
  const rows: [string, Tok, string][] = [[crew.main.name, mainTok(t, d), mainTook(t)], ...(d?.subagents ?? []).map((s): [string, Tok, string] => [crew.subs.get(s.id)?.name ?? s.title, subTok(s), subTook(s)])];
  const tot = rows.reduce((a, [, k]) => ({ input: a.input + k.input, output: a.output + k.output, cacheRead: a.cacheRead + k.cacheRead, cacheWrite: a.cacheWrite + k.cacheWrite }), NO_TOK);
  if (!tot.output && !read(tot)) return '';
  const line = (name: string, k: Tok, time: string, cls = ''): string => `<div class="sl-use-row${cls}" title="${esc(tokTip(k))}"><span>${esc(name)}</span><b>${usage.fmt(k.output)}</b><span>${usage.fmt(read(k))}</span><span>${esc(time || '—')}</span></div>`;
  const head = `<div class="sl-use-row hd"><span></span><b>écrits</b><span>lus</span><span>durée</span></div>`;
  // Total : la durée du fil (les agents travaillent en même temps, additionner leurs durées n'aurait pas de sens).
  const detail = head + (rows.length > 1 ? rows.map(([n, k, d]) => line(n, k, d)).join('') + line('Total', tot, mainTook(t), ' tot') : line(rows[0]?.[0] ?? '', tot, rows[0]?.[2] ?? ''));
  return `<details class="sl-use" data-sl-use${useOpen ? ' open' : ''}><summary title="${esc(tokTip(tot))}">${icon('chevron')}<span>Ce fil</span><b>${usage.fmt(tot.output)} écrits</b></summary>${detail}</details>`;
}
/** Remise à zéro d'une limite, en clair : « dans 2 h 10 », « dans 3 j ». */
function resetIn(at?: number): string {
  if (!at) return '';
  const m = Math.max(0, Math.round((at - Date.now()) / 6e4));
  return m >= 2880 ? `dans ${Math.round(m / 1440)} j` : m >= 60 ? `dans ${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}` : `dans ${m} min`;
}
/** Fin de la colonne Équipe : tokens du fil (détail par agent), puis les limites de l'abonnement (5 h, semaine…). */
function consHTML(t: Thread, d: Detail | undefined, crew: Crew): string {
  const src = quota.sources().find(x => x.id === 'claudecode');
  const meters = (src?.meters ?? []).map(m => m.pct !== null
    ? `<div class="sl-quota" title="${esc(m.resetsAt ? `Remise à zéro ${resetIn(m.resetsAt)}` : m.label)}"><span>${esc(m.label)}</span><i class="sl-bar${m.pct >= 90 ? ' hot' : m.pct >= 70 ? ' warm' : ''}"><i style="width:${m.pct}%"></i></i><b>${m.pct} %</b>${m.resetsAt ? `<small>${esc(resetIn(m.resetsAt))}</small>` : ''}</div>`
    : m.value ? `<div class="sl-quota"><span>${esc(m.label)}</span><b>${esc(m.value)}</b></div>` : '').join('');
  const off = src?.note === 'limits-off' && !src.meters.some(m => m.pct !== null)
    ? `<button type="button" class="btn btn-ghost sl-lim" data-sl="limits" title="Lit tes limites d’abonnement depuis l’app Mac">${icon('cpu')}<span>Afficher les limites (5 h, semaine)</span></button>` : '';
  const use = useHTML(t, d, crew);
  return use || meters || off ? `<section class="sl-cons" aria-label="Consommation"><h4>Consommation</h4>${use}${meters}${off}</section>` : '';
}
// ---------- Bureau (office.ts), en tête de l'onglet Team : l'équipe du fil en chats dans un open-space 2D ----------
// L'adaptateur lit les mêmes données que « En ce moment » : dernière action de chacun, sous-agents en cours, plan, portier.
const HEX = new Map<string, string>();
const hexOf = (h: string): string => {
  let c = HEX.get(h);
  if (!c) { c = getComputedStyle(document.documentElement).getPropertyValue(`--c-${h}`).trim() || '#f0a15e'; HEX.set(h, c); }
  return c;
};
/** État de chat d'après la dernière action d'outil (tests, lecture, écriture, délégation). */
function stateOf(kind: string, text: string): { state: office.OfficeAgent['state']; file?: string } {
  const k = kind.replace(/^tool:/, '');
  if (k === 'Bash') return { state: TESTS.test(text) ? 'test' : 'type' };
  if (/^(Read|Grep|Glob|LS|WebFetch|WebSearch|BashOutput)$/.test(k)) return { state: 'read', file: FILE_TOOL.test(k) ? shortPath(text) : undefined };
  if (EDIT_TOOL.test(k)) return { state: 'type', file: shortPath(text) };
  if (k === 'Agent' || k === 'Task') return { state: 'handoff' };
  return { state: 'type' };
}
function officeOf(t: Thread, d: Detail | undefined, crew: Crew, ask: boolean): office.OfficeState {
  const work = t.group === 'work', subs = [...(d?.subagents ?? [])].sort((a, b) => ms(a.started) - ms(b.started));
  const lastTool = [...(d?.actions ?? [])].reverse().find(a => a.kind.startsWith('tool:'));
  const newest = [...subs].sort((a, b) => ms(b.started) - ms(a.started))[0];
  const ag = (w: Who, st: office.OfficeAgent['state'], file?: string, text?: string, to?: string): office.OfficeAgent => ({ id: w.id, name: w.name, role: w.role, color: hexOf(w.hue), state: st, file, text, to });
  let lead: office.OfficeAgent;
  if (work && lastTool) {
    const s = stateOf(lastTool.kind, lastTool.text), fresh = s.state === 'handoff' && Date.now() - ms(lastTool.at) < 8000;
    lead = ag(crew.main, s.state === 'handoff' && !fresh ? 'wait' : s.state, s.file, doing(lastTool.kind, lastTool.text) || undefined, fresh ? newest?.id : undefined);
  } else lead = ag(crew.main, work ? 'type' : ask ? 'wait' : d?.actions?.length ? 'done' : 'idle', undefined, ask ? 'attend ta réponse' : undefined);
  const out = subs.map(s => {
    const w = crew.subs.get(s.id); if (!w) return null;
    if (!s.live) return ag(w, 'done', undefined, s.files?.length ? `${s.files.length} fichier${s.files.length > 1 ? 's' : ''}` : undefined);
    const st = s.last?.kind.startsWith('tool:') ? stateOf(s.last.kind, s.last.text) : { state: 'read' as const };
    return ag(w, st.state === 'handoff' ? 'type' : st.state, st.file, s.last ? doing(s.last.kind, s.last.text) || undefined : undefined);
  }).filter((a): a is office.OfficeAgent => !!a);
  // Le portier : le dernier message en attente qu'il a transmis, pendant une minute.
  const r = porter.latest(t.s.id), live = r && r.kind !== 'fin' && r.to && r.summary && Date.now() - ms(r.at) < 60_000 ? r : null;
  const toId = live ? (live.to === 'principal' ? 'main' : out.find(a => a.name.toLowerCase() === live.to.toLowerCase() || a.role.toLowerCase() === live.to.toLowerCase())?.id ?? 'main') : undefined;
  return { lead, subs: out, plan: { done: subs.filter(s => !s.live).length, total: subs.length }, waitingYou: ask && !work, porter: live ? { text: live.summary, to: toId } : null };
}
/** Monte la scène quand l'onglet Team est visible, la démonte sinon (rAF et observateurs arrêtés). */
let officeNow: office.OfficeState | null = null, officeOff: (() => void) | null = null;
function officeIn(host: HTMLElement, st: office.OfficeState | null): void {
  officeNow = st; host.hidden = !st;
  if (!st) { officeOff?.(); officeOff = null; return; }
  if (!officeOff || !host.querySelector('.of-box')) {
    officeOff?.(); host.textContent = '';
    officeOff = office.mount(host, () => officeNow ?? st, id => { if (!root?.isConnected) return; prof = prof === id ? '' : id; profAt = { box: host.getBoundingClientRect(), side: host.closest('[data-sl-now]')?.getBoundingClientRect() ?? null }; if (!prof) closeProf(); paint(); });
  }
}
/** Nature d'une étape d'outil, pour la colorer et la compter (lecture, écriture, commande, tests, délégation, web). */
const toneOf = (kind: string, text: string): play.PlayTone => {
  const k = kind.slice(5);
  return k === 'Bash' ? (TESTS.test(text) ? 'test' : 'run') : EDIT_TOOL.test(k) ? 'edit' : k === 'Agent' || k === 'Task' ? 'team' : k.startsWith('Web') ? 'web' : /^(Read|Grep|Glob|LS|BashOutput)$/.test(k) ? 'read' : 'run';
};
const stepOf = (a: { at: string; kind: string; text: string }): play.PlayStep => ({ at: ms(a.at), verb: TOOL_VERB[a.kind.slice(5)] ?? a.kind.slice(5).replace(/^mcp__/, '').replace(/__/g, ' · '), target: targetOf(a.kind, a.text), tone: toneOf(a.kind, a.text) });
const clip = (x: string | undefined, n = 1400): string => { const v = (x ?? '').trim(); return v.length > n ? `${v.slice(0, n)}…` : v; };
/** Discussion du plein écran : les mêmes messages que la colonne du Salon (les 60 derniers), plus « en train d'écrire » pendant un tour.
 *  Détail et tableau sont remplacés à chaque relecture, jamais modifiés en place : tant que ce sont les mêmes objets, le HTML ne change pas. */
let chatMemo: { d: Detail; b: BoardMsg[]; work: boolean; html: string } | null = null;
function chatOf(d: Detail, crew: Crew, work: boolean): string {
  const b = d.worktree ? S.board.get(d.worktree) ?? [] : [];
  if (chatMemo?.d === d && chatMemo.b === b && chatMemo.work === work) return chatMemo.html;
  const html = itemsOf(d, crew, b).items.slice(-120).map(i => i.html).join('') + (work ? typing(crew, d) : '');
  chatMemo = { d, b, work, html };
  return html;
}
/** Bureau en plein écran (office-play.ts) : tout ce que le module montre du fil ouvert, ou d'un fil à créer (`t` absent). */
let playGet: (() => play.PlayIn) | null = null;
function playOf(t: Thread | undefined, d: Detail | undefined, crew: Crew, ask: boolean, all: Thread[]): play.PlayIn {
  const st: office.OfficeState = t ? officeOf(t, d, crew, ask)
    : { lead: { id: crew.main.id, name: crew.main.name, role: crew.main.role, color: hexOf(crew.main.hue), state: 'idle' }, subs: [], plan: { done: 0, total: 0 }, waitingYou: false, porter: null };
  const work = t?.group === 'work';
  type More = Omit<play.PlayMember, 'id' | 'name' | 'role' | 'hue' | 'face' | 'state' | 'text'>;
  const mem = (w: Who, a: office.OfficeAgent, x: More): play.PlayMember => ({ id: w.id, name: w.name, role: w.role, hue: w.hue, face: face(w, a.state === 'done' ? 'done' : a.state === 'wait' && ask ? 'ask' : a.state === 'idle' || a.state === 'wait' ? 'idle' : 'work'), state: a.state, text: a.text ?? '', ...x });
  const said = [...(d?.actions ?? [])].reverse().find(a => a.kind === 'text');
  // Agent principal : ses étapes sont les actions d'outil de la conversation ; fichiers et lignes sont ceux du fil entier.
  const tools = (d?.actions ?? []).filter(a => a.kind.startsWith('tool:')), mt = t ? mainTok(t, d) : NO_TOK, ml = d?.lines ?? t?.s.lines;
  const counted = t ? Object.values(t.s.tools).reduce((n, v) => n + v, 0) : 0;
  const lead: More = { model: crew.main.model ?? '', on: work, t0: t ? ms(t.s.started) : 0, t1: t && !work ? ms(t.s.updated) : 0, out: mt.output, read: read(mt), steps: Math.max(counted, tools.length),
    files: (d?.files ?? t?.s.files ?? []).map(path => ({ path, add: 0, del: 0 })), add: ml?.add ?? 0, del: ml?.del ?? 0, mission: clip(t?.s.firstPrompt), report: '', trail: tools.slice(-162).map(stepOf) };
  const subOf = (id: string): More => {
    const x = d?.subagents?.find(v => v.id === id), k = x ? subTok(x) : NO_TOK;
    return { model: x ? subModel(x) : '', on: !!x?.live, t0: x ? ms(x.started) : 0, t1: x && !x.live ? ms(x.updated) : 0, out: k.output, read: read(k), steps: x?.steps ?? 0,
      files: x?.files ?? [], add: x?.lines?.add ?? 0, del: x?.lines?.del ?? 0, mission: clip(x?.prompt), report: x && !x.live ? clip(x.report, 2400) : '', trail: x?.last?.kind.startsWith('tool:') ? [stepOf(x.last)] : [] };
  };
  const door = t ? porter.routedFor(t.s.id).filter(r => r.summary).map((r): play.PlayStep => ({ at: ms(r.at), verb: r.to ? `→ ${r.to === 'principal' ? crew.main.name : r.to}` : 'Garde pour la fin du tour', target: oneLine(r.summary, 162), tone: 'door' })) : [];
  return {
    id: t ? `${t.pid}:${t.id}` : '', title: t ? nameOf(t.s) : 'Nouveau fil', state: st,
    members: [mem(crew.main, st.lead, lead), ...st.subs.flatMap(a => { const w = crew.subs.get(a.id); return w ? [mem(w, a, subOf(a.id))] : []; })],
    threads: all.filter(x => x.group === 'work' || !isArch(x)).slice(0, 16).map(x => ({ id: x.id, pid: x.pid, title: nameOf(x.s), project: scope ? '' : model.byId(x.pid)?.name ?? '', group: x.group, cur: !!t && x.pid === t.pid && x.id === t.id })),
    door, plan: t && d ? planHTML(t, d, crew) : '',
    quotas: (quota.sources().find(x => x.id === 'claudecode')?.meters ?? []).map(m => ({ label: m.label, pct: m.pct, value: m.value ?? '', reset: resetIn(m.resetsAt) })),
    working: work, ask: ask && !work, last: said ? oneLine(choices.parse(said.text).text, 280) : '', quick: QUICK,
    chat: t && d ? chatOf(d, crew, work) : '',
  };
}
function openPlay(): void {
  if (!playGet || play.isOpen()) return;
  play.open(playGet(), { send: (x, free) => { if (!root || !p || busy || curId().startsWith('run:')) return false; void send(x, false, free); return true; }, select, closed: () => { if (root?.isConnected) paint(); } });
  paint();
}
/** Sous les membres de l'onglet Team : ce que chacun a fait en dernier et ce que le portier a transmis, du plus récent au plus ancien. */
function journalHTML(t: Thread, d: Detail | undefined, crew: Crew): string {
  const rows: { at: number; w: Who; text: string }[] = [];
  for (const a of (d?.actions ?? []).slice(-60)) if (a.kind.startsWith('tool:')) { const x = doing(a.kind, a.text); if (x) rows.push({ at: ms(a.at), w: crew.main, text: x }); }
  for (const s of d?.subagents ?? []) {
    const w = crew.subs.get(s.id); if (!w) continue;
    if (s.last?.kind.startsWith('tool:')) { const x = doing(s.last.kind, s.last.text); if (x) rows.push({ at: ms(s.last.at), w, text: x }); }
    if (!s.live) rows.push({ at: ms(s.updated), w, text: s.files?.length ? `a fini · ${s.files.length} fichier${s.files.length > 1 ? 's' : ''}` : 'a fini' });
  }
  const door: Who = { name: 'Portier', role: 'accueil', hue: 'amber', id: '', base: 'Portier' };
  for (const r of porter.routedFor(t.s.id)) if (r.summary) rows.push({ at: ms(r.at), w: door, text: r.to ? `→ ${r.to === 'principal' ? crew.main.name : r.to} : ${r.summary}` : `garde pour la fin du tour : ${r.summary}` });
  const top = rows.sort((a, b) => b.at - a.at).filter((r, i, all) => i === 0 || r.text !== all[i - 1].text || r.w !== all[i - 1].w).slice(0, 8);
  if (!top.length) return '';
  return `<header><b>Journal</b><span>${top.length} dernières actions</span></header><ol>${top.map(r => `<li>${r.w.id ? avatar(r.w) : face(r.w, 'idle', 'mini')}<span><b style="--c:var(--c-${r.w.hue})">${esc(r.w.name)}</b> ${esc(oneLine(r.text, 80))}</span><time>${r.at ? hm(r.at) : ''}</time></li>`).join('')}</ol>`;
}
function nowHTML(t: Thread, d: Detail | undefined, crew: Crew, ask: boolean): string {
  const work = t.group === 'work', lastTool = [...(d?.actions ?? [])].reverse().find(a => a.kind.startsWith('tool:') && doing(a.kind, a.text));
  const line = work && lastTool ? doing(lastTool.kind, lastTool.text) : !work && d?.lines ? `+${d.lines.add} −${d.lines.del}` : '';
  const mem = (w: Who, state: string, cls: string, last: string, mood: catface.Mood): string => `<button type="button" class="sl-mem ${cls}${prof === w.id ? ' cur' : ''}" data-sl="who" data-who="${esc(w.id)}" title="Voir la fiche de ${esc(w.name)}">${face(w, mood, cls ? 'cf-live' : '')}<div><b>${esc(w.name)}${w.model ? `<em class="sl-model">${esc(w.model)}</em>` : ''}</b><small class="sl-st">${esc(state)}</small>${last ? `<small class="sl-last">${esc(last)}</small>` : ''}</div></button>`;
  const subs = [...(d?.subagents ?? [])].sort((a, b) => Number(b.live) - Number(a.live) || ms(b.updated) - ms(a.updated));
  const rows = [mem(crew.main, work ? 'travaille' : ask ? 'attend ta réponse' : 'a fini', work ? 'on' : ask ? 'ask' : '', line, work ? 'work' : ask ? 'ask' : 'done'), ...subs.map(s => {
    const w = crew.subs.get(s.id); if (!w) return '';
    const l = s.live ? subNow(s) : s.files?.length ? `${s.files.length} fichier${s.files.length > 1 ? 's' : ''} touché${s.files.length > 1 ? 's' : ''}` : '';
    return mem(w, s.live ? 'travaille' : 'a fini', s.live ? 'on' : '', l, s.live ? 'work' : 'sleep');
  })].join('');
  // Codex : les réglages de sous-agents sont ceux des agents Studio (Claude Code), sans effet sur un fil Codex.
  if (isCodex(t)) return `${rows}`;
  return `${rows}<button type="button" class="btn btn-ghost sl-set" data-sl="team" title="${esc(subagents.HINT)}">${icon('gear')}<span>${esc(subagents.label(S.pid))}</span></button>`;
}
// ---------- Vue Technique de la colonne (même colonne que « En ce moment », autre lecture des mêmes données) ----------
// Sobre et typographique, avec les styles `.lv-*` de css/pulse.css (suivi en direct de l'onglet Claude Code) : ce que
// l'agent fait maintenant (verbe + cible en chasse fixe), un chrono, ses dernières actions, ses derniers fichiers +/−.
// Rien de nouveau n'est lu : actions de la conversation ouverte et sous-agents viennent de `S.detail`.
const TOOL_VERB: Record<string, string> = { Read: 'Lit', Grep: 'Cherche', Glob: 'Cherche', LS: 'Liste', WebFetch: 'Consulte', WebSearch: 'Cherche', Edit: 'Modifie', MultiEdit: 'Modifie', NotebookEdit: 'Modifie', Write: 'Écrit', Bash: 'Lance', BashOutput: 'Lit la sortie', Task: 'Délègue', Agent: 'Délègue' };
const FILE_TOOL = /^(Read|Edit|MultiEdit|Write|NotebookEdit)$/, EDIT_TOOL = /^(Edit|MultiEdit|Write|NotebookEdit)$/;
const amount = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const shortPath = (f: string): string => f.trim().split('/').filter(Boolean).slice(-2).join('/') || f;
/** Cible d'une action : chemin raccourci pour un fichier, première ligne de la commande sinon. */
const targetOf = (kind: string, text: string): string => FILE_TOOL.test(kind.slice(5)) ? shortPath(text) : oneLine(kind === 'tool:Bash' ? noCd(text) : text, 120);
/** Commande sans son « cd <dossier> && » ou « cd <dossier>; » de tête : l'agent la répète à chaque appel, elle masquait la vraie commande. */
const noCd = (c: string): string => c.replace(/^\s*(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*)+/, '') || c;
/** Chrono : le texte est posé par `tickClocks` (après chaque rendu, puis chaque seconde) ; `t1` = 0 tant que ça travaille. */
const clockHTML = (t0: number, t1: number): string => t0 ? `<time class="lv-clock" data-t0="${t0}" data-t1="${t1}"${t1 ? '' : ' data-live'}></time>` : '';
const clockText = (s: number): string => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
/** Étape en cours : verbe + cible. */
function stepHTML(working: boolean, last: { kind: string; text: string } | undefined, idle: string): string {
  const tool = last?.kind.startsWith('tool:') ? last.kind.slice(5) : '';
  const verb = working ? (tool ? TOOL_VERB[tool] ?? 'Travaille' : last?.kind === 'text' ? 'Répond' : 'Prépare') : idle;
  const tg = working && last && tool ? targetOf(last.kind, last.text) : '';
  return `<span class="lv-now"><i class="lv-dot"></i><b>${esc(verb)}</b>${tg ? `<code title="${esc(tg)}">${esc(tg)}</code>` : ''}</span>`;
}
/** Matière de l'onglet Code (codeview.ts) : copie du fil, contenus écrits (Write, puis Edit appliqués dessus) pour les
 *  fichiers nouveaux non suivis, fichiers touchés du plus récent au plus ancien, et une signature qui change à chaque écriture. */
function codeIn(t: Thread, d: Detail, crew: Crew): CodeIn {
  const writes = new Map<string, string>(), order: string[] = [];
  let n = 0, at = '';
  for (const a of d.actions) {
    if (!a.kind.startsWith('tool:') || !EDIT_TOOL.test(a.kind.slice(5))) continue;
    const f = a.file || a.text; if (!f) continue;
    n++; at = a.at;
    const i = order.indexOf(f); if (i >= 0) order.splice(i, 1); order.unshift(f);
    if (a.kind === 'tool:Write' && typeof a.new === 'string') writes.set(f, a.new);
    else if (writes.has(f) && a.old && typeof a.new === 'string') writes.set(f, (writes.get(f) ?? '').replace(a.old, () => a.new ?? ''));
  }
  const subs = (d.subagents ?? []).map(s => `${s.id}:${(s.files ?? []).map(f => `${f.path}${f.add}/${f.del}`).join(',')}`).join(';');
  const wt = d.worktree || t.s.worktree || '', work = t.group === 'work';
  // Fichiers en cours d'écriture : le dernier du principal tant qu'il travaille, et ceux des sous-agents encore actifs.
  const live = [...(work && order[0] ? [order[0]] : []), ...(d.subagents ?? []).filter(s => s.live).flatMap(s => (s.files ?? []).map(f => f.path))];
  return { wt, sig: `${wt}|${n}|${at}|${subs}`, tech: stripHTML(t, d, crew), writes, touched: order, live, busy: work };
}
/** Bande d'activité de l'onglet Code : une puce par agent (chat, nom, étape, chrono), ceux qui travaillent d'abord. */
function stripHTML(t: Thread, d: Detail, crew: Crew): string {
  const work = t.group === 'work', acts = d.actions, lp = acts.map(a => a.kind).lastIndexOf('prompt'), last = acts[acts.length - 1];
  const t0 = ms(acts[lp]?.at) || ms(t.s.started), t1 = work ? 0 : ms(last?.at) || t0;
  const chip = (w: Who, on: boolean, step: string, clock: string): string => `<div class="lv cv-who" data-state="${on ? 'work' : 'done'}">${face(w, on ? 'work' : 'done')}<b>${esc(w.name)}</b>${step}${clock}</div>`;
  const subs = [...(d.subagents ?? [])].sort((a, b) => Number(b.live) - Number(a.live) || ms(b.updated) - ms(a.updated));
  const rows = [{ on: work, html: chip(crew.main, work, stepHTML(work, last, acts.length ? 'Terminé' : 'Prêt'), clockHTML(t0, t1)) },
    ...subs.map(s => { const w = crew.subs.get(s.id), s0 = ms(s.started); return { on: s.live, html: w ? chip(w, s.live, stepHTML(s.live, s.last, 'Terminé'), clockHTML(s0, s.live ? 0 : ms(s.updated) || s0)) : '' }; })];
  return rows.filter(r => r.on).concat(rows.filter(r => !r.on)).map(r => r.html).join('');
}
/** Squelette de la colonne : la place est tenue (avatars, lignes) le temps que le fil démarre ou que sa lecture arrive. */
const skelHTML = (k: 'team' | 'tech'): string => k === 'team'
  ? `<div class="sl-skel" aria-busy="true" aria-label="Chargement">${[72, 54].map((w, i) => `<div class="sl-skel-mem" style="--i:${i}"><i class="sl-skel-av"></i><div><i style="width:${w}%"></i><i style="width:${w - 18}%"></i></div></div>`).join('')}</div>`
  : `<div class="sl-skel" aria-busy="true" aria-label="Chargement">${[64, 88, 46].map((w, i) => `<i style="width:${w}%;--i:${i}"></i>`).join('')}</div>`;
/** Onglet Team de la colonne de droite, sous la scène du bureau : membres puis journal (Code et Aperçu sont peints par design.ts, dans [data-sl-design]). */
const colHTML = (team: string, journal = ''): string => `<section class="sl-team" aria-label="Équipe">${team}</section>${journal ? `<section class="sl-ojr" aria-label="Journal de l’équipe">${journal}</section>` : ''}`;
/** Onglets de la colonne de droite, avec l'équipe en pastilles (on garde « qui travaille » sous les yeux depuis Code ou Aperçu). */
function tabsHTML(t: Thread, d: Detail | undefined, crew: Crew, shots: number, pages: number): string {
  const n = d?.worktree && p ? design.codeCount(p, d.worktree) : -1;
  const tab = (v: ColTab, label: string, extra = ''): string => `<button type="button" role="tab" data-sl="ctab" data-v="${v}" aria-selected="${colTab === v}">${label}${extra}</button>`;
  const work = t.group === 'work', faces = [crew.main, ...crew.subs.values()].slice(0, 4).map(w => face(w, work ? 'work' : 'idle')).join('');
  const full = colTab === 'team' ? `<button type="button" class="btn sl-play" data-sl="play" title="Travailler depuis le bureau, en plein écran">${icon('gamepad')}<span>Plein écran</span></button>` : '';
  const big = colTab !== 'team' ? `<button type="button" class="icon-btn sl-wide" data-sl="wide" aria-pressed="${wide}" title="${wide ? 'Réduire (Échap)' : 'Agrandir par-dessus la discussion'}" aria-label="${wide ? 'Réduire' : 'Agrandir'}">${icon(wide ? 'x' : 'focus')}</button>` : '';
  return `<div class="sl-ctabs-row" role="tablist" aria-label="Colonne de droite">${tab('team', 'Team')}${tab('code', 'Code', n > 0 ? `<span>${n}</span>` : '')}${tab('look', 'Aperçu', shots ? `<span>${shots}</span>` : '')}${pages ? tab('art', 'Pages', `<span>${pages}</span>`) : ''}${p && infra.knownServers(p.id).length ? tab('mon', 'Serveur') : ''}</div><span class="sl-cfaces" aria-hidden="true">${colTab === 'team' ? '' : faces}</span>${full}${big}`;
}
// Seul le chrono tourne, une fois par seconde : et seulement colonne visible, fenêtre au premier plan, agent au travail.
let techTimer: ReturnType<typeof setInterval> | undefined;
function tickClocks(): void {
  if (!root) return;
  const now = Date.now();
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(':is([data-sl-now], [data-sl-design]) time[data-t0]'))) {
    const t0 = Number(el.dataset.t0), t1 = Number(el.dataset.t1) || now, txt = clockText(Math.max(0, Math.round((t1 - t0) / 1000)));
    if (el.textContent !== txt) el.textContent = txt;
  }
}
function syncClock(): void {
  const on = root !== null && root.isConnected && !document.hidden && !!root.querySelector(`${teamShown(root) ? '[data-sl-now] time[data-live], ' : ''}[data-sl-design]:not([hidden]) time[data-live]`);
  if (on && techTimer === undefined) techTimer = setInterval(() => { if (root?.isConnected) tickClocks(); else syncClock(); }, 1000);
  else if (!on && techTimer !== undefined) { clearInterval(techTimer); techTimer = undefined; }
}
document.addEventListener('visibilitychange', () => { syncClock(); if (!document.hidden) tickClocks(); });
/** Modèle prévu pour un sous-agent : celui que lui donne l'équipe du projet, sinon celui de l'équipe, sinon celui de l'agent. */
function subModel(s: SubAgent): string {
  const t = saved.team(S.pid), m = t.members.find(x => x.name === s.type)?.model || t.model;
  return m ? family(m) : '';
}
const plural = (n: number, w: string): string => `${n} ${w}${n > 1 ? 's' : ''}`;
/** Fiche d'un agent du fil : qui il est, sur quel modèle, ce qu'on lui a confié, ce qu'il fait et ce qu'il a rendu. */
function profHTML(t: Thread, d: Detail | undefined, crew: Crew, ask: boolean): string {
  const main = prof === 'main', s = main ? undefined : d?.subagents?.find(x => x.id === prof), w = main ? crew.main : crew.subs.get(prof);
  if (!w || (!main && !s)) return '';
  const work = t.group === 'work', on = main ? work : !!s?.live;
  const state = main ? (work ? 'travaille' : ask ? 'attend ta réponse' : 'a fini') : on ? 'travaille' : 'a fini';
  const last = main ? [...(d?.actions ?? [])].reverse().find(a => a.kind.startsWith('tool:') && doing(a.kind, a.text)) : s?.last;
  const now = on && last ? doing(last.kind, last.text) || 'réfléchit' : '';
  const tune = main ? saved.ofSession(t.id) : null;
  const model = main ? w.model || (tune?.model && tune.model !== AUTO ? family(tune.model) : '') : s ? subModel(s) || `comme ${crew.main.name}` : '';
  const files = main ? (d?.files ?? t.s.files) : (s?.files ?? []).map(f => f.path);
  const lines = main ? d?.lines ?? t.s.lines : s?.lines;
  const started = ms(main ? t.s.started : s?.started), steps = main ? 0 : s?.steps ?? 0;
  const mission = (main ? t.s.firstPrompt : s?.prompt) ?? '';
  const tok = main ? mainTok(t, d) : s ? subTok(s) : NO_TOK, time = main ? mainTook(t) : s ? subTook(s) : '';
  const facts = [model ? `<span><small>Modèle</small><b>${esc(model)}</b></span>` : '', started ? `<span><small>${main ? 'Fil ouvert' : 'Parti'}</small><b>${esc(hm(started))}</b></span>` : '',
    time ? `<span><small>Durée</small><b>${esc(time)}</b></span>` : '',
    steps ? `<span><small>Étapes</small><b>${steps}</b></span>` : '', files.length ? `<span><small>Fichiers</small><b>${files.length}${lines && (lines.add || lines.del) ? ` <i class="sl-add">+${lines.add}</i> <i class="sl-del">−${lines.del}</i>` : ''}</b></span>` : '',
    tok.output || read(tok) ? `<span title="${esc(tokTip(tok))}"><small>Tokens écrits</small><b>${usage.fmt(tok.output)}</b></span>` : '',
    main && crew.subs.size ? `<span><small>Équipe</small><b>${plural(crew.subs.size, 'agent')}</b></span>` : ''].join('');
  const fl = files.slice(0, 6).map(f => `<code title="${esc(f)}">${esc(f.split('/').pop() ?? f)}</code>`).join('') + (files.length > 6 ? `<small>+${files.length - 6}</small>` : '');
  const helpers = main ? [...crew.subs.values()].map(x => `<button type="button" class="sl-chip" style="--c:var(--c-${x.hue})" data-sl="who" data-who="${esc(x.id)}">${esc(x.name)}</button>`).join('') : '';
  return `<header>${avatar({ ...w, id: '' }, true, on ? 'work' : main && ask ? 'ask' : main ? 'done' : 'sleep', true)}<div><b>${esc(w.name)}</b><small>${esc(w.role || 'agent')}</small></div>${w.base === 'Codex' ? '' : `<button type="button" class="sl-x" data-sl="rename" data-base="${esc(w.base)}" title="Renommer" aria-label="Renommer ${esc(w.name)}">${icon('pencil')}</button>`}<button type="button" class="sl-x" data-sl="unprof" aria-label="Fermer">${icon('x')}</button></header>
    <p class="sl-pf-st${on ? ' on' : main && ask ? ' ask' : ''}"><i class="sl-dot${on ? ' work' : main && ask ? ' mine' : ''}"></i>${esc(state)}${now ? ` · ${esc(now)}` : ''}</p>
    ${facts ? `<div class="sl-pf-facts">${facts}</div>` : ''}
    ${mission ? `<details class="sl-pf-mis"><summary><small>${main ? 'Ta consigne' : `Confié par ${esc(crew.main.name)}`}</small><span>${esc(oneLine(mission, 140))}</span></summary><div class="sl-brief">${esc(mission)}</div></details>` : ''}
    ${fl ? `<div class="sl-pf-files">${fl}</div>` : ''}
    ${helpers ? `<div class="sl-pf-team"><small>Travaille avec</small>${helpers}</div>` : ''}
    ${s?.report && !s.live ? `<p class="sl-pf-rep"><small>Compte rendu</small>${esc(oneLine(s.report, 160))}</p>` : ''}
    <div class="sl-pf-a"><button type="button" class="btn" data-sl="mention" data-name="${esc(w.name)}">@ Écrire à ${esc(w.name)}</button>${s?.report && !s.live ? `<button type="button" class="btn btn-ghost" data-sl="toreport" data-who="${esc(prof)}">Lire</button>` : ''}${main && !t.id.startsWith('run:') ? `<button type="button" class="btn btn-ghost" data-sl="tech" data-id="${esc(t.id)}">${icon('terminal')}Étapes</button>` : `<button type="button" class="btn btn-ghost" data-sl="team">${icon('gear')}Équipe</button>`}</div>`;
}
/** Place la fiche sous (ou au-dessus de) l'élément cliqué, dans le cadre du Salon (positions lues au clic). */
function placeProf(box: HTMLElement): void {
  if (!root || !profAt) return;
  const r = root.getBoundingClientRect(), a = profAt.box, side = profAt.side, w = box.offsetWidth, h = box.offsetHeight;
  // Depuis le panneau Équipe : la fiche s'ouvre à sa gauche, à hauteur de la ligne cliquée.
  if (side) { box.style.left = `${Math.max(8, side.left - r.left - w - 8)}px`; box.style.top = `${Math.max(8, Math.min(a.top - r.top, r.height - h - 8))}px`; return; }
  const left = Math.max(8, Math.min(a.left - r.left, r.width - w - 8));
  let top = a.bottom - r.top + 6; if (top + h > r.height - 8) top = Math.max(8, a.top - r.top - h - 6);
  box.style.left = `${left}px`; box.style.top = `${top}px`;
}
function closeProf(): void {
  prof = ''; profAt = null;
  const box = root?.querySelector<HTMLElement>('[data-sl-prof]'); if (box) { box.hidden = true; box.replaceChildren(); }
  root?.querySelectorAll('.sl-mem.cur').forEach(x => x.classList.remove('cur'));
}
const SUGGEST: [string, string, 'edit' | 'read'][] = [['Corriger un bug', 'Corrige ce bug : ', 'edit'], ['Ajouter une fonction', 'Ajoute ', 'edit'], ['Relire le travail récent', 'Relis les derniers changements et signale ce qui cloche.', 'read'], ['M’expliquer le code', 'Explique-moi comment fonctionne ', 'read']];
const emptyHTML = (name: string, first: boolean): string => `<div class="sl-empty">${avatar({ ...persona('principal'), name: alias('Moka'), look: 'Moka', id: '', base: 'Moka' }, true, 'idle', true)}<h3>${first ? `Des agents pour ${esc(name)}` : 'Nouveau fil'}</h3><p>Dis ce que tu veux faire : <span>${esc(alias('Moka'))}</span> prend la consigne, répartit le travail et te prévient quand c’est prêt.</p><div class="sl-sugg">${SUGGEST.map(([l, t, m]) => `<button type="button" class="sl-chip" data-sl="suggest" data-text="${esc(t)}" data-mode="${m}">${esc(l)}</button>`).join('')}</div><p class="sl-faint">Les fils de ${esc(name)} restent ici : rien ne se mélange avec les autres projets.</p></div>`;

// ---------- Rendu ----------
/** Mouvement coupé (réglage de l'app ou du système) : défilement direct. */
const calm = (): boolean => document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const grow = (ta: HTMLTextAreaElement): void => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 200)}px`; pin(ta.closest('.sl-center')?.querySelector<HTMLElement>('[data-sl-feed]')); };
/** Le fil lu jusqu'en bas y reste quand il rétrécit (champ qui grandit, pièces jointes, indice) : sans quoi le dernier message,
 *  souvent la question qui attend, passe sous le champ. `bottomed` est tenu à jour au défilement. */
const bottomed = new WeakMap<HTMLElement, boolean>();
const watched = new WeakSet<HTMLElement>();
const feedRO = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(es => { for (const e of es) { const f = e.target as HTMLElement; if (bottomed.get(f) !== false) f.scrollTop = f.scrollHeight; } });
const pin = (f: HTMLElement | null | undefined): void => {
  if (!f || watched.has(f)) return; watched.add(f); feedRO?.observe(f);
  f.addEventListener('scroll', () => bottomed.set(f, f.scrollHeight - f.scrollTop - f.clientHeight < 60), { passive: true });
};
/** Le bouton d'envoi s'allume dès qu'il y a quelque chose à envoyer. */
const ready = (): void => { const f = root?.querySelector('.sl-comp'); f?.classList.toggle('sl-ready', !!root?.querySelector<HTMLTextAreaElement>('.sl-comp textarea')?.value.trim() || attach.count(f as Element) > 0); };
/** Place de chaque fil dans la liste, avant qu'elle soit redessinée. */
const rowTops = (list: HTMLElement): Map<string, number> => new Map(Array.from(list.querySelectorAll<HTMLElement>('.sl-row'), x => [x.dataset.id ?? '', x.getBoundingClientRect().top]));
/** Liste redessinée : un fil qui change de place y glisse (il remonte quand il se remet au travail), un nouveau apparaît. */
function glide(list: HTMLElement, tops: Map<string, number>): void {
  if (calm() || !tops.size) return;
  const k = document.documentElement.dataset.motion === 'subtle' ? .7 : 1;
  for (const x of list.querySelectorAll<HTMLElement>('.sl-row')) {
    const was = tops.get(x.dataset.id ?? ''), dy = was === undefined ? 0 : was - x.getBoundingClientRect().top;
    if (was === undefined) x.animate([{ opacity: 0, translate: '-8px 0' }, { opacity: 1, translate: '0 0' }], { duration: 240 * k, easing: 'cubic-bezier(.2,.8,.2,1)' });
    else if (Math.abs(dy) > 1) x.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 320 * k, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}
/** Fin du dernier défilement doux vers le bas du fil (performance.now()). */
let glideEnd = 0;
/** Ancrage en bas après une bascule de fil (critique d'OpenBot : le fil s'ouvrait haut puis descendait) : jusqu'à `snapUntil`,
 *  ou tant que le fil n'est pas lu (`snapWait`), ce qui arrive se pose en bas d'un coup, sans défilement doux ni entrée animée. */
const SNAP_MS = 1200;
let snapUntil = 0, snapWait = false;
/** État de la carte de résultat au dernier rendu (voir `paint`) : son apparition ou son changement d'état la fait défiler à l'écran. */
let resSig = '';
function paint(): void {
  if (!root || !p) return;
  focus(); syncMode();
  const th = threads(), all = listThreads(), id = curId(th), cur = th.find(t => t.id === id), d = id ? S.detail.get(id) : undefined;
  // Choix automatique : on s'y tient (en mémoire seulement), sinon la vue saute vers chaque fil qui se met à bouger.
  if (id && S.loaded && !chosen.has(p.id)) chosen.set(p.id, id);
  const feed = need('[data-sl-feed]', root), ta = need<HTMLTextAreaElement>('.sl-comp textarea', root), key = `${p.id}/${id}`; pin(feed);
  // Un fil lu n'est plus « à toi » (sauf s'il y a une copie à publier, voir `threads`).
  if (cur && cur.group !== 'work' && (seen[cur.id] ?? 0) < cur.act) { seen[cur.id] = cur.act; keepSeen(); }
  // Autre fil : le brouillon du précédent est gardé, celui-ci est repris, le fil repart du bas.
  const switched = key !== shown;
  if (switched) {
    if (shown) drafts.set(shown, ta.value);
    ta.value = drafts.get(key); grow(ta); shown = key; feed.replaceChildren(); closeProf(); setTune(id, p.id);
    const form = need<HTMLFormElement>('.sl-comp', root); form.dataset.atKey = `salon:${key}`; attach.sync(form); // les images jointes restent à leur fil
    const m = sel('mode'); if (m && ta.value) m.value = drafts.mode(key);
    // Le fil entier entre d'un bloc (pas message par message : ce n'est pas du neuf).
    feed.classList.remove('sl-enter'); void feed.offsetWidth; feed.classList.add('sl-enter');
    snapUntil = performance.now() + SNAP_MS; snapWait = !!id && !d;
  }
  techId = cur && !cur.id.startsWith('run:') && !isCodex(cur) ? cur.id : '';
  const list = need('[data-sl-list]', root), tops = rowTops(list);
  // Mise à jour sur place : une heure relative qui change ne recrée pas la liste (pastilles « au travail » qui repartiraient de zéro).
  if (morphIfChanged(list, listHTML(all, id))) glide(list, tops);
  morphIfChanged(need('[data-sl-filt]', root), filtHTML(all));
  const tools = sideToolsHTML(all); morphIfChanged(need('[data-sl-tools]', root), tools);
  for (const b of root.querySelectorAll<HTMLElement>('[data-sl-projbtn]')) paintIfChanged(b, b.classList.contains('sl-proj-mini') ? projIcons.tile(p) : scope ? `${projIcons.tile(p)}<span>${esc(p.name)}</span>${icon('chevron')}` : `<i class="sl-all" aria-hidden="true">${icon('star')}</i><span>Tous les projets</span>${icon('chevron')}`);
  const nb = need('[data-sl-n]', root), nt = String(all.filter(t => !isArch(t)).length); if (nb.textContent !== nt) nb.textContent = nt;
  let ask = false, crew: Crew | null = null, blocks: Block[];
  if (cur) { crew = crewOf(d?.subagents ?? [], d?.models ?? cur.s.models, isCodex(cur)); const r = blocksOf(cur, d, crew); blocks = r.blocks; ask = r.ask; }
  else if (opening?.pid === p.id) { const c0 = crewOf([], []); blocks = [{ key: `me|p|${opening.at}`, html: msgHTML(c0.me, opening.at, plain(opening.text) + picsNote(opening.pics), { cls: 'sending', tag: 'envoi…' }) }, { key: 'working', html: typing(c0, undefined) }]; }
  else blocks = [{ key: 'empty', html: emptyHTML(p.name, !th.length) }];
  // Un défilement doux vers le bas encore en route compte comme « en bas » : un bloc arrivé entre-temps (carte de livraison) le suit.
  const end = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60 || performance.now() < glideEnd;
  const before = switched ? null : new Set(Array.from(feed.children, x => (x as HTMLElement).dataset.k));
  const changed = syncFeed(feed, blocks);
  pub.after(feed);
  choices.restore(feed);
  attach.hydrate(feed, p.id);
  // Seuls les blocs vraiment nouveaux s'animent (un bloc redessiné garde sa place sans rejouer son entrée).
  // Un message « envoi… » remplacé par sa version écrite par le Mac n'est pas du neuf : il ne rejoue pas son entrée.
  const now = new Set(Array.from(feed.children, x => (x as HTMLElement).dataset.k));
  let fresh = 0, confirmed = before ? [...before].filter(k => k?.startsWith('me|p|') && !now.has(k)).length : 0;
  // Juste après la bascule, l'historique qui arrive (fil lu du disque) n'est pas du neuf : ni entrée animée, ni défilement doux.
  const snap = !switched && performance.now() < snapUntil + (snapWait ? 8000 : 0);
  // Fil pas encore lu à la bascule : la fenêtre court jusqu'à son arrivée, plus un court délai (images, cartes qui se posent).
  if (snapWait && d) { snapWait = false; snapUntil = Math.max(snapUntil, performance.now() + 400); }
  if (before && !snap) for (const x of Array.from(feed.children) as HTMLElement[]) if (!before.has(x.dataset.k)) {
    if (confirmed && x.classList.contains('me')) { confirmed--; continue; }
    x.classList.add('sl-new', 'cf-hop'); fresh++;
  }
  if (switched || (snap && changed && end)) feed.scrollTop = feed.scrollHeight;
  else if (changed && end) { feed.scrollTo({ top: feed.scrollHeight, behavior: calm() ? 'auto' : 'smooth' }); glideEnd = performance.now() + 700; }
  else if (fresh && !end) need('[data-sl-down]', root).hidden = false;
  if (switched) need('[data-sl-down]', root).hidden = true;
  // Carte de résultat qui apparaît ou change d'état (prêt à publier → publication → PR ouverte) : on la montre en entier même si
  // le fil n'était pas tout en bas, sans quoi elle reste sous le champ, comme cachée derrière.
  const rk = feed.querySelector<HTMLElement>('[data-k="result"]');
  const sig = rk ? `${key}|${rk.querySelector('.sl-pill')?.textContent ?? ''}|${rk.querySelector('.sl-pub') ? 1 : 0}` : '';
  if (rk && sig !== resSig && !switched) { rk.scrollIntoView({ block: 'nearest', behavior: calm() || snap ? 'auto' : 'smooth' }); glideEnd = performance.now() + 700; need('[data-sl-down]', root).hidden = true; }
  resSig = sig;
  // Captures citées dans le fil (messages de l'agent principal et comptes rendus) : la matière de la vue Design.
  const shots = shotsOf(d, crew);
  const head = need('[data-sl-head]', root);
  morphIfChanged(head, headHTML(cur, crew, ask));
  head.querySelector('[data-sl="now"]')?.setAttribute('aria-pressed', String(teamShown(root)));
  // Un filet court sous la barre tant que l'équipe travaille ; la vue Design remplace la discussion sans la démonter.
  need('[data-sl-live]', root).classList.toggle('on', cur?.group === 'work');
  const consH = cur && crew ? consHTML(cur, d, crew) : '';
  morphIfChanged(need('[data-sl-cons]', root), consH);
  // Colonne de droite : Équipe puis Technique. Squelette tant que le fil démarre ; quand le vrai contenu
  // remplace le squelette, il entre une fois en fondu (pas à chaque mise à jour).
  // Onglets Code et Aperçu : la vue design.ts, dessinée seulement colonne visible (le cadre du site n'est jamais rechargé).
  // Onglet Pages : seulement si le fil a au moins une page ; sinon (fil changé, page disparue) on retombe sur Team, comme Serveur.
  const pages = cur ? pagesOf(cur, d) : [];
  const col = need<HTMLElement>('[data-sl-team]', root), skel = !(cur && crew), wasSkel = col.dataset.skel === '1', ct = skel || (colTab === 'mon' && !infra.knownServers(p.id).length) || (colTab === 'art' && !pages.length) ? 'team' : colTab;
  morphIfChanged(need('[data-sl-ctabs]', root), cur && crew ? tabsHTML(cur, d, crew, shots.length, pages.length) : '');
  const colH = cur && crew ? colHTML(nowHTML(cur, d, crew, ask), journalHTML(cur, d, crew)) : opening?.pid === p.id ? colHTML(skelHTML('team')) : '';
  need<HTMLElement>('[data-sl-ccol]', root).hidden = ct !== 'team';
  if (morphIfChanged(col, colH) && wasSkel && !skel && !calm()) { col.classList.remove('sl-reveal'); void col.offsetWidth; col.classList.add('sl-reveal'); }
  col.dataset.skel = skel ? '1' : '';
  const mn = need<HTMLElement>('[data-sl-mon]', root); mn.hidden = ct !== 'mon';
  if (ct === 'mon' && teamShown(root)) monitor.mount(mn, p, () => { if (root?.isConnected) paint(); }); else monitor.stop();
  const af = need<HTMLElement>('[data-sl-art]', root); af.hidden = ct !== 'art';
  if (ct === 'art') paintIfChanged(af, artifacts.html(pages, !d, d?.message ?? ''));
  const dz = need<HTMLElement>('[data-sl-design]', root), isDz = ct === 'code' || ct === 'look'; dz.hidden = !isDz;
  // La scène du bureau ouvre l'onglet Team. Plein écran ouvert : celle de la colonne est démontée (une seule boucle de dessin), le module reçoit l'état du fil.
  const pc = crew ?? crewOf([], []);
  playGet = () => playOf(cur, d, pc, ask, all);
  if (play.isOpen()) play.update(playGet());
  officeIn(need<HTMLElement>('[data-sl-office]', root), ct === 'team' && !play.isOpen() && teamShown(root) && cur && crew ? officeOf(cur, d, crew, ask) : null);
  if (isDz && teamShown(root)) design.paint(dz, p, shots, () => { if (root?.isConnected) paint(); }, `${cur?.id ?? ''}:${cur?.group === 'work' ? 1 : 0}`, cur && d && crew ? codeIn(cur, d, crew) : undefined, ct === 'code' ? 'code' : 'look');
  root.classList.toggle('sl-wide', wide && ct !== 'team');
  if (cur && crew) tickClocks();
  syncClock();
  // La fiche ouverte suit l'état de l'agent ; elle se ferme si l'agent n'est plus dans le fil.
  const pb = need<HTMLElement>('[data-sl-prof]', root), ph2 = prof && cur && crew ? profHTML(cur, d, crew, ask) : '';
  if (!ph2) { if (prof) closeProf(); } else { const first = pb.hidden; if (paintIfChanged(pb, ph2) || first) { pb.hidden = false; placeProf(pb); } }
  root.classList.toggle('sl-solo', !cur && opening?.pid !== p.id);
  // Fil Codex : pas de champ (Studio ne parle qu'à Claude Code), une ligne qui dit où le reprendre.
  const cx = isCodex(cur); need<HTMLFormElement>('.sl-comp', root).hidden = cx; need('[data-sl-codex]', root).hidden = !cx;
  // Le champ : seul son habillage change, jamais le texte.
  const isNew = !cur, ph = isNew ? 'Dis à l’équipe ce que tu veux faire…' : `Écris à ${crew?.main.name ?? alias('Moka')}…`;
  if (ta.placeholder !== tr(ph)) ta.placeholder = ph;
  need('[data-sl-mode]', root).hidden = !isNew;
  // Où travailler : proposé pour un nouveau fil quand le projet a un serveur (les mêmes choix que l'onglet Claude Code).
  const mc = sel('machine');
  paintVps();
  // Pied replié de la colonne : caché quand il n'a rien à offrir (ni rangement, ni VPS, ni consommation).
  const sx = need<HTMLElement>('[data-sl-x]', root), sxOff = !tools && !consH && !!root.querySelector<HTMLElement>('[data-sl-vps]')?.hidden;
  if (sx.hidden !== sxOff) sx.hidden = sxOff;
  if (bridge.local() && !infra.knownServers(p.id).length && !listed.has(p.id)) { listed.add(p.id); const q = p; void infra.list(q).then(r => { if (r.servers.length && root?.isConnected && p === q) paint(); }).catch(() => undefined); }
  if (mc) {
    const html = machineOptions(p);
    if (mc.dataset.h !== html) { mc.innerHTML = html; mc.dataset.h = html; }
    mc.hidden = !isNew || !infra.knownServers(p.id).length;
    const form = need<HTMLFormElement>('.sl-comp', root), far = !mc.hidden && mc.value.startsWith('server');
    if (form.classList.contains('on-server') !== far) { form.classList.toggle('on-server', far); attach.sync(form); }
  }
  showAuto(); ready();
  const busyNow = !isNew && cur?.group === 'work' && !isCodex(cur) && !cur.id.startsWith('run:'), fb = root.querySelector<HTMLElement>('[data-sl-force]');
  if (fb && fb.hidden === busyNow) fb.hidden = !busyNow;
  // Agent au travail : la ligne courte ne paraît que si un message attend (tapé, ou déjà en file) — classes sl-ready / sl-queued, css/salon.css.
  // L'explication longue passe en infobulle.
  const nq = busyNow ? S.queued.filter(x => x.session === id).length : 0, cf = need<HTMLFormElement>('.sl-comp', root);
  if (cf.classList.contains('sl-queued') !== nq > 0) cf.classList.toggle('sl-queued', nq > 0);
  const hint = need('[data-sl-hint]', root), ht = !busyNow ? '' : nq > 1 ? `${nq} en file, partent à la fin du tour · ⇧⌘↵ pour forcer` : 'En file, part à la fin du tour · ⇧⌘↵ pour forcer';
  if (hint.textContent !== tr(ht)) hint.textContent = ht;
  const htt = busyNow ? 'Ton message attend la fin de son tour. « Forcer » (⇧⌘↵) : le portier le lui glisse pendant son tour, sans le couper.' : '';
  if (hint.title !== tr(htt)) hint.title = htt;
}

// ---------- Modèle et effort ----------
/** Réglage du fil : celui de la conversation s'il a été choisi sur cet appareil, sinon le défaut du projet. */
const tuneFor = (id: string, pid = S.pid): saved.Choice => (id && !id.startsWith('run:') ? saved.ofSession(id) : null) ?? saved.defaults(pid);
const sel = (n: string): HTMLSelectElement | null => root?.querySelector<HTMLSelectElement>(`.sl-comp select[name=${n}]`) ?? null;
function setTune(id: string, pid: string): void {
  const c = tuneFor(id, pid), m = sel('model'), e = sel('effort');
  if (m) m.innerHTML = models(c.model);
  if (e) e.value = EFFORTS.some(x => x[0] === c.effort) ? c.effort : '';
  // Modèles Ollama du Mac : la liste arrive après coup, on repeint sans perdre le choix en cours.
  void loadLocalModels(() => { const s = sel('model'); if (s) s.innerHTML = models(s.value); });
}
/** Liste des modèles du champ, « Auto » en un mot (la place est comptée). */
const models = (cur: string): string => modelOptions(cur, false).replace('>Auto (selon la consigne)<', '>Auto<');
const picked = (): saved.Choice => ({ model: sel('model')?.value ?? '', effort: sel('effort')?.value ?? '' });
/** « Auto » n'est jamais envoyé : remplacé par le modèle (et l'effort) qui suffit à ce message. */
function resolved(text: string, isReply: boolean): saved.Choice {
  const c = picked(); if (c.model !== AUTO) return c;
  const a = pickFor(text, { read: sel('mode')?.value === 'read', reply: isReply });
  return a.keep ? { model: '', effort: c.effort } : { model: a.model, effort: c.effort || a.effort };
}
function showAuto(): void {
  const box = root?.querySelector<HTMLElement>('[data-sl-auto]'), text = root?.querySelector<HTMLTextAreaElement>('.sl-comp textarea')?.value.trim() ?? ''; if (!box) return;
  const on = picked().model === AUTO && !!text, id = curId();
  let t = ''; if (on) { const a = pickFor(text, { read: sel('mode')?.value === 'read', reply: !!id }), l = autoLabel(a); t = a.keep ? 'modèle du fil' : `${l.model}${picked().effort ? '' : ` · ${l.effort}`}`; box.title = `Auto : ${a.why}`; }
  if (box.textContent !== tr(t)) box.textContent = t;
  box.hidden = !on;
}

/** Envoi : le texte s'envole du champ vers le fil (un fantôme qui monte et s'efface), le champ jette un halo,
 *  la flèche du bouton part vers le haut et revient par le bas. Rien si le mouvement est coupé. */
function fly(form: HTMLElement, ta: HTMLTextAreaElement, text: string, btn: HTMLElement): void {
  if (!root || calm()) return;
  const ease = 'cubic-bezier(.2,.8,.2,1)';
  btn.animate([{ scale: '1' }, { scale: '.9', offset: .3 }, { scale: '1' }], { duration: 260, easing: ease });
  btn.querySelector('svg')?.animate([{ translate: '0 0', opacity: 1 }, { translate: '0 -12px', opacity: 0, offset: .4 }, { translate: '0 10px', opacity: 0, offset: .41 }, { translate: '0 0', opacity: 1 }], { duration: 560, easing: ease });
  form.animate([{ boxShadow: '0 0 0 0 var(--accent-soft)' }, { boxShadow: '0 0 0 8px transparent' }], { duration: 520, easing: 'ease-out' });
  if (!text) return;
  const r = root.getBoundingClientRect(), a = ta.getBoundingClientRect(), g = document.createElement('div');
  g.className = 'sl-fly'; g.setAttribute('aria-hidden', 'true'); g.textContent = text.length > 180 ? `${text.slice(0, 180)}…` : text;
  g.style.cssText = `left:${a.left - r.left}px;top:${a.top - r.top}px;width:${a.width}px`;
  root.append(g);
  const end = (): void => g.remove();
  g.animate([{ opacity: 1, translate: '0 0', scale: '1' }, { opacity: .9, translate: '0 -18px', scale: '.98', offset: .35 }, { opacity: 0, translate: '0 -64px', scale: '.94' }], { duration: 460, easing: ease }).finished.then(end, end);
}
/** `quick` : texte venu d'un bouton ou du bureau en plein écran ; `forced` : coupe le tour en cours ; `free` : c'est une consigne tapée (notes citées, modèle résolu). */
async function send(quick = '', forced = false, free = false): Promise<void> {
  if (!root || !p || busy) return;
  const form = need<HTMLFormElement>('.sl-comp', root), n = quick ? 0 : attach.count(form);
  if (!quick && form.querySelector('.vc-mic.live')) voice.cancel(); // envoyé pendant qu'on parle : la dictée ne réécrit pas le champ vidé
  if (n) { const why = attach.blocked(form); if (why) { toast(why); return; } }
  const ta = need<HTMLTextAreaElement>('.sl-comp textarea', root), text = quick || ta.value.trim() || (n ? attach.DEFAULT_PROMPT : ''); if (!text) return;
  const id = curId(), btn = need<HTMLButtonElement>('[data-sl-send]', root), pid = p.id, key = `${pid}/${id}`;
  if (id.startsWith('run:')) { toast('L’équipe démarre : réessaie dans un instant.'); return; }
  // Notes citées `[[Titre]]` : leur contenu part scellé, la consigne n'en garde que les titres (comme l'onglet Claude Code).
  const noteIds = quick && !free ? [] : linkedNotes(text), built = noteIds.length ? await noteseal.seal(text, noteIds) : null;
  if (built?.refused.length) toast(ai.notesAllowed() ? `Non jointe${built.refused.length > 1 ? 's' : ''} (verrouillée, privée ou trop longue) : ${built.refused.join(', ')}` : `Notes fermées à l’IA (Réglages → IA) : non jointes, ${built.refused.join(', ')}`);
  const sent = built?.sealed ? built.text : text, sealed = built?.sealed;
  // Seule la création d'un fil bloque l'envoi suivant ; dans un fil existant, on peut enchaîner les messages.
  if (!id) { busy = true; btn.disabled = true; }
  // Le champ est vidé tout de suite : pendant l'attente, l'utilisateur peut changer de fil sans que rien ne soit écrasé.
  // Les images partent avec le texte : retirées du champ tout de suite, rendues au fil si l'envoi échoue.
  const pics = n ? attach.take(form) : null, images = pics ? pics.pics.map(({ name, type, data }) => ({ name, type, data })) : [];
  fly(form, ta, quick ? '' : ta.value.trim(), btn);
  if (!quick) { ta.value = ''; drafts.delete(key); grow(ta); showAuto(); ready(); }
  // Réponse d'un clic : trop courte pour juger, « Auto » n'est pas résolu et la conversation garde son modèle.
  const c = picked(), tune = { ...(quick && !free && c.model === AUTO ? { model: '', effort: c.effort } : resolved(text, !!id)), voice: 'chat' as const };
  // Le message s'affiche aussitôt dans le fil (« envoi… »), sans attendre que le Mac l'ait écrit dans la conversation.
  const mine: { text: string; at: number; sent?: boolean; pics?: number } = { text: sent, at: Date.now(), ...(n ? { pics: n } : {}) };
  if (id) { pend.set(id, [...(pend.get(id) ?? []), mine]); woke.set(id, mine.at); }
  else opening = { pid, ...mine };
  paint(); hurry();
  let ok = false;
  try {
    if (!id) {
      const mc = sel('machine'), far = !!mc && !mc.hidden && mc.value.startsWith('server'), sid = far ? mc.value.split(':')[1] ?? '' : '';
      const r = await startAgent(p, sent, need<HTMLSelectElement>('[name=mode]', root).value === 'read' || saved.noTools(tune.model) ? 'read' : 'edit', undefined, images, tune, sealed, far ? { machine: 'server', ...(sid ? { server: sid } : {}) } : undefined);
      if (!r.ok) toast(r.message);
      else if (!r.images) toast(attach.OLD_APP);
      else {
        if (!r.sealed) toast('Notes non jointes : mets à jour l’app Mac pour lier des notes à un fil.');
        ok = true; const nid = r.session || (r.run ? `run:${r.run}` : '');
        choose(pid, nid); pend.set(nid, [{ ...mine, sent: true }]); woke.set(nid, mine.at); if (r.session) saved.setSession(r.session, c);
        // Toujours sur ce projet et sur « nouveau fil » : le fil créé prend la place sans fondu ni rejouer le message.
        if (shown === key) shown = `${pid}/${nid}`;
      }
    } else {
      // Forcé pendant que l'agent travaille : le portier classe le message et l'emballe de consignes, le Mac le remet
      // pendant le tour, sans le couper (`inject`, voir AgentGuard). Agent au repos : envoi normal.
      const cut = forced && S.pid === pid && threads().find(x => x.id === id)?.group === 'work';
      let prompt = sent, how: false | { target: string } = false;
      if (cut) {
        const t = saved.team(pid), f = await porter.force({ session: id, text: sent, team: t.on ? t.members.map(m => m.name) : [], sealed: !!sealed });
        prompt = f.prompt; how = { target: f.target };
        toast(`Portier : ${f.target ? `pour ${f.target}` : `remis à ${alias('Moka')}`} pendant son tour, sans le couper (${porter.LABEL[f.routed.kind]})`);
      }
      ok = await reply({ project: pid, session: id }, prompt, how, images, tune, sealed); if (ok) mine.sent = true;
    }
  } finally {
    if (!id) { busy = false; btn.disabled = false; opening = null; }
    if (pics) { if (ok) attach.release(pics); else { attach.putBack(pics); ready(); } }
    if (!ok && id) woke.delete(id);
    if (!ok && id) { const l = (pend.get(id) ?? []).filter(x => x !== mine); if (l.length) pend.set(id, l); else pend.delete(id); }
    if (!ok && !quick) {
      // Échec : le texte revient, mais seulement si le champ est encore celui de ce fil et qu'il est vide.
      const cur = root?.isConnected ? root.querySelector<HTMLTextAreaElement>('.sl-comp textarea') : null;
      if (cur && shown === key && !cur.value) { cur.value = text; drafts.set(key, text); grow(cur); ready(); }
      else if (!drafts.get(key)) drafts.set(key, text);
    }
  }
  if (root?.isConnected) void refresh();
}
async function gesture(act: string, wt: string, b: HTMLButtonElement): Promise<void> {
  if (!p) return;
  const pid = p.id; b.disabled = true;
  try { await copyAct(p, act === 'publish' ? 'push' : act, wt); } finally { if (b.isConnected) b.disabled = false; }
  await loadTrees(pid); if (root?.isConnected) paint();
}

/** Renomme un agent par son prénom d'origine : vaut pour tous les fils ; vide = prénom d'origine. */
function renameAgent(base: string): void {
  const m = modal({ title: 'Renommer l’agent', html: `<form class="ss-rename">
    <input class="field" name="t" value="${esc(alias(base))}" placeholder="${esc(base)}" maxlength="24" spellcheck="false" autocomplete="off" autofocus>
    <p class="sl-faint">Vaut pour tous les fils. Laisse vide pour revenir à ${esc(base)}.</p>
    <div class="modal-actions"><button type="button" class="btn" data-x>Annuler</button><button class="btn btn-primary">Renommer</button></div></form>` });
  const f = need<HTMLFormElement>('form', m.body), input = need<HTMLInputElement>('input', f);
  input.select();
  need('[data-x]', f).addEventListener('click', () => m.close());
  f.addEventListener('submit', e => {
    e.preventDefault();
    setAlias(base, input.value.replace(/\s+/g, ' ').trim());
    m.close(); if (root?.isConnected) paint();
  });
}

// ---------- Panneau Équipe ----------
/** Écran large : la colonne de droite se masque (réglage retenu). Écran étroit : elle s'ouvre par-dessus la discussion. */
const narrow = (): boolean => matchMedia('(max-width: 1099px)').matches;
const teamShown = (r: HTMLElement): boolean => narrow() ? r.classList.contains('sl-now-open') : !r.classList.contains('sl-now-off');
/** Montre la colonne de droite si elle est masquée (choix gardé comme celui du bouton Équipe). */
function showCol(r: HTMLElement): void {
  if (teamShown(r)) return;
  if (narrow()) r.classList.add('sl-now-open');
  else { r.classList.remove('sl-now-off'); try { localStorage.setItem(TEAM_OFF, '0'); } catch { /* plein */ } }
}
function toggleTeam(r: HTMLElement): void {
  wide = false;
  if (narrow()) r.classList.toggle('sl-now-open');
  else { const off = r.classList.toggle('sl-now-off'); try { localStorage.setItem(TEAM_OFF, off ? '1' : '0'); } catch { /* plein */ } }
  paint();
}

function bind(r: HTMLElement): void {
  r.addEventListener('click', e => {
    const el = target(e), t = el.closest<HTMLElement>('[data-sl]');
    // Un clic ailleurs ferme la fiche ouverte, et le panneau Équipe posé par-dessus la discussion (écran étroit).
    if (prof && !el.closest('[data-sl-prof], [data-sl="who"]')) closeProf();
    if (r.classList.contains('sl-now-open') && !el.closest('[data-sl-now], [data-sl="now"], [data-sl-prof]')) { r.classList.remove('sl-now-open'); paint(); }
    if (p && flux.onDeliveryClick(e, () => void go(p?.id ?? '', 'flux'))) return;
    // Vue Design : captures, largeur de l'aperçu ; « Demander une capture » écrit la demande dans le champ.
    const dz = el.closest<HTMLElement>('[data-sl-design]');
    if (dz && p) {
      // Un fichier choisi dans l'arbre : le diff s'ouvre en grand, par-dessus la discussion.
      if (el.closest('[data-dz="cv-go"]') && !wide) wide = true;
      const d0 = S.detail.get(curId()), c0 = d0 ? crewOf(d0.subagents ?? [], d0.models ?? []) : null;
      if (design.click(e, dz, shotsOf(d0, c0), text => { const ta = need<HTMLTextAreaElement>('.sl-comp textarea', r); if (!ta.value.trim()) ta.value = text; paint(); grow(ta); ta.focus(); ready(); showAuto(); }, p, d0?.worktree || S.sessions.find(x => x.id === curId())?.worktree || '')) { paint(); return; }
    }
    // Onglet Pages : « Copier le lien » (« Ouvrir » est un vrai lien, laissé au navigateur).
    if (el.closest('[data-sl-art]') && artifacts.click(e)) return;
    if (!t || !p) return;
    const act = t.dataset.sl, pid = p.id;
    if (pub.click(t, p)) return;
    if (act === 'who') {
      e.preventDefault(); // dans un <summary>, n'ouvre pas la passation
      const w = t.dataset.who ?? '';
      // La place de l'élément cliqué est prise tout de suite : le rendu qui suit peut le remplacer.
      if (prof === w) closeProf(); else { prof = w; profAt = { box: t.getBoundingClientRect(), side: t.closest('[data-sl-now]')?.getBoundingClientRect() ?? null }; const pb = need<HTMLElement>('[data-sl-prof]', r); pb.hidden = true; paint(); }
      return;
    }
    if (act === 'unprof') { closeProf(); return; }
    if (act === 'routes') { routesMenu(t); return; }
    if (act === 'view') { viewMenu(t); return; }
    if (act === 'force') { void send('', true); return; }
    if (act === 'forceq') {
      const q = S.queued.find(x => x.id === t.dataset.q), pid = S.pid; if (!q) return;
      (t as HTMLButtonElement).disabled = true;
      void forceQueued(pid, q).then(ok => { if (ok) S.queued = S.queued.filter(x => x.id !== q.id); else (t as HTMLButtonElement).disabled = false; if (root?.isConnected) void refresh(); });
      return;
    }
    // Onglets de la colonne de droite ; « agrandir » la pose par-dessus la discussion.
    if (act === 'ctab') { const v = t.dataset.v; colTab = asTab(v); keepTab(); if (colTab === 'team') wide = false; showCol(r); paint(); return; }
    if (act === 'wide') { wide = !wide; paint(); return; }
    if (act === 'play') { openPlay(); return; }
    if (act === 'code') { codeblock.insert(need<HTMLTextAreaElement>('.sl-comp textarea', r)); return; }
    if (act === 'copy' || act === 'quote' || act === 'keep') {
      // Le texte du message tel qu'il est lu, sans l'en-tête ni les gestes ; les blocs repliés sont compris.
      const bd = t.closest('.sl-msg')?.querySelector('.sl-bd'); if (!bd) return;
      const text = [...bd.querySelectorAll<HTMLElement>(':scope > .sl-bub, :scope > .sl-plain, :scope > .sl-fold .sl-bub, :scope > .sl-fold > .md')].map(x => x.innerText.trim()).filter(Boolean).join('\n\n');
      if (!text) return;
      if (act === 'copy') { void navigator.clipboard?.writeText(text).then(() => toast('Message copié'), () => toast('Copie impossible.')); return; }
      if (act === 'quote') {
        const ta = need<HTMLTextAreaElement>('.sl-comp textarea', r), q = `${oneLine(text, 240).replace(/^/, '> ')}\n\n`;
        ta.value = q + ta.value.replace(/^(> .*\n\n)+/, ''); grow(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); drafts.set(shown, ta.value); ready(); showAuto(); return;
      }
      // Garder en note : une note du projet (son tag), ouverte d'un clic depuis le message de confirmation.
      const title = oneLine(text.split('\n')[0] ?? '', 60) || 'Note des agents', tag = p.tag;
      void store.createNote({ title, body: `${text}\n\n#${tag}` }).then(n => toast(`Gardé en note dans ${p?.name ?? 'le projet'}`, { label: 'Ouvrir', run: () => openNote(n.id) }), () => toast('Note impossible à créer.'));
      return;
    }
    if (act === 'rename') { const base = t.dataset.base ?? ''; closeProf(); if (base) renameAgent(base); return; }
    // Téléphone : la liste des fils prend la place de la conversation (voir .sl-threads dans salon.css).
    if (act === 'threads') { r.classList.add('sl-threads'); return; }
    if (act === 'down') { const f = need('[data-sl-feed]', r); f.scrollTo({ top: f.scrollHeight, behavior: calm() ? 'auto' : 'smooth' }); t.hidden = true; return; }
    if (act === 'mention') {
      const ta = need<HTMLTextAreaElement>('.sl-comp textarea', r), at = `@${t.dataset.name ?? ''} `;
      if (!ta.value.startsWith(at)) ta.value = at + ta.value;
      closeProf(); grow(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); drafts.set(shown, ta.value); ready(); showAuto(); return;
    }
    if (act === 'toreport') {
      const id = t.dataset.who ?? ''; closeProf();
      const msg = [...r.querySelectorAll<HTMLElement>('[data-sl-feed] > [data-k^="report|"]')].find(x => x.querySelector(`[data-who="${CSS.escape(id)}"]`));
      msg?.querySelector('details')?.setAttribute('open', '');
      msg?.scrollIntoView({ block: 'center', behavior: 'smooth' }); msg?.classList.add('sl-flash'); setTimeout(() => msg?.classList.remove('sl-flash'), 1200);
      return;
    }
    if (act === 'vps') { void infra.openVps(); return; }
    if (act === 'team') { closeProf(); void subagents.edit(pid).then(ok => { if (ok && root?.isConnected) paint(); }); return; }
    if (act === 'quick') { void send(t.dataset.text ?? ''); return; }
    // Questions à choix de l'agent : seulement dans son dernier message, quand il attend la réponse.
    if (act === 'choice' || act === 'choices') {
      if (!t.closest('.sl-msg.ask')) return;
      const text = act === 'choice' ? choices.pick(t) : choices.answers(t); if (text) void send(text);
      return;
    }
    if (act === 'suggest') {
      // Jamais par-dessus ce qui est déjà tapé : la suggestion ne remplit qu'un champ vide.
      const ta = need<HTMLTextAreaElement>('.sl-comp textarea', r), m = sel('mode'); if (ta.value.trim()) { ta.focus(); return; }
      ta.value = t.dataset.text ?? ''; if (m) m.value = t.dataset.mode ?? 'edit';
      grow(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); drafts.set(shown, ta.value); ready(); showAuto(); return;
    }
    // Les actions sur un fil valent pour le projet du fil (`data-pid`), pas pour le filtre.
    const fp = t.dataset.pid || pid;
    if (act === 'pick') select(fp, t.dataset.id ?? '');
    else if (act === 'new') newThread(t);
    else if (act === 'scope') setScopeLive(t.dataset.p ?? '');
    else if (act === 'more') { moreOpen = !moreOpen; paint(); }
    else if (act === 'filt') { filt = (t.dataset.f ?? 'all') as Filt; moreOpen = false; paint(); }
    else if (act === 'arch' || act === 'unarch') {
      const id = t.dataset.id ?? '';
      if (act === 'arch') { archived.archive(fp, [id]); toast('Fil archivé', { label: 'Annuler', run: () => archived.restore(fp, [id]) }); }
      else { archived.restore(fp, [id]); toast('Fil remis dans la liste'); }
      // Le fil ouvert vient d'être archivé : on passe au suivant (choix automatique).
      if (act === 'arch' && chosen.get(fp) === id) unchoose(fp);
      paint();
    }
    else if (act === 'unarch-all') { for (const [x, ids] of byPid(listThreads().filter(isArch))) archived.restore(x, ids); filt = 'all'; toast('Fils remis dans la liste'); paint(); }
    else if (act === 'tidy') {
      const groups = byPid(oldOnes(listThreads())); let n = 0;
      for (const [x, ids] of groups) { archived.archive(x, ids); n += ids.length; if (ids.includes(chosen.get(x) ?? '')) unchoose(x); }
      paint();
      toast(`${n} fil${n > 1 ? 's' : ''} archivé${n > 1 ? 's' : ''}`, { label: 'Annuler', run: () => { for (const [x, ids] of groups) archived.restore(x, ids); } });
    }
    else if (act === 'clean') cleanUp(p);
    else if (act === 'limits') { t.setAttribute('disabled', ''); void quota.limits('enable').then(paint); }
    else if (act === 'tech') openTech(t.dataset.id ?? '');
    else if (act === 'codex') { t.setAttribute('disabled', ''); void bridge.call('project', 'codexOpen', { project: pid, session: t.dataset.id ?? '', app: t.dataset.app ?? 'terminal' }, 15000).then(x => { t.removeAttribute('disabled'); if (!x.ok) toast(x.message ?? 'Reprise impossible.'); }); }
    else if (act === 'reply') need('.sl-comp textarea', r).focus();
    else if (act === 'now') toggleTeam(r);
    else if (act === 'stop') void bridge.call('agent', 'stop', { run: t.dataset.run ?? '' }, 10000).then(x => { toast(x.ok ? 'Équipe arrêtée' : x.message ?? 'Arrêt impossible.'); void refresh(); });
    else if (act === 'term') termHook?.(pid, t.dataset.wt ?? '');
    else if (act === 'publish') pub.open(p, t.dataset.wt ?? '');
    else if (act === 'review' || act === 'pr') void gesture(act, t.dataset.wt ?? '', t as HTMLButtonElement);
  });
  r.addEventListener('submit', e => { e.preventDefault(); void send(); });
  // Message vocal : la voix s'écrit dans le champ ; retoucher le micro termine et envoie.
  r.addEventListener('click', e => {
    const mic = target(e).closest<HTMLElement>('.sl-comp [data-vc-mic]'); if (!mic) return;
    const ta = need<HTMLTextAreaElement>('.sl-comp textarea', r);
    voice.dictate(ta, mic, () => { grow(ta); drafts.set(shown, ta.value); ready(); showAuto(); }, () => void send());
  });
  // Survol d'un fil pas encore lu : sa conversation est lue d'avance, le clic l'affiche sans attente.
  r.addEventListener('pointerover', e => {
    const row = target(e).closest<HTMLElement>('.sl-row[data-id]'), id = row?.dataset.id ?? '';
    const rp = row?.dataset.pid || p?.id || '';
    if (rp && id && !stFor(rp).detail.has(id)) fetchThread(rp, id);
  });
  // Clic droit sur un fil : le même menu que dans la barre latérale (renommer, archiver, publier, supprimer…).
  r.addEventListener('contextmenu', e => {
    const row = target(e).closest<HTMLElement>('.sl-row[data-id]'), id = row?.dataset.id ?? '';
    const pid = row?.dataset.pid || p?.id || '', pr = model.byId(pid);
    if (!pr || !id || id.startsWith('run:')) return;
    e.preventDefault();
    sideMenu({ x: e.clientX, y: e.clientY }, pr, id, '', () => select(pid, id));
  });
  r.addEventListener('input', e => { const q = target(e); if (q instanceof HTMLInputElement && q.matches('[data-sl-q]')) { query = q.value; paint(); return; } });
  r.addEventListener('input', e => { const t = target(e); if (p && pub.input(t, p.id)) return; if (t instanceof HTMLTextAreaElement) { grow(t); showAuto(); ready(); if (p) drafts.set(shown || `${p.id}/${curId()}`, t.value); } });
  // Revenu en bas du fil à la main : l'invitation « Nouveaux messages » n'a plus lieu d'être.
  r.addEventListener('scroll', e => {
    const f = target(e); if (!f.matches('[data-sl-feed]') || f.scrollHeight - f.scrollTop - f.clientHeight >= 60) return;
    const b = r.querySelector<HTMLElement>('[data-sl-down]'); if (b && !b.hidden) b.hidden = true;
  }, true);
  r.addEventListener('change', e => {
    const t = target(e); if (!(t instanceof HTMLSelectElement) || !t.closest('.sl-comp')) return;
    if (t.name === 'model' || t.name === 'effort') { const id = curId(); if (id && !id.startsWith('run:')) saved.setSession(id, picked()); saved.setDefaults(picked(), p?.id ?? S.pid); }
    if (t.name === 'machine' && p) { keepMachine(p.id, t.value); paint(); }
    showAuto();
  });
  r.addEventListener('keydown', e => {
    if (p && pub.key(e, p)) return; // carte de publication : ⌘⏎, Échap, et Entrée qui n'envoie pas de message
    if (choices.key(e)) return; // questions à choix : flèches et 1…6
    if (e.key === 'Escape' && (prof || r.classList.contains('sl-now-open'))) { e.preventDefault(); closeProf(); r.classList.remove('sl-now-open'); paint(); return; }
    if (target(e) instanceof HTMLTextAreaElement && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(); }
    // ⇧⌘↵ : message forcé (le tour en cours est coupé, le portier le remet à l'agent tout de suite).
    if (target(e) instanceof HTMLTextAreaElement && e.key === 'Enter' && e.shiftKey && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); void send('', true); }
    // ⌥⌘C : bloc de code autour de la sélection (ou vide, curseur dedans).
    const tc = target(e);
    if (tc instanceof HTMLTextAreaElement && tc.closest('.sl-comp') && e.code === 'KeyC' && e.altKey && (e.metaKey || e.ctrlKey)) { e.preventDefault(); codeblock.insert(tc); return; }
    // ↑ dans un champ vide : reprend le dernier message envoyé dans ce fil, pour le corriger ou le renvoyer.
    const ta0 = target(e);
    if (ta0 instanceof HTMLTextAreaElement && e.key === 'ArrowUp' && !ta0.value && !e.altKey) {
      const mineLast = [...(S.detail.get(curId())?.actions ?? [])].reverse().find(a => a.kind === 'prompt')?.text;
      if (mineLast) { e.preventDefault(); ta0.value = mineLast; grow(ta0); ta0.setSelectionRange(mineLast.length, mineLast.length); drafts.set(shown, mineLast); ready(); showAuto(); }
    }
    const q = target(e);
    if (q instanceof HTMLInputElement && q.matches('[data-sl-q]')) {
      if (e.key === 'Escape' && q.value) { e.preventDefault(); e.stopPropagation(); q.value = ''; query = ''; paint(); }
      // Entrée : ouvre le premier fil trouvé.
      else if (e.key === 'Enter') { e.preventDefault(); r.querySelector<HTMLElement>('[data-sl-list] .sl-pick')?.click(); }
    }
  });
  // Raccourcis du Salon, hors des champs : « / » cherche, ⌥N nouveau fil, ⌥↑ / ⌥↓ fil précédent ou suivant.
  document.addEventListener('keydown', e => {
    if (!r.isConnected || !p) return;
    const el = e.target as HTMLElement | null, typing = !!el?.closest('input, textarea, select, [contenteditable]');
    // ⌥⌘1 un fil, ⌥⌘2 côte à côte, ⌥⌘4 grille de quatre (⌘1…9 : barre de projets).
    if (e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey && /^Digit[124]$/.test(e.code)) { e.preventDefault(); setMode(e.code.slice(5) as Mode); return; }
    if (e.metaKey || e.ctrlKey) return;
    if (e.key === '/' && !typing && !e.altKey) { e.preventDefault(); r.querySelector<HTMLInputElement>('[data-sl-q]')?.focus(); return; }
    if (e.key === 'Escape' && wide && !typing) { e.preventDefault(); wide = false; paint(); return; }
    if (colTab === 'look' && teamShown(r) && !typing && !e.altKey) { const d0 = S.detail.get(curId()), c0 = d0 ? crewOf(d0.subagents ?? [], d0.models ?? []) : null; if (design.key(e, shotsOf(d0, c0))) { e.preventDefault(); paint(); return; } }
    if (!e.altKey) return;
    if (e.code === 'KeyN') { e.preventDefault(); newThread(r.querySelector('[data-sl="new"]')); return; }
    // ⌥0 tous les projets, ⌥1…⌥9 un projet.
    const dg = /^Digit(\d)$/.exec(e.code);
    if (dg && !typing) { const k = Number(dg[1]), pr = k ? projs()[k - 1] : null; if (!k || pr) { e.preventDefault(); setScopeLive(pr?.id ?? ''); } return; }
    if (typing || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const rows = [...r.querySelectorAll<HTMLElement>('[data-sl-list] .sl-pick')], i = rows.findIndex(x => x.getAttribute('aria-current') === 'true');
    const next = rows[e.key === 'ArrowUp' ? Math.max(0, i - 1) : Math.min(rows.length - 1, i + 1)];
    if (next) { e.preventDefault(); next.click(); next.scrollIntoView({ block: 'nearest' }); }
  });
}

/** Navigation vers un onglet de projet, fournie par la fiche projet (`init`) : le Salon n'a pas accès à la coquille de l'app. */
let go: (pid: string, tab: string) => Promise<void> = () => Promise.resolve();
let termHook: ((pid: string, wt: string) => void) | null = null;
/** Branche le tiroir de terminaux (features/terminal.ts) : bouton « Terminal dans sa copie » des cartes de résultat. */
export function onTerminal(fn: (pid: string, wt: string) => void): void { termHook = fn; }
/** À appeler une fois au démarrage (page.ts) avec `(pid, tab) => app.setView({ type: 'projets', project: pid, tab })`. */
export function init(open: (pid: string, tab: string) => Promise<void>): void { go = open; flux.onDelivery(() => { if (root?.isConnected) paint(); }); }
/** Ouvre le fil `session` du projet `pid` dans le Salon : le choisit (retenu dans `studio.salon.chosen`), puis ouvre l'onglet salon. */
/** Fil choisi dans le Salon du projet (barre latérale). */
export const chosenThread = (pid: string): string => chosen.get(pid) ?? '';
/** Un fil précis vient d'être demandé : le prochain montage l'affiche au lieu de la liste (téléphone). */
let asked = false;
export function openThread(pid: string, session: string): void {
  asked = true; root?.classList.remove('sl-threads');
  if (scope && scope !== pid) { scope = pid; keepScope(); }
  choose(pid, session);
  if (mode !== '1') setMode('1', false);
  if (root?.isConnected && p?.id === pid) { paint(); fetchThread(pid, session); void refresh(); } // Salon déjà à l'écran : il suit tout de suite
  void Promise.resolve(go(pid, 'salon')).then(() => { asked = false; root?.classList.remove('sl-threads'); });
}

// ---------- Depuis le tiroir de terminaux ----------
/** Fil de l'agent qui travaille dans la copie `wt` (le plus récent), '' si aucun. */
export function threadOfCopy(pid: string, wt: string): string {
  const st = S.pid === pid ? S : states.get(pid) ?? fromDisk(pid);
  if (!st || !wt) return '';
  const hit = st.sessions.filter(s => s.worktree === wt).sort((a, b) => ms(b.active || b.updated) - ms(a.active || a.updated))[0];
  return hit?.id ?? st.runs.find(r => r.worktree === wt && r.session)?.session ?? '';
}
/** Fil ouvert dans le Salon du projet ('' = nouvelle consigne). */
export const openThreadOf = (pid: string): string => S.pid === pid && S.loaded ? curId() : chosen.get(pid) ?? '';
/** Ajoute `text` au champ du fil `thread` (brouillon gardé), ouvre le Salon sur ce fil et place le curseur à la fin. */
export async function prefill(pid: string, thread: string, text: string): Promise<void> {
  const key = `${pid}/${thread}`, join = (a: string): string => a.trim() ? `${a.replace(/\s+$/, '')}\n\n${text}` : text;
  const ta = root?.isConnected && p?.id === pid ? root.querySelector<HTMLTextAreaElement>('.sl-comp textarea') : null;
  if (ta && shown === key) { ta.value = join(ta.value); drafts.set(key, ta.value); }
  else { if (ta && shown) drafts.set(shown, ta.value); drafts.set(key, join(drafts.get(key))); }
  if (scope && scope !== pid) { scope = pid; keepScope(); }
  choose(pid, thread);
  asked = true;
  await go(pid, 'salon');
  asked = false;
  if (!root?.isConnected || p?.id !== pid) return;
  root.classList.remove('sl-threads');
  paint();
  const box = root.querySelector<HTMLTextAreaElement>('.sl-comp textarea'); if (!box) return;
  grow(box); box.focus(); box.setSelectionRange(box.value.length, box.value.length); box.scrollTop = box.scrollHeight; ready(); showAuto();
}
/** Poignées du Salon (remontées avec lui) : largeur de la liste des fils (`--sl-lw` sur `.sl-box`) et de la colonne de
 *  droite (`--sl-rw`, de 300 à 720 px). */
function sizes(box: HTMLElement): void {
  const side = need<HTMLElement>('.sl-side', box), now = need<HTMLElement>('[data-sl-now]', box);
  let cw = clampCol(grips.stored(COL_W, COL_DEF)), sw = clampSide(grips.stored(SIDE_W, SIDE_DEF));
  const putCol = (): void => box.style.setProperty('--sl-rw', `${cw}px`);
  const putSide = (): void => box.style.setProperty('--sl-lw', `${sw}px`);
  putCol(); putSide();
  grips.grip(need('[data-sl-colgrip]', box), {
    axis: 'x', sign: -1,
    get: () => now.getBoundingClientRect().width,
    set: px => { cw = clampCol(px); putCol(); },
    done: () => grips.store(COL_W, cw), reset: () => { cw = COL_DEF; putCol(); },
  });
  const sg = document.createElement('div');
  sg.className = 'sl-sidegrip'; sg.setAttribute('role', 'separator'); sg.setAttribute('aria-orientation', 'vertical'); sg.tabIndex = 0;
  sg.setAttribute('aria-label', 'Largeur de la liste des fils'); sg.title = 'Glisser pour régler la largeur · double-clic : par défaut';
  box.append(sg);
  grips.grip(sg, {
    axis: 'x', get: () => side.getBoundingClientRect().width,
    set: px => { sw = clampSide(px); putSide(); },
    done: () => grips.store(SIDE_W, sw), reset: () => { sw = SIDE_DEF; putSide(); },
  });
}

/** Montre `url` (un port local vu dans un terminal) dans la vue Design du Salon. Faux si l'adresse n'est pas locale. */
export function showPreview(pid: string, url: string): boolean {
  if (!design.preview(pid, url)) return false;
  if (scope && scope !== pid) { scope = pid; keepScope(); }
  colTab = 'look'; keepTab(); if (root?.isConnected) showCol(root);
  if (root?.isConnected && p?.id === pid) paint(); else void go(pid, 'salon');
  return true;
}

// ---------- VPS partagé ----------
// Bouton en pied de la colonne des fils : relier le VPS (un seul pour tous les projets, infra.openVps) ou voir lequel
// est relié ; « par défaut » quand les nouveaux fils partent sur le VPS. Seulement sur le Mac (réglage hors appareils liés).
let vpsHooked = false;
const listed = new Set<string>();
function paintVps(): void {
  const b = root?.querySelector<HTMLButtonElement>('[data-sl-vps]'); if (!b) return;
  const v = infra.vps(), on = !!v?.configured;
  b.hidden = !bridge.local() || !v;
  const html = on
    ? `${icon('server')}<span class="sl-vps-t"><b>VPS</b><em>${esc(v?.dest || v?.host || '')}</em></span>${infra.vpsDefault() ? '<span class="sl-vps-def">par défaut</span>' : ''}`
    : `${icon('server')}<span class="sl-vps-t"><b>Relier un VPS</b><em>tes agents sur ton serveur</em></span>`;
  if (b.dataset.h !== html) { b.dataset.h = html; b.innerHTML = html; b.title = on ? 'VPS partagé par tous les projets : connexion, clé, agents par défaut' : 'Faire travailler tes agents sur ton VPS plutôt que sur ce Mac'; b.classList.toggle('on', on); }
}

/** Monte le Salon du projet `proj` dans `box`. `o.openTech` ouvre une conversation dans l'onglet Claude Code. */
/** `o.bar` : boutons de la barre d'outils de l'app (afficher ou masquer la barre latérale), posés avant le titre du fil ;
 *  `o.openNote` ouvre une note (message gardé en note). Le Salon prend tout le contenu : sa liste de fils fait office de
 *  barre latérale (`body.lounge`, css/salon.css), avec le projet en tête (`data-pj="proj-menu"`, menu de page.ts). Pas de fil
 *  d'Ariane en haut (refusé le 28 nov. 2026) : la barre ne porte que le titre du fil, et la tuile du projet liste repliée. */
export function mount(box: HTMLElement, proj: Project, o: { openTech: (session: string) => void; bar?: string; openNote?: (id: string) => void; openSkills?: () => void }): void {
  stop();
  // Le filtre décide du projet affiché : la page d'un projet n'écrase pas un filtre « Tous » ; un projet filtré l'emporte sur la page.
  const start0 = scope ? model.byId(scope) ?? proj : proj;
  if (S.pid !== start0.id) reset(start0.id);
  proj = start0; p = proj; root = box; openTech = o.openTech; openNote = o.openNote ?? (() => undefined); openSkills = o.openSkills ?? (() => undefined); shown = '';
  // Serveurs du projet : lus une fois par montage (sur ce Mac), pour proposer « Où travailler » à un nouveau fil.
  if (bridge.local() && !infra.knownServers(proj.id).length) void infra.list(proj).then(() => { if (root === box && box.isConnected) paint(); }).catch(() => undefined);
  box.innerHTML = `<aside class="sl-side" aria-label="Fils du projet"><div class="sl-side-h"><button type="button" class="sl-proj" data-pj="proj-menu" data-sl-projbtn aria-haspopup="menu" title="Changer de projet">${projIcons.tile(proj)}<span>${esc(proj.name)}</span>${icon('chevron')}</button><span class="sl-n" data-sl-n title="Fils"></span><button type="button" class="icon-btn sl-sched" data-view="planner" title="Planification : confier une consigne pour plus tard" aria-label="Planification">${icon('clock')}</button></div><button type="button" class="sl-add" data-sl="new" title="Nouveau fil (⌥N)"><i aria-hidden="true">${icon('plus')}</i><span>Nouveau fil</span></button><label class="sl-q">${icon('search')}<input type="search" data-sl-q placeholder="Chercher un fil…" aria-label="Chercher un fil" value="${esc(query)}"><kbd aria-hidden="true">/</kbd></label><div class="sl-filt" data-sl-filt role="toolbar" aria-label="Filtrer les fils"></div><div class="sl-list" data-sl-list></div><details class="sl-side-x" data-sl-x hidden><summary title="Ranger les fils, VPS, consommation du fil">${icon('more')}<span>Plus</span></summary><div class="sl-side-tools" data-sl-tools></div><button type="button" class="sl-vps" data-sl="vps" data-sl-vps hidden></button><div class="sl-side-cons" data-sl-cons></div></details></aside>
    <section class="sl-center"><header class="sl-top">${o.bar ?? ''}<button type="button" class="icon-btn sl-back" data-sl="threads" title="Fils" aria-label="Fils">${icon('back')}</button><button type="button" class="sl-proj sl-proj-mini" data-pj="proj-menu" data-sl-projbtn aria-haspopup="menu" title="Changer de projet" aria-label="Changer de projet">${projIcons.tile(proj)}</button><div class="sl-head" data-sl-head></div><div class="sl-modes" data-sl-modes></div></header><i class="sl-live" data-sl-live aria-hidden="true"></i><div class="sl-feed" data-sl-feed role="log" aria-live="polite" aria-label="Discussion"></div><button type="button" class="sl-down" data-sl="down" data-sl-down hidden>Nouveaux messages ${icon('chevron')}</button>
      <form class="sl-comp" autocomplete="off"><div class="sl-drop" aria-hidden="true">${icon('upload')}<span>Dépose tes images ici</span></div><textarea rows="1" aria-label="Ton message" placeholder="Dis à l’équipe ce que tu veux faire…"></textarea>${attach.stripHTML()}
        <div class="sl-comp-row"><label class="sl-mode" data-sl-mode hidden><select name="mode" aria-label="Mode"><option value="edit">Modifier</option><option value="read">Analyser</option></select></label><select name="machine" class="sl-machine" aria-label="Où travailler" title="Où l’équipe travaille : sur ce Mac, ou sur un serveur du projet, dans une copie isolée du dépôt distant" hidden></select><select name="model" aria-label="Modèle" title="Modèle de l’agent principal. Auto : le plus économe qui suffit au message">${models(tuneFor('').model)}</select><select name="effort" aria-label="Niveau d’effort" title="Plus l’effort est élevé, plus l’agent réfléchit, et plus il consomme">${EFFORTS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select><button type="button" class="sl-auto" data-sl="routes" data-sl-auto hidden></button><span class="sl-hint" data-sl-hint></span><span class="sl-keys" aria-hidden="true"><span><kbd>↵</kbd> <span>envoyer</span></span><span><kbd>@</kbd> <span>agent</span></span><span><kbd>[[</kbd> <span>note</span></span><span><kbd>/</kbd> <span>commande</span></span></span>${voice.micHTML('Message vocal : touche pour parler, retouche pour envoyer')}${attach.buttonHTML()}<button type="button" class="sl-code" data-sl="code" title="Insérer un bloc de code (⌥⌘C)" aria-label="Insérer un bloc de code">${icon('code')}</button><button type="button" class="btn sl-force" data-sl="force" data-sl-force hidden title="Le portier remet ton message à l’agent pendant son tour, sans le couper (⇧⌘↵)"><span>Forcer</span></button><button type="submit" class="btn btn-primary sl-send" data-sl-send><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg><span>Envoyer</span></button></div></form><p class="sl-codex" data-sl-codex hidden>${icon('terminal')}<span>Conversation Codex : reprends-la dans le Terminal ou dans l’app Codex.</span></p></section>
    <aside class="sl-now" data-sl-now aria-label="En ce moment"><div class="sl-colgrip" data-sl-colgrip role="separator" aria-orientation="vertical" aria-label="Largeur de la colonne" title="Glisser pour régler la largeur · double-clic : par défaut" tabindex="0"></div><nav class="sl-ctabs" data-sl-ctabs></nav><div class="sl-ccol" data-sl-ccol><div class="sl-office" data-sl-office hidden></div><div class="sl-cteam" data-sl-team></div></div><div class="sl-design" data-sl-design hidden></div><div class="sl-mon" data-sl-mon hidden></div><div class="sl-art" data-sl-art role="tabpanel" aria-label="Pages publiées" hidden></div></aside><div class="sl-prof" data-sl-prof role="dialog" aria-label="Fiche de l’agent" hidden></div>
    <section class="sl-grid" data-sl-grid><header class="sl-top">${o.bar ?? ''}<div class="sl-head"><b>Agents</b></div><div class="sl-modes" data-sl-modes></div></header><div class="sl-gridbox" data-sl-gridbox></div></section>`;
  box.classList.add('sl-box', 'sl-solo');
  sizes(box);
  // Colonne Équipe masquée tant qu'on ne l'a pas demandée (28 nov. 2026) : le plan de l'équipe est dans le fil. '' = ancien « affichée ».
  let off = true; try { const v = localStorage.getItem(TEAM_OFF); off = v === null || v === '1'; } catch { /* défaut */ }
  gridKey = ''; box.classList.toggle('sl-now-off', off); box.classList.remove('sl-now-open'); prof = ''; profAt = null;
  if (!box.dataset.slBound) {
    box.dataset.slBound = '1'; bind(box);
    // Téléphone : on arrive sur la liste des fils, sauf si un fil précis vient d'être demandé (openThread).
    if (!asked && matchMedia('(max-width: 719px)').matches) box.classList.add('sl-threads');
    asked = false;
    box.addEventListener('toggle', e => { const el = e.target; if (el instanceof HTMLDetailsElement && el.matches('[data-sl-use]')) useOpen = el.open; }, true);
  }
  pub.onChange(() => { if (root?.isConnected) paint(); }, () => p ? loadTrees(p.id) : Promise.resolve());
  // Un long collage (12 lignes et plus) arrive dans un bloc de code : il reste lisible, pour moi comme pour l'agent.
  box.addEventListener('paste', e => { const ta = e.target; if (ta instanceof HTMLTextAreaElement && ta.closest('.sl-comp')) codeblock.paste(e, ta); }, true);
  attach.bind(box); // coller, déposer ou choisir des images : par fil (`data-at-key`, posé par paint)
  const ta = need<HTMLTextAreaElement>('.sl-comp textarea', box);
  compose.bind(need('.sl-comp', box), ta, composeSource, () => { grow(ta); drafts.set(shown, ta.value); ready(); showAuto(); });
  // La jauge se met à jour seule ; l'abonnement n'est pris qu'une fois (il repeint le Salon monté à ce moment-là).
  if (!vpsHooked && bridge.local()) { vpsHooked = true; listed.clear(); infra.onVps(() => { listed.clear(); if (root?.isConnected) paint(); }); void infra.loadVps(); }
  if (!quotaHooked) { quotaHooked = true; quota.onChange(() => { if (root?.isConnected) paint(); }); archived.onChange(() => { if (root?.isConnected) paint(); }); }
  catface.init();
  paint(); start();
}
