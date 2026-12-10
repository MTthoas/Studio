// Studio — interface. Tout est pilotable au clavier ; la palette (⌘K) donne accès à chaque action.
import * as store from './core/store.ts';
import * as events from './core/events.ts';
import * as cr from './core/crypto.ts';
import { esc, plain, LINK_RE, hideImages } from './lib/markdown.ts';
import { fuzzy, fold } from './lib/fuzzy.ts';
import { diffLines, diffWords } from './lib/diff.ts';
import { zip } from './lib/zip.ts';
import { createGraph } from './lib/graph.ts';
import * as hub from './features/hub.ts';
import * as todo from './features/tasks.ts';
import * as notifs from './integrations/linear/notifications.ts';
import * as linearView from './integrations/linear/page.ts';
import * as github from './integrations/github/api.ts';
import * as usage from './integrations/usage.ts';
import * as ai from './integrations/ai.ts';
import * as githubPage from './integrations/github/page.ts';
import * as voice from './features/voice.ts';
import * as home from './features/home.ts';
import * as journal from './features/journal.ts';
import * as chat from './features/chat.ts';
import * as planner from './features/planner.ts';
import * as usagebar from './features/usagebar.ts';
import * as models from './features/models.ts';
import * as commerce from './features/commerce/page.ts';
import * as automations from './features/automations.ts';
import * as help from './features/help.ts';
import * as onboarding from './features/onboarding.ts';
import * as news from './features/news.ts';
import * as dashboard from './features/dashboard.ts';
import * as usagePage from './features/usagepage.ts';
import * as savedCommands from './features/commands.ts';
import * as projectsPage from './features/projects/page.ts';
import * as salon from './features/projects/salon.ts';
import * as terminal from './features/terminal.ts';
import * as projbar from './features/projbar.ts';
import * as projectsModel from './features/projects/model.ts';
import * as projIcons from './ui/projicons.ts';
import * as agentItems from './features/projects/items.ts';
import * as agentGuard from './features/projects/guard.ts';
import { registerBuiltins } from './plugins/builtin.ts';
import * as plugins from './plugins/registry.ts';
import * as notesEd from './features/notes/editor.ts';
import type { NoteEditor, Focus } from './features/notes/editor.ts';
import * as blocks from './features/notes/blocks.ts';
import * as notesImport from './features/notes/import.ts';
import { readImage } from './features/notes/images.ts';
import * as i18n from './ui/i18n.ts';
import * as selask from './ui/selask.ts';
import * as noteai from './features/noteai.ts';
import * as biometric from './core/biometric.ts';
import * as native from './core/native.ts';
import * as update from './core/update.ts';
import * as linear from './integrations/linear/api.ts';
import * as vault from './core/vault.ts';
import * as link from './integrations/link.ts';
import { $, $$, el, icon, agentIcon, logo, kbd, keys, matches, isMac, rel, until, full, menu, modal, confirmBox, toast, download, closeTop, topLayer, need, target, errMsg, num, hue, paintIfChanged } from './ui/kit.ts';
import type { MenuItem } from './ui/kit.ts';
import * as sky from './ui/sky.ts';
import * as motion from './ui/motion.ts';
import * as codeblock from './ui/codeblock.ts';
import * as cat from './ui/cat.ts';
import type { Block, Note, NoteDoc, Version, ViewState } from './types.ts';
import type { Graph, GraphInput } from './lib/graph.ts';

// ---------- Préférences ----------
/** État d'interface mémorisé entre deux visites. */
type Backdrop = 'sky' | 'plain';
interface UiState {
  view: ViewState; id: string | null; side: boolean; theme: string; /** Fond : `plain` (uni, défaut) ou `sky` (ciel en pixels, css/sky.css). */ backdrop: Backdrop; tagsOpen: boolean; /** Groupe « Plus » de la barre latérale déplié. */ moreOpen: boolean;
  /** Notes dont les sous-notes sont dépliées dans l’arborescence (sous « Notes » dans la barre latérale). */
  treeOpen: string[];
}
/** Note ouverte dans l'éditeur et ses éléments. */
interface Editor {
  note: Note; title: HTMLInputElement;
  /** Absents quand la note est verrouillée (seul le formulaire de mot de passe est affiché). */
  ne: NoteEditor | null; read: HTMLElement | null;
  sorts: Map<number, { col: number; dir: number }>; titleAtFocus: string;
}
/** Position de lecture et de saisie conservée quand la note est redessinée. */
/** Position de lecture et de saisie conservée quand la note est redessinée. */
interface Keep { f: Focus | null; top: number; focus: boolean }
/** Minuteur [timer 25m] : en cours (endAt) ou en pause (left, en secondes). */
interface TimerState { dur: number; endAt?: number; left?: number }
/** Opération de diff ligne à ligne. */
interface DiffOp { t: string; s: string }
/** Entrée de la palette de commandes. */
interface PaletteItem { icon: string; title: string; run: () => unknown; score?: number; sub?: string; hint?: string; keys?: string; /** Pastille de projet (HTML) à la place de l'icône. */ tile?: string }
interface PaletteSection { label: string; items: PaletteItem[] }
/** Liste d'autocomplétion des [[liens]]. */
interface Autocomplete { node: HTMLElement; sel: number; items: string[]; q: string }

const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) || 'null') as T | null) ?? d; } catch { return d; } };
const write = (k: string, v: unknown): void => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } };
const ui: UiState = Object.assign({ view: { type: 'home' }, id: null, side: true, theme: 'auto', backdrop: 'plain', tagsOpen: true, moreOpen: false, treeOpen: [] } as UiState, read<Partial<UiState>>('carnet.ui', {}));
const saveUI = () => write('carnet.ui', ui);
// Les fonds « Horizon » et « Mon image » ont été retirés : qui les avait retrouve le Ciel.
// Uni par défaut : le ciel ne revient que s'il a été choisi depuis (drapeau studio.backdrop.v3, lu aussi par boot.ts).
if (ui.backdrop !== 'sky' || !localStorage.getItem('studio.backdrop.v3')) ui.backdrop = 'plain';
let focusMode = false, ed: Editor | null = null, graph: Graph | null = null;

const SC = {
  palette: 'mod+k', ask: 'mod+shift+i', settings: 'mod+,', tasks: 'mod+shift+t', notifs: 'mod+shift+l', capture: 'mod+j', newNote: 'mod+alt+n', focus: 'mod+shift+f',
  today: 'mod+shift+d', graph: 'mod+shift+g', history: 'mod+shift+h', lock: 'mod+shift+l',
  workspace: 'mod+shift+a', sidebar: isMac ? 'ctrl+mod+s' : 'mod+alt+s', task: 'mod+enter', bold: 'mod+b', italic: 'mod+i',
};
const VIEWS: Record<string, { label: string; icon: string }> = {
  home: { label: 'Accueil', icon: 'home' }, dashboard: { label: 'Tableau de bord', icon: 'dash' }, usage: { label: 'Utilisation', icon: 'chart' }, planner: { label: 'Planification', icon: 'today' }, models: { label: 'Modèles', icon: 'cpu' }, commerce: { label: 'Boutiques', icon: 'shop' }, claude: { label: 'Claude', icon: 'sparkle' }, agents: { label: 'Automatisations', icon: 'bot' }, help: { label: 'Aide', icon: 'help' }, news: { label: 'Nouveautés', icon: 'bolt' }, projets: { label: 'Projets', icon: 'folder' }, settings: { label: 'Réglages', icon: 'gear' },
  today: { label: 'Aujourd’hui', icon: 'today' }, journal: { label: 'Journal', icon: 'journal' }, tasks: { label: 'Tâches', icon: 'check' }, linear: { label: 'Linear', icon: 'linear' }, github: { label: 'GitHub', icon: 'github' }, all: { label: 'Notes', icon: 'notes' },
  inbox: { label: 'Boîte de réception', icon: 'inbox' }, ephemeral: { label: 'Éphémères', icon: 'hourglass' },
  graph: { label: 'Graphe', icon: 'graph' }, trash: { label: 'Corbeille', icon: 'trash' },
};
/** Catégories de « Plus » dans la barre latérale (les vues absentes sont sautées) : ce qui n'est ni un projet, ni une note, ni un chiffre. */
const MORE_CATS: [string, string[]][] = [['Connexions', ['linear', 'github']], ['Outils', ['models', 'agents']], ['Extensions', ['commerce']], ['Studio', ['news', 'help']]];
const titleOf = (n: Note) => n.title.trim() || 'Sans titre';
const WIDE = new Set(['planner', 'models', 'commerce', 'graph', 'home', 'claude', 'settings', 'tasks', 'linear', 'github', 'agents', 'help', 'news', 'projets', 'journal', 'dashboard', 'usage']); // vues sans colonne de liste

function applyTheme() {
  const dark = ui.theme === 'dark' || (ui.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const skyOn = ui.backdrop !== 'plain';
  document.documentElement.dataset.backdrop = ui.backdrop;
  if (skyOn) sky.paint(dark);
  $('meta[name=theme-color]')?.setAttribute('content', skyOn ? '#050506' : dark ? '#08090a' : '#f2f2f3');
  window.webkit?.messageHandlers?.carnet?.postMessage({ type: 'theme', dark }); // app native : la fenêtre suit le thème
  graph?.redraw();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
// Le ciel est dessiné à la taille de l'écran : à redessiner seulement si la fenêtre passe sur un écran plus grand.
let skyTimer: ReturnType<typeof setTimeout> | undefined;
addEventListener('resize', () => { clearTimeout(skyTimer); skyTimer = setTimeout(() => { if (ui.backdrop !== 'plain') sky.paint(document.documentElement.dataset.theme === 'dark'); }, 400); });

// ---------- Enregistrement (différé, par note) ----------
const pending = new Map();
function scheduleSave(n: Note) {
  clearTimeout(pending.get(n.id));
  pending.set(n.id, setTimeout(() => flush(n.id), 450));
  setSaveState(false);
}
const saving = new Map(); // écritures en cours : on les attend avant de lire l'historique ou de changer de note
async function flush(id: string) {
  if (pending.has(id)) {
    clearTimeout(pending.get(id)); pending.delete(id);
    const n = store.get(id);
    if (n) {
      const job = (saving.get(id) || Promise.resolve()).then(() => store.saveNote(n)).catch((e: unknown) => { console.error(e); toast('Enregistrement impossible : ' + errMsg(e)); });
      saving.set(id, job);
      job.then(() => { if (saving.get(id) === job) saving.delete(id); });
    }
  }
  await saving.get(id);
  if (!pending.size) setSaveState(true);
}
const flushAll = async (): Promise<void> => { await Promise.all([...pending.keys()].map(flush)); };
function setSaveState(saved: boolean) {
  const s = $('.save-state'); if (!s) return;
  s.classList.toggle('busy', !saved);
  if (s.lastChild) s.lastChild.textContent = saved ? 'Enregistré sur cet appareil' : 'Enregistrement…';
}

// ---------- Vues et navigation ----------
function viewNotes(v = ui.view) {
  const all = [...store.notes.values()];
  if (v.type === 'trash') return all.filter(n => n.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
  let list = all.filter(n => !n.deletedAt);
  if (v.type === 'inbox') list = list.filter(n => n.inbox);
  if (v.type === 'agents') list = list.filter(n => (store.getBody(n) || '').includes('```agent'));
  if (v.type === 'ephemeral') return list.filter(n => n.expiresAt).sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0));
  if (v.type === 'tag') list = list.filter(n => store.meta(n).tags.some(t => t === v.tag || t.startsWith(v.tag + '/')));
  return list.sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (b.updated - a.updated));
}

async function setView(v: ViewState, { keepNote = false } = {}) {
  if (v.type !== 'projets') { const row = $(`#sidebar .side-item[data-view="${v.type}"]`); if (row) preSelect(row); } // palette, raccourci : la barre répond avant le rendu
  if (pending.size) await flushAll();
  ui.view = v;
  if (v.type === 'today') ui.id = (await store.dailyNote()).id;
  else if (!WIDE.has(v.type) && !keepNote) {
    const list = viewNotes();
    if (!list.some(n => n.id === ui.id)) ui.id = list[0]?.id ?? null;
  }
  document.body.classList.remove('pane-main');
  if (matchMedia('(max-width: 900px)').matches) ui.side = false;
  saveUI(); render();
}

async function openNote(id: string, { edit = false } = {}) {
  if (ui.id && ui.id !== id) await flush(ui.id);
  const n = store.get(id); if (!n) return;
  ui.id = id;
  for (const a of store.ancestors(n)) if (!ui.treeOpen.includes(a.id)) ui.treeOpen.push(a.id); // la note ouverte est visible dans l'arborescence
  const t = ui.view.type;
  if (WIDE.has(t) || (t !== 'today' && !viewNotes().some(x => x.id === id))) ui.view = { type: n.deletedAt ? 'trash' : 'all' };
  document.body.classList.add('pane-main');
  saveUI(); render();
  if (edit) { (n.title ? ed?.ne : ed?.title)?.focus(); }
}

async function newNote(props: Partial<Note> = {}): Promise<Note> {
  onboarding.mark('note');
  const v = ui.view;
  const body = v.type === 'tag' && !props.body ? `#${v.tag} ` : props.body || '';
  const n = await store.createNote({ ...props, body, inbox: v.type === 'inbox' });
  if (v.type === 'ephemeral') { n.expiresAt = Date.now() + 864e5; await store.saveNote(n, { version: false }); }
  await openNote(n.id, { edit: true });
  return n;
}

async function openByTitle(title: string) {
  const n = store.findByTitle(title) || await store.createNote({ title: title.trim() });
  openNote(n.id);
}

// ---------- Rendu : barre latérale ----------
/** Retour immédiat : la ligne touchée se marque choisie tout de suite, sans attendre le rendu de la vue (parfois long). Le repeint
 *  de la barre la remplace ; si rien ne vient (clic abandonné), elle est remise comme avant. Vrai si elle vient d'être marquée. */
let preTimer = 0;
function preSelect(row: HTMLElement): boolean {
  if (row.classList.contains('sel') || row.classList.contains('pre')) return false;
  const was = $$('#sidebar .side-item.sel');
  was.forEach(r => r.classList.remove('sel')); row.classList.add('sel', 'pre');
  clearTimeout(preTimer);
  preTimer = window.setTimeout(() => { if (row.isConnected && row.classList.contains('pre')) { row.classList.remove('sel', 'pre'); was.forEach(r => r.classList.add('sel')); } }, 900);
  return true;
}
const PRE_ROW = '#sidebar .side-item:is([data-view], [data-tag], [data-open-note], [data-pj-open]):not([data-act])';
document.addEventListener('pointerdown', e => { // dès l'appui : le clic ne suit que ~100 ms plus tard
  const t = target(e), row = t.closest<HTMLElement>(PRE_ROW);
  if (row && e.button === 0 && !e.ctrlKey && e.pointerType !== 'touch' && !t.closest('[data-side-more], [data-tree-toggle]')) preSelect(row);
}, true);

/** Trois barres, trois questions (refonte du 10 déc. 2026). Barre du haut : quel projet. Rail (icônes seules) : quelle activité.
 *  Barre latérale : quel élément de cette activité. Une vue appartient à une zone (`zoneOf`), et chaque chose n'a qu'une adresse. */
type Zone = 'home' | 'pilot' | 'proj' | 'write' | 'stats' | 'more' | 'none';
const ZONES: Record<Zone, { label: string; icon: string; side: boolean }> = {
  home: { label: 'Accueil', icon: 'home', side: false }, pilot: { label: 'Agents', icon: 'agent', side: false },
  proj: { label: 'Projet', icon: 'folder', side: true }, write: { label: 'Notes', icon: 'notes', side: true },
  stats: { label: 'Activité', icon: 'chart', side: false }, more: { label: 'Plus', icon: 'more', side: true }, none: { label: '', icon: '', side: false },
};
const ZONE_OF: Record<string, Zone> = { home: 'home', dashboard: 'stats', usage: 'stats', settings: 'none', planner: 'pilot', claude: 'pilot',
  all: 'write', tag: 'write', journal: 'write', ephemeral: 'write', inbox: 'write', today: 'write', tasks: 'write', trash: 'write', graph: 'write' };
/** Zone d'une vue. Un projet a deux faces : ses fils (zone Agents, le Salon apporte sa propre liste) et ses pages (zone Projet). */
const zoneOf = (v: ViewState): Zone => {
  if (v.type !== 'projets') return ZONE_OF[v.type] ?? 'more';
  const p = projectsModel.byId(v.project ?? '');
  return p && (v.tab ?? projectsPage.defaultTab(p)) === 'salon' && projectsPage.claudeAvailable() ? 'pilot' : 'proj';
};
/** Zone affichée : toujours celle de la vue ouverte (le rail ne montre jamais une zone pendant que la page en montre une autre). */
const zone = (): Zone => zoneOf(ui.view);
/** Vues de « Plus » disponibles ici (Modèles : app Mac ; Boutiques : extension allumée), et le menu que le rail en tire. */
const plusViews = (): string[] => [...(models.available() ? ['models'] : []), 'agents', ...(commerce.available() ? ['commerce'] : []), 'linear', 'github', 'news', 'help'];
function plusItems(): MenuItem[] {
  const have = plusViews(), out: MenuItem[] = [];
  for (const [label, types] of MORE_CATS) {
    const here = types.filter(t => have.includes(t)); if (!here.length) continue;
    if (out.length) out.push('-');
    out.push({ label }, ...here.map(t => ({ label: VIEWS[t]?.label ?? t, icon: VIEWS[t]?.icon ?? 'more', run: () => setView({ type: t }) })));
  }
  return out;
}
/** Dernière page ouverte de chaque projet (zone Projet) et dernière page d'Activité : le rail y ramène. */
const PROJ_TAB = 'studio.proj.tab';
const projTabs = read<Record<string, string>>(PROJ_TAB, {});
let statsLast = 'dashboard';
/** Page d'un projet où ramène la zone Projet : la dernière ouverte si elle existe encore, sinon la vue d'ensemble. */
function projTab(p: { id: string; kind?: string }): string {
  const full = projectsModel.byId(p.id), have = full ? projectsPage.tabsOf(full).map(t => t[0]) : [], last = projTabs[p.id];
  return last && last !== 'salon' && have.includes(last) ? last : full?.kind === 'social' ? 'recos' : 'overview';
}

function renderRail(z: Zone, dots: Partial<Record<Zone, number>>) {
  // Icônes seules (10 déc. 2026) : le nom vient en bulle au survol (`data-tip`, css/rail.css) et reste lu par les lecteurs d'écran.
  const btn = (k: Zone) => `<button class="rail-btn" data-zone="${k}" data-tip="${ZONES[k].label}" aria-label="${ZONES[k].label}">${ZONES[k].icon === 'agent' ? agentIcon('rail') : icon(ZONES[k].icon)}${dots[k] ? `<i class="rail-dot${k === 'pilot' ? ' live' : ''}"></i>` : ''}</button>`;
  const lock = vault.isOpen() ? 'Chiffré de bout en bout' : 'Non chiffré';
  paintIfChanged(need('#rail'), `
    <button class="ws rail-logo" data-act="workspace" aria-label="Menu Studio" data-tip="Studio">${logo()}</button>
    <div class="rail-zones">${btn('home')}${projectsPage.claudeAvailable() ? btn('pilot') : ''}${btn('proj')}${btn('write')}</div>
    <div class="rail-zones rail-rest">${btn('stats')}${btn('more')}</div>
    <div class="rail-foot">
      ${update.ready() ? `<button class="rail-btn rail-update" data-open-conn="maj" data-tip="Relancer pour mettre à jour" aria-label="Relancer pour mettre à jour">${icon('refresh')}<i class="rail-dot"></i></button>`
        : update.available() ? `<button class="rail-btn rail-update" data-open-conn="maj" data-tip="Mise à jour disponible" aria-label="Mise à jour disponible">${icon('download')}<i class="rail-dot"></i></button>` : ''}
      <button class="rail-btn" data-open-conn="${vault.enabled() ? 'appareils' : 'coffre'}" data-tip="${lock}" aria-label="${lock}">${icon(vault.isOpen() ? 'shield' : 'unlock')}</button>
      <button class="rail-btn" data-view="settings" data-tip="Réglages" aria-label="Réglages (${keys(SC.settings)})">${icon('gear')}</button>
    </div>`);
  // La sélection se pose sur les boutons en place : le rail n'est pas reconstruit à chaque changement de vue (pastilles et
  // icônes ne clignotent plus) et son fond glisse d'une zone à l'autre (groupe « rail » de ui/motion.ts).
  for (const b of $$('#rail .rail-btn[data-zone], #rail .rail-btn[data-view]')) {
    const on = b.dataset.view ? ui.view.type === 'settings' : ui.view.type !== 'settings' && b.dataset.zone === z;
    if (b.classList.contains('sel') !== on) b.classList.toggle('sel', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
}
/** Projet « en cours » : celui de la page ouverte (sauf Salon « Tous »), sinon le dernier ouvert. */
function contextProject(): string {
  const v = ui.view;
  if (v.type === 'projets') return v.project && !(zoneOf(v) === 'pilot' && salon.current().all) ? v.project : '';
  return projectsModel.byId(salonLast)?.id ?? '';
}
/** Clic sur une zone du rail : ouvre sa vue ; sur la zone déjà ouverte, replie ou rouvre la barre latérale.
 *  Agents et Projet gardent le projet en cours : on passe de ses fils à ses pages sans le rechoisir.
 *  « Plus » n'a pas de page à lui : il déroule un menu de ses vues (une fois dans l'une d'elles, la barre latérale les liste). */
async function pickZone(k: Zone, anchor?: HTMLElement): Promise<void> {
  if (zone() === k && ZONES[k].side) { toggleSidebar(); return; }
  if (k === 'more') { menu(anchor ?? need('#rail [data-zone="more"]'), plusItems()); return; }
  if (!ui.side && ZONES[k].side) toggleSidebar();
  const ctx = contextProject(), first = projectsModel.projects()[0]?.id ?? '';
  if (k === 'pilot') {
    const from = ui.view.type === 'projets' ? ctx : '', pid = from || salon.scopeOf() || ctx || first;
    // Depuis une page de projet : ses fils. D'ailleurs : le Salon tel qu'on l'a laissé (un projet, ou « Tous »).
    await (from ? openSideRow({ pjOpen: from, pjTab: 'salon' }) : pid ? setView({ type: 'projets', project: pid, tab: 'salon' }) : setView({ type: 'projets' }));
  } else if (k === 'proj') {
    const p = projectsModel.byId(ctx);
    await setView(p ? { type: 'projets', project: p.id, tab: projTab(p) } : { type: 'projets' });
  } else await setView({ type: k === 'home' ? 'home' : k === 'stats' ? statsLast : 'all' });
  if (ZONES[k].side && !ui.side && matchMedia('(max-width: 900px)').matches) toggleSidebar(); // tiroir : setView l'a fermé, on veut voir la zone
}

// Barre d'onglets du téléphone (≤ 640 px) : les cinq entrées du quotidien à portée de pouce, au lieu du tiroir seul.
const TABS: [string, string, string][] = [['home', 'home', 'Accueil'], ['all', 'notes', 'Notes'], ['tasks', 'check', 'Tâches'], ['agents', 'bot', 'Agents'], ['menu', 'sidebar', 'Menu']];
const tabbarHTML = () => `<nav class="tabbar" aria-label="Navigation">${TABS.map(([k, ic, label]) => `<button type="button" data-tab="${k}"${k === 'menu' ? ' data-act="sidebar"' : k === 'agents' ? '' : ` data-view="${k}"`}>${k === 'agents' ? agentIcon('tab') : icon(ic)}<span>${label}</span></button>`).join('')}</nav>`;
function syncTabbar() {
  const v = ui.view, z = zoneOf(v);
  const on: Record<string, boolean> = { home: v.type === 'home', all: z === 'write' && v.type !== 'today' && v.type !== 'tasks', tasks: v.type === 'tasks', agents: v.type === 'projets', menu: ui.side };
  for (const b of document.querySelectorAll<HTMLElement>('.tabbar [data-tab]')) { const sel = !!on[b.dataset.tab ?? '']; b.classList.toggle('sel', sel); if (sel) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
}

function renderSidebar() {
  syncTabbar();
  const idx = store.index(), v = ui.view;
  const count: Record<string, number> = { planner: planner.pending(), tasks: todo.openCount(), linear: notifs.unreadCount(), github: github.unseenCount(), ephemeral: idx.live.filter(n => n.expiresAt).length, news: news.pending() };
  // Une note de l'arborescence ouverte prend la surbrillance : la vue de liste (« Notes ») ne la partage pas.
  const tree = treeHTML(idx.live), inTree = tree.includes(' side-tree sel');
  const item = (type: string, sel = v.type === type) => `<button class="side-item${sel ? ' sel' : ''}" data-view="${type}">${icon(VIEWS[type]?.icon ?? 'notes')}<span>${VIEWS[type]?.label ?? type}</span>${count[type] ? sideCount(type, count[type]) : ''}</button>`;
  const tags = [...idx.tags].filter(([t]) => !t.startsWith('projet/')).sort((a, b) => a[0].localeCompare(b[0], 'fr'));
  const salonOn = projectsPage.claudeAvailable();
  // Mémoire du rail : dernier projet ouvert, sa dernière page (zone Projet), dernière page d'Activité.
  if (v.type === 'projets' && v.project && v.project !== salonLast) { salonLast = v.project; try { localStorage.setItem(SALON_LAST, v.project); } catch { /* plein */ } }
  if (v.type === 'projets' && v.project && v.tab && zoneOf(v) === 'proj' && projTabs[v.project] !== v.tab) { projTabs[v.project] = v.tab; write(PROJ_TAB, projTabs); }
  if (v.type === 'dashboard' || v.type === 'usage') statsLast = v.type;
  if (salonOn) projectsModel.projects().slice(0, 12).forEach(p => projectsPage.preloadSessions(p));
  const working = (pid: string): number => (salonOn ? projectsPage.sideSessions(pid).filter(s => s.live).length : 0);
  // Le rail (zones, réglages) est toujours là ; la barre latérale ne montre que la zone ouverte, et disparaît quand la zone
  // n'a rien à lister (Accueil, Agents dont le Salon apporte ses fils, Activité, Réglages) : l'espace va au contenu.
  const z = zone(), live = projectsModel.projects().reduce((a, p) => a + working(p.id), 0);
  renderRail(z, { pilot: live, more: (count.linear ?? 0) + (count.github ?? 0) });
  document.body.classList.toggle('side-none', !ZONES[z].side);
  const head = (title: string, actions = '') => `<div class="side-head"><span class="side-title">${title}</span>${actions}</div>`;
  // En tête de zone, l'action principale sur une ligne entière (« + Nouvelle note », « + Nouveau projet ») ;
  // puis des sections à petit intitulé.
  const newRow = (act: string, label: string, hint = '') => `<button class="side-new" data-act="${act}"${hint ? ` title="${label} (${hint})"` : ''}><i class="side-new-ic">${icon('plus')}</i><span>${label}</span></button>`;
  const cat = (label: string) => `<div class="side-cat">${label}</div>`;
  const more = plusViews();
  // Zone Projet : les pages du projet choisi dans la barre du haut, rangées par famille (plus de rangée d'onglets dans la
  // page) ; ses serveurs sous « Serveur », ses terminaux en pied. Sans projet choisi (« Tous ») : la liste des projets.
  const proj = z === 'proj' && v.type === 'projets' ? projectsModel.byId(v.project ?? '') : undefined;
  const projBody = (): string => {
    if (!proj) return head('Projets') + `<div class="side-scroll">
      ${newRow('pj-create', 'Nouveau projet')}
      <div class="side-group">${projectsModel.projects().map(p => `<button class="side-item side-sub" data-pj-open="${esc(p.id)}" data-pj-tab="${projTab(p)}">${projIcons.tile(p)}<span data-no-i18n>${esc(p.name)}</span>${working(p.id) ? sideCount('pj:' + p.id, working(p.id)) : ''}</button>`).join('') || `<p class="side-empty">Aucun projet pour l’instant.</p>`}</div>
    </div>`;
    const tab = v.tab ?? projectsPage.defaultTab(proj), servers = projectsPage.sideServers(proj.id), serving = tab === 'server' && servers.some(s => s.sel), terms = terminal.sideHTML(proj.id);
    const row = ([k, l, ic]: [string, string, string]) => `<button class="side-item${tab === k && !(k === 'server' && serving) ? ' sel' : ''}" data-pj-open="${esc(proj.id)}" data-pj-tab="${k}">${icon(ic)}<span>${esc(l)}</span></button>`
      + (k === 'server' ? servers.map(s => `<button class="side-item side-sub3${tab === 'server' && s.sel ? ' sel' : ''}" data-pj-open="${esc(proj.id)}" data-pj-tab="server" data-pj-server="${esc(s.id)}" title="${esc(s.dest)}">${icon('server')}<span>${esc(s.name)}</span><i class="side-more" data-side-more role="button" aria-label="Actions">${icon('more')}</i></button>`).join('') : '');
    return head(`<span class="side-pj">${projIcons.tile(proj)}<b data-no-i18n>${esc(proj.name)}</b></span>`) + `<div class="side-scroll">
      ${projectsPage.sideTabs(proj, tab).map(([title, tabs]) => `${cat(title)}<div class="side-group">${tabs.map(row).join('')}</div>`).join('')}
      ${terms ? `${cat('Terminaux')}<div class="side-group side-terms">${terms}</div>` : ''}
    </div>`;
  };
  const body = z === 'write' ? head(ZONES.write.label, voice.available() ? `<button class="icon-btn" data-act="voice" title="Note vocale" aria-label="Note vocale">${icon('mic')}</button>` : '')
      + `<div class="side-scroll">
      ${newRow('new', 'Nouvelle note', keys(SC.newNote))}
      <div class="side-group">${item('all', v.type === 'all' && !inTree)}${tree}${item('journal')}${item('tasks')}</div>
      ${tags.length ? sideFold('tags', 'tags', ui.tagsOpen, 'Tags', '', `<div class="side-group">${tags.map(([t, c]) => `<button class="side-item${v.type === 'tag' && v.tag === t ? ' sel' : ''}" data-tag="${esc(t)}"><i class="tag-dot" style="--c:var(--c-${hue(t)})"></i><span>${esc(t)}</span>${sideCount('tag:' + t, c)}</button>`).join('')}</div>`) : ''}
      ${cat('Ranger')}<div class="side-group">${item('graph')}${count.ephemeral || v.type === 'ephemeral' ? item('ephemeral') : ''}${item('trash')}</div>
    </div>`
    : z === 'proj' ? projBody()
    : z === 'more' ? head(ZONES.more.label)
      + `<div class="side-scroll">
      ${MORE_CATS.map(([label, types]) => { const here = types.filter(t => more.includes(t)); return here.length ? `${cat(label)}<div class="side-group">${here.map(t => item(t)).join('')}</div>` : ''; }).join('')}
    </div>`
    : '<div class="side-scroll"></div>';
  const html = `${body}
    <div id="plug-side"></div>
    ${usagebar.html()}`;
  // Redessinée à chaque enregistrement (donc à chaque pause de frappe) : rien n'est réécrit si rien n'a changé,
  // et le défilement est gardé quand elle l'est.
  const box = need('#sidebar'), top = $('.side-scroll', box)?.scrollTop ?? 0;
  const folds = new Map<string, boolean>(), rows = new Set<string>(), focus = box.contains(document.activeElement) ? focusKey(document.activeElement as HTMLElement) : '';
  box.querySelectorAll<HTMLElement>('[data-fold]').forEach(f => folds.set(f.dataset.fold ?? '', f.classList.contains('open')));
  box.querySelectorAll<HTMLElement>(SIDE_ROWS).forEach(r => rows.add(rowKey(r)));
  if (paintIfChanged(box, html)) {
    // Mouvement : les sections qui changent d'état repartent de l'ancien état (sans transition) puis glissent vers le nouveau ;
    // les lignes de projet jamais vues entrent en cascade. Un simple repeint identique ne passe jamais ici.
    const moved: [HTMLElement, boolean][] = [];
    box.querySelectorAll<HTMLElement>('[data-fold]').forEach(f => {
      const was = folds.get(f.dataset.fold ?? ''), now = f.classList.contains('open');
      if (was === undefined || was === now) return;
      setFold(f, was); moved.push([f, now]);
    });
    if (moved.length) { void box.offsetHeight; moved.forEach(([f, now]) => setFold(f, now)); }
    const sc = $('.side-scroll', box); if (sc) sc.scrollTop = top;
    if (rows.size) { let i = 0; box.querySelectorAll<HTMLElement>(SIDE_ROWS).forEach(r => { if (!rows.has(rowKey(r)) && !r.classList.contains('sel') && i < 10) motion.enter(r, { dy: 6, delay: i++ * 28, duration: 240 }); }); }
    if (focus) { const f = [...box.querySelectorAll<HTMLElement>('button')].find(b => focusKey(b) === focus); if (f && !f.closest('[inert]')) f.focus({ preventScroll: true }); }
  }
  plugins.refresh(); // #plug-side, redessiné aussi seul par les plugins
  projbar.refresh(); // barre des projets : projet choisi, agents au travail, fils en attente
}

/** Compteur de la barre : le chiffre roule quand sa valeur change (clé stable d'un repeint à l'autre, voir motion.ts). */
const SALON_LAST = 'studio.salon.last';
let salonLast: string = (() => { try { return localStorage.getItem(SALON_LAST) ?? ''; } catch { return ''; } })();
const sideCount = (key: string, n: number) => `<span class="side-count" data-mo="count" data-mo-key="sc:${esc(key)}">${n}</span>`;
/** Section repliable : le contenu reste rendu (masqué et inerte quand elle est fermée) pour que la hauteur s'anime. */
const sideFold = (id: string, act: string, open: boolean, label: string, badge: string, body: string) =>
  `<button class="side-label" data-act="${act}" aria-expanded="${open}" aria-controls="side-f-${id}">${icon('chevron')}${label}${badge}</button>`
  + `<div class="mo-fold side-fold${open ? ' open' : ''}" id="side-f-${id}" data-fold="${id}"${open ? '' : ' inert'}><div>${body}</div></div>`;
function setFold(f: HTMLElement, open: boolean) {
  f.classList.toggle('open', open); f.toggleAttribute('inert', !open);
  (f.previousElementSibling as HTMLElement | null)?.setAttribute('aria-expanded', String(open));
}
/** Lignes de projet (projet, onglets, conversations, serveurs, sous-agents) : clé stable pour repérer les nouvelles. */
const SIDE_ROWS = '.side-sub, .side-sub2, .side-sub3, .side-sub4';
const rowKey = (el: HTMLElement) => ['pjOpen', 'pjTab', 'pjSession', 'pjServer', 'pjSub', 'pjSalon', 'pjTerm'].map(k => el.dataset[k] ?? '').join('/');
/** Identité d'un bouton de la barre, pour rendre le focus clavier après un repeint. */
const focusKey = (el: HTMLElement) => { const k = [el.dataset.act, el.dataset.view, el.dataset.tag, el.dataset.openNote, el.dataset.openConn, rowKey(el).replace(/\//g, '')].filter(Boolean); return el.matches('#sidebar button') && k.length ? [...k, rowKey(el)].join('|') : ''; };

// Arborescence des sous-notes, rangée sous « Notes » : chaque note qui en a, à partir des racines, dépliable (ui.treeOpen).
const byTitle = (a: Note, b: Note) => titleOf(a).localeCompare(titleOf(b), 'fr', { numeric: true }) || a.created - b.created;
function treeHTML(live: Note[]): string {
  const kids = new Map<string, Note[]>();
  for (const n of live) { const p = store.parentOf(n); if (p) { let a = kids.get(p.id); if (!a) kids.set(p.id, a = []); a.push(n); } }
  const roots = live.filter(n => kids.has(n.id) && !store.parentOf(n)).sort(byTitle);
  if (!roots.length) return '';
  const noteOpen = !WIDE.has(ui.view.type) ? ui.id : null;
  const branch = (n: Note, d: number): string => {
    const ch = (kids.get(n.id) ?? []).sort(byTitle), open = ch.length > 0 && ui.treeOpen.includes(n.id);
    return `<button class="side-item side-tree${n.id === noteOpen ? ' sel' : ''}" data-open-note="${n.id}" style="--d:${d}" title="${esc(titleOf(n))}">`
      + (ch.length ? `<i class="tree-tog${open ? ' open' : ''}" data-tree-toggle="${n.id}" role="button" aria-label="${open ? 'Replier' : 'Déplier'}">${icon('chevron')}</i>` : '<i class="tree-tog"></i>')
      + `${icon(n.enc ? 'lock' : 'notes')}<span>${esc(titleOf(n))}</span>${ch.length ? sideCount('tree:' + n.id, ch.length) : ''}</button>`
      + (open ? ch.map(c => branch(c, d + 1)).join('') : '');
  };
  return roots.map(r => branch(r, 1)).join('');
}

/** ⇧⌘A et la palette : le Salon de tous les projets, en grille de quatre (l'ancien Espace agents n'est plus une vue à part). */
function openSalonGrid(): void {
  if (!projectsPage.claudeAvailable()) return;
  const pid = projectsModel.byId(salonLast)?.id ?? projectsModel.projects()[0]?.id ?? '';
  if (!pid) { void setView({ type: 'projets' }); return; }
  salon.setScope(''); salon.openAll('4');
}
/** Clic sur une ligne de projet de la barre latérale (projet, onglet, conversation, sous-agent, serveur). */
async function openSideRow(d: Record<string, string | undefined>): Promise<void> {
  if (d.pjOpen && d.pjTerm) { await terminal.show(d.pjOpen, d.pjTerm); return; } // le tiroir s'ouvre sur ce terminal
  if (d.pjOpen && d.pjSalon && d.pjSession) { salon.openThread(d.pjOpen, d.pjSession); return; } // le fil s'ouvre dans le Salon (qui ouvre l'onglet)
  // Le Salon est un seul lieu : « Salon » le montre pour tous les projets, un projet le filtre sur lui.
  if (d.pjOpen && !d.pjSession && d.pjSession === undefined && d.pjServer === undefined && (d.pjTab ?? projectsPage.defaultTab(projectsModel.byId(d.pjOpen))) === 'salon') salon.setScope(d.salonAll ? '' : d.pjOpen);
  if (d.pjOpen && d.pjSession !== undefined) projectsPage.openSession(d.pjOpen, d.pjSession || null, d.pjSub || null);
  if (d.pjOpen && d.pjServer !== undefined) projectsPage.openServer(d.pjOpen, d.pjServer);
  await setView({ type: 'projets', project: d.pjOpen || d.projectOpen || null, ...(d.pjTab ? { tab: d.pjTab } : {}) });
}
/** Barre du haut, palette : ouvre le projet dans l'activité en cours. Zone Projet : la même page si elle existe pour lui,
 *  sinon sa dernière page. Partout ailleurs : ses fils (le Salon filtré sur lui quand Claude Code est là). */
function openProjectHere(pid: string): Promise<void> | undefined {
  const p = projectsModel.byId(pid); if (!p) return;
  const v = ui.view;
  if (zoneOf(v) === 'proj') {
    const cur = v.project ? v.tab ?? '' : '';
    return openSideRow({ pjOpen: p.id, pjTab: cur && cur !== 'salon' && projectsPage.tabsOf(p).some(t => t[0] === cur) ? cur : projTab(p) });
  }
  return openSideRow({ pjOpen: p.id, pjTab: projectsPage.defaultTab(p) });
}
/** Onglet « Tous » de la barre du haut : zone Projet, la liste des projets ; ailleurs, les fils de tous les projets. */
function openAllProjects(): Promise<void> | undefined {
  const pid = projectsModel.byId(salonLast)?.id ?? projectsModel.projects()[0]?.id ?? '';
  if (zoneOf(ui.view) === 'proj' || !pid || !projectsPage.claudeAvailable()) return setView({ type: 'projets' });
  return openSideRow({ pjOpen: pid, pjTab: 'salon', salonAll: '1' });
}
/** Projet affiché, pour la barre du haut ; `all` quand rien n'est filtré (Salon « Tous », liste des projets). */
function shownProject(): { pid: string; all: boolean } {
  const v = ui.view; if (v.type !== 'projets') return { pid: '', all: false };
  if (!v.project) return { pid: '', all: true };
  return { pid: v.project, all: zoneOf(v) === 'pilot' && salon.current().all };
}
/** Menu d'une ligne de projet de la barre latérale : bouton « … » au survol, ou clic droit sur la ligne. */
function sideRowMenu(row: HTMLElement, anchor: Element | { x: number; y: number }): void {
  const d = { ...row.dataset }, p = projectsModel.byId(d.pjOpen ?? ''); if (!p) return;
  const go = () => void openSideRow(d);
  if (d.pjSession) return projectsPage.sideMenu(anchor, p, d.pjSession, d.pjSub ?? '', go);
  if (d.pjTerm) return terminal.sideMenu(anchor, p.id, d.pjTerm);
  if (d.pjServer) {
    const s = projectsPage.sideServers(p.id).find(x => x.id === d.pjServer);
    menu(anchor, [
      { label: 'Ouvrir le serveur', icon: 'server', run: go },
      ...(s?.dest ? [{ label: 'Copier l’adresse', icon: 'copy', hint: s.dest, run: () => navigator.clipboard.writeText(s.dest).then(() => toast('Adresse copiée'), () => toast('Copie impossible.')) }] : []),
    ]);
    return;
  }
  const open = (tab: string) => () => void setView({ type: 'projets', project: p.id, tab });
  menu(anchor, [
    { label: p.name },
    ...projectsPage.tabsOf(p).map(([k, l, ic]) => ({ label: l, icon: ic, run: open(k) })),
    ...(projectsPage.claudeAvailable() ? ['-' as const, { label: 'Nouvelle conversation', icon: 'compose', run: () => { projectsPage.openSession(p.id, null); open('sessions')(); } }] : []),
    ...(terminal.available() ? [{ label: 'Nouveau terminal', icon: 'terminal', run: () => terminal.openIn(p.id) }] : []),
  ]);
}

function workspaceMenu(anchor: HTMLElement) {
  menu(anchor, [
    { label: 'Réglages', icon: 'gear', keys: SC.settings, run: () => hub.openConnections('coffre') },
    { label: 'Aide et raccourcis', icon: 'help', run: openHelp },
    { label: 'Nouveautés', icon: 'bolt', run: news.open },
    ...(update.supported() ? [{ label: update.available() ? 'Installer la mise à jour…' : 'Mises à jour', icon: 'download', run: () => hub.openConnections('maj') }] : []),
    '-',
    { label: 'Thème' },
    { label: 'Automatique', checked: ui.theme === 'auto', run: () => setTheme('auto') },
    { label: 'Clair', checked: ui.theme === 'light', run: () => setTheme('light') },
    { label: 'Sombre', checked: ui.theme === 'dark', run: () => setTheme('dark') },
    '-',
    { label: 'Fond' },
    { label: 'Uni', checked: ui.backdrop === 'plain', run: () => setBackdrop('plain') },
    { label: 'Ciel', checked: ui.backdrop === 'sky', run: () => setBackdrop('sky') },
    '-',
    { label: 'Importer des fichiers…', icon: 'upload', run: () => need('#file').click() },
    { label: 'Exporter une sauvegarde', icon: 'download', run: exportJSON },
    ...(vault.isOpen() ? ['-' as const, { label: 'Verrouiller Studio', icon: 'lock', run: async () => { await flushAll(); try { sessionStorage.setItem('studio.manualLock', '1'); } catch { /* ignoré */ } vault.lock(); } }] : []),
  ]);
}

// ---------- Rendu : liste ----------
function noteItem(n: Note) {
  const m = store.meta(n), locked = store.isLocked(n);
  const p = store.parentOf(n), sub = (p ? `${titleOf(p)} › ` : '') + (locked ? 'Note chiffrée' : (m.snippet || 'Aucun contenu'));
  return `<button class="note-item${n.id === ui.id ? ' sel' : ''}" data-id="${n.id}">
    <span class="ni-row"><span class="ni-title">${n.pinned ? icon('pin') : ''}${n.enc ? icon(locked ? 'lock' : 'unlock') : ''}<span>${esc(titleOf(n))}</span></span><span class="ni-date">${rel(n.deletedAt || n.updated)}</span></span>
    <span class="ni-sub">${esc(sub)}</span>
    ${n.expiresAt ? `<span class="ni-badge">${icon('hourglass')}Autodestruction dans ${until(n.expiresAt)}</span>` : ''}
  </button>`;
}

function renderList() {
  const v = ui.view, box = need('#list');
  if (WIDE.has(v.type)) { paintIfChanged(box, ''); return; }
  const scroll = $('.list-scroll', box)?.scrollTop || 0;
  const title = v.type === 'tag' ? '#' + v.tag : VIEWS[v.type]?.label ?? '';
  let body, sub;
  if (v.type === 'today') {
    const daily = store.get(ui.id)?.daily === store.dayKey() ? store.get(ui.id) : [...store.notes.values()].find(n => n.daily === store.dayKey() && !n.deletedAt);
    const groups = store.openTasks(daily?.id), total = groups.reduce((s, g) => s + g.tasks.length, 0);
    sub = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    body = (daily ? `<button class="note-item${daily.id === ui.id ? ' sel' : ''}" data-id="${daily.id}"><span class="ni-title">${icon('today')}<span>Note du jour</span></span><span class="ni-sub">${esc(store.meta(daily).snippet || 'Vide pour l’instant')}</span></button>` : '')
      + `<div class="list-label">Tâches en cours${total ? ` · ${total}` : ''}</div>`
      + (groups.length ? groups.map(g => `<div class="task-group"><button class="tg-title${g.note.id === ui.id ? ' sel' : ''}" data-id="${g.note.id}">${esc(titleOf(g.note))}</button>${g.tasks.map(t => `<label class="tg-task"><input type="checkbox" data-note="${g.note.id}" data-line="${t.line}"><span>${esc(plain(t.text))}</span></label>`).join('')}</div>`).join('')
        : `<div class="list-empty">Rien en attente.<br>Les cases <code>- [ ]</code> non cochées de toutes tes notes apparaissent ici.</div>`);
  } else {
    const list = viewNotes();
    sub = `${list.length} note${list.length > 1 ? 's' : ''}`;
    const empty = ({ inbox: `Rien à ranger.<br>Note une idée avec ${kbd(SC.capture)} : sans tag, elle arrive ici en attendant d’être rangée.`, ephemeral: 'Aucune note éphémère.<br>Menu ⋯ d’une note → « Rendre éphémère » : elle s’effacera seule à la date choisie.', trash: 'La corbeille est vide.<br>Les notes supprimées y restent 30 jours.', tag: 'Aucune note avec ce tag.<br>Écris #' + esc(v.tag ?? '') + ' dans une note pour l’y ranger.', all: `Aucune note pour l’instant.<br>${kbd(SC.newNote)} pour en écrire une, ou <button class="link-btn" data-view="help">découvre comment faire</button>.` } as Record<string, string>)[v.type];
    body = list.length ? list.map(noteItem).join('') : `<div class="list-empty">${empty}</div>`;
    if (v.type === 'trash' && list.length) body = `<div class="list-note">Suppression définitive après 30 jours.</div>` + body;
  }
  const html = `<div class="list-head"><div class="lh-text"><h2>${v.type !== 'tag' ? icon(VIEWS[v.type]?.icon ?? 'notes') : `<i class="tag-dot" style="--c:var(--c-${hue(v.tag ?? '')})"></i>`}${esc(title)}</h2><span>${esc(sub)}</span></div>${v.type !== 'trash' ? `<button class="icon-btn" data-act="new" title="Nouvelle note (${keys(SC.newNote)})" aria-label="Nouvelle note">${icon('plus')}</button>` : ''}</div><div class="list-scroll">${body}</div>`;
  if (paintIfChanged(box, html)) need('.list-scroll', box).scrollTop = scroll;
}

// ---------- Rendu : zone principale ----------
const tb = (act: string, ic: string, title: string, combo = '', cls = '') => `<button class="icon-btn ${cls}" data-act="${act}" title="${esc(title)}${combo ? ` (${keys(combo)})` : ''}" aria-label="${esc(title)}">${icon(ic)}</button>`;
const tbLeft = () => `<div class="tb-side">${WIDE.has(ui.view.type) ? '' : tb('back', 'back', 'Retour à la liste', '', 'only-narrow')}${tb('sidebar', 'sidebar', 'Afficher ou masquer la barre latérale', SC.sidebar)}</div>`;
// Fil d'Ariane : vue courante › titre de la note. `trail` : niveaux intermédiaires d'une page ([libellé, attributs du bouton] ;
// sans attributs, le niveau n'est pas cliquable), par exemple Projets › Mon projet › Claude Code.
const crumb = (cur: string, trail: [string, string][] = []) => {
  const v = ui.view, parent = v.type === 'tag' ? '#' + v.tag : VIEWS[v.type]?.label, sep = icon('chevronRight');
  return `<div class="crumb">${parent && !WIDE.has(v.type) ? `<span>${esc(parent)}</span>${sep}` : ''}${trail.map(([l, a]) => (a ? `<button ${a}>${esc(l)}</button>` : `<span>${esc(l)}</span>`) + sep).join('')}<span class="crumb-cur">${esc(cur)}</span>${cat.html(v.type + (v.type === 'projets' ? ':' + (v.project ?? '') : ''))}</div>`;
};

/** Activité : Tableau de bord et Utilisation sont deux pages d'une même zone ; ce sélecteur tient lieu de fil d'Ariane. */
const statsCrumb = (): string => `<div class="crumb"><div class="tb-seg" role="tablist" aria-label="Activité">${(['dashboard', 'usage'] as const).map(k => `<button type="button" role="tab" data-view="${k}" aria-selected="${ui.view.type === k}"${ui.view.type === k ? ' class="sel"' : ''}>${VIEWS[k]?.label ?? k}</button>`).join('')}</div>${cat.html(ui.view.type)}</div>`;

function renderMain() {
  const main = need('#main');
  const keep: Keep | null = ed && ed.note.id === ui.id && ed.ne ? { f: ed.ne.state(), top: $('.note-scroll')?.scrollTop ?? 0, focus: ed.ne.hasFocus() } : null;
  closeAc(); graph?.destroy(); graph = null; ed?.ne?.destroy(); ed = null;
  document.body.classList.remove('lounge'); // posé par la fiche projet quand le Salon prend tout l'écran (projects/page.ts)
  if (ui.view.type === 'commerce' && !commerce.available()) ui.view = { type: 'home' }; // extension éteinte depuis la dernière fois
  dashboard.unmount(); usagePage.unmount();
  if (ui.view.type === 'graph') return mountGraph(main);
  if (ui.view.type === 'home') return home.mount(main);
  if (ui.view.type === 'dashboard') return dashboard.mount(main, { tbLeft, crumb: statsCrumb, setView: v => setView(v as ViewState) });
  if (ui.view.type === 'usage') return usagePage.mount(main, { tbLeft, crumb: statsCrumb, setView: v => setView(v as ViewState) });
  if (ui.view.type === 'claude') return chat.mount(main);
  if (ui.view.type === 'journal') return journal.mount(main);
  if (ui.view.type === 'settings') return hub.mountSettings(main, ui.view.tab || 'coffre');
  if (ui.view.type === 'tasks') return todo.mount(main);
  if (ui.view.type === 'agents') return automations.mount(main);
  if (ui.view.type === 'planner') return planner.mount(main, tbLeft() + (projectsPage.claudeAvailable() ? tb('to-agents', 'back', 'Retour aux fils') : ''));
  if (ui.view.type === 'projets') return projectsPage.mount(main);
  if (ui.view.type === 'models') return models.mount(main);
  if (ui.view.type === 'commerce') return commerce.mountAll(main);
  if (ui.view.type === 'help') return help.mount(main);
  if (ui.view.type === 'news') return news.mount(main, { setView, tbLeft, crumb, renderSidebar });
  if (ui.view.type === 'linear') return linearView.mount(main);
  if (ui.view.type === 'github') return githubPage.mount(main);
  const n = store.get(ui.id);
  if (!n) {
    main.innerHTML = `<header class="toolbar">${tbLeft()}</header><div class="empty"><div class="empty-card">${icon('notes')}<h3>Aucune note sélectionnée</h3><p>${kbd(SC.newNote)} nouvelle note<br>${kbd(SC.capture)} capture rapide<br>${kbd(SC.palette)} rechercher ou lancer une commande</p></div></div>`;
    return;
  }
  mountNote(main, n, keep);
}

function mountNote(main: HTMLElement, n: Note, keep: Keep | null): void {
  const locked = store.isLocked(n), trashed = !!n.deletedAt, ro = locked || trashed;
  main.innerHTML = `
    <header class="toolbar">
      ${tbLeft()}${crumb(titleOf(n), store.ancestors(n).map((a): [string, string] => [titleOf(a),`data-open-note="${esc(a.id)}"`]))}
      <div class="tb-side tb-right">
        ${n.expiresAt && !trashed ? `<button class="chip chip-warn" data-act="expire" title="Autodestruction le ${esc(full(n.expiresAt))}">${icon('hourglass')}${until(n.expiresAt)}</button>` : ''}
        ${n.enc && !trashed ? tb('lock', locked ? 'lock' : 'unlock', locked ? 'Note verrouillée' : 'Verrouiller maintenant', locked ? '' : SC.lock, 'on') : ''}
        ${ro || !noteai.eligible(n) ? '' : `<button class="btn btn-ghost nai-btn" data-act="ai" aria-pressed="${noteai.opened()}" title="Panneau IA : demander, améliorer, réécrire la sélection (${keys(SC.ask)})">${icon('sparkle')}<span>IA</span></button>`}
        ${ro || !projectsModel.projectOfNote(n) || !projectsPage.claudeAvailable() || !ai.linkable(n) ? '' : `<button class="btn btn-ghost" data-act="claude" title="Confier cette note à Claude Code, dans le projet ${esc(projectsModel.projectOfNote(n)?.name ?? '')}">${icon('terminal')}<span>Claude Code</span></button>`}
        ${ro ? '' : `<button class="btn btn-ghost pj-pick" data-act="project" title="Projet de la note">${icon('folder')}<span>${esc(projectsModel.projectOfNote(n)?.name ?? 'Projet')}</span></button>`}
        ${tb('more', 'more', 'Plus d’actions')}
      </div>
    </header>
    ${trashed ? `<div class="banner">${icon('trash')}<span>Cette note est dans la corbeille.</span><button class="btn" data-act="restore">Restaurer</button><button class="btn btn-danger" data-act="destroy">Supprimer définitivement</button></div>` : ''}
    <div class="note-wrap"><div class="note" style="--note-font:${NOTE_FONTS.find(f => f[0] === noteFont())?.[1] ?? 'var(--font)'}">
      <div class="note-head"><input class="title" placeholder="Sans titre" value="${esc(n.title)}" ${trashed ? 'disabled' : ''} aria-label="Titre" spellcheck="false" autocomplete="off"></div>
      ${locked ? `<div class="lock-pane"><form class="lock-card">${icon('lock')}<h3>Note chiffrée</h3><p>Le contenu est chiffré dans ce navigateur. Saisis le mot de passe pour le lire.</p><input type="password" placeholder="Mot de passe" autocomplete="off" aria-label="Mot de passe"><button class="btn btn-primary">Déverrouiller</button><p class="lock-err" role="alert"></p></form></div>`
      : `<div class="note-scroll"><div class="ed-host"></div><div class="note-foot"><section class="backlinks subnotes"></section><section class="backlinks"></section></div></div>`}
    </div><aside class="nai" hidden></aside></div>
    <footer class="status"><span class="save-state"><i></i><span>Enregistré sur cet appareil</span></span>${ro ? '' : fontSelect()}<span class="status-right"></span></footer>`;

  const E: Editor = { note: n, title: need<HTMLInputElement>('.title', main), ne: null, read: $('.note-foot', main), sorts: new Map(), titleAtFocus: n.title };
  ed = E;
  E.title.addEventListener('focus', () => { E.titleAtFocus = n.title; });
  E.title.addEventListener('input', () => { store.touch(n); n.title = E.title.value; n.updated = Date.now(); scheduleSave(n); const c = $('.crumb-cur', main); if (c) c.textContent = titleOf(n); });
  E.title.addEventListener('blur', async () => {
    const old = E.titleAtFocus; if (old == null || old === n.title || !old.trim()) return;
    const c = await store.renameLinks(old, n.title, n.id);
    if (c) toast(`Liens mis à jour dans ${c} note${c > 1 ? 's' : ''}`);
  });
  E.title.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); (E.ne || $<HTMLInputElement>('.lock-card input'))?.focus(); } });

  if (locked) {
    const form = need('.lock-card', main), input = need<HTMLInputElement>('input', form);
    form.addEventListener('submit', async e => {
      e.preventDefault(); if (!input.value) return;
      form.classList.add('busy');
      try { await store.unlock(n, input.value); }
      catch { form.classList.remove('busy'); form.classList.add('shake'); setTimeout(() => form.classList.remove('shake'), 400); need('.lock-err', form).textContent = 'Mot de passe incorrect.'; input.select(); }
    });
    if (!matchMedia('(max-width: 700px)').matches) input.focus();
    return;
  }
  bindFont(main);
  const scroller = need('.note-scroll', main);
  const ne = notesEd.mount(need('.ed-host', main), {
    // Source de vérité : les blocs. Un body modifié ailleurs (IA, agent, tâche cochée) l'emporte et les blocs sont recalculés.
    doc: blocks.docOf(n, store.getBody(n) ?? ''),
    readOnly: trashed,
    exists: t => !!store.findByTitle(t),
    fence: () => hub.fenceFor(n),
    onChange: doc => docChanged(n, doc),
    onPaint: root => {
      hub.hydrate(root);
      $$<HTMLTableElement>('table.sortable', root).forEach((t, i) => { const s = E.sorts.get(i); if (s) sortTable(t, s.col, s.dir); });
      paintTimers();
    },
    onCaret: updateAc,
    beforeKey: noteKey,
    // Bouton « Demander à l'IA » de la barre de mise en forme : ouvre la bulle sur la sélection.
    canAsk: () => askHook.enabled(),
    onAsk: () => bubble.open(),
  });
  E.ne = ne;
  noteai.mount(ro ? null : ne);
  const askHook = {
    auto: false,
    enabled: () => noteai.eligible(n) && noteai.linked(n) && !noteai.opened(), // panneau ouvert : la sélection s'y joint d'elle-même
    locked: () => !ai.notesAllowed(),
    unlock: () => noteai.allow(),
    run: (s: { s: number; e: number; text: string }, prompt: string) => noteai.quick(n, s, prompt),
    more: (s: { s: number; e: number; text: string }, prompt: string, answer: string) => noteai.adopt(n, s, prompt, answer),
  };
  const bubble = selask.attach(ne, askHook);
  ne.el.addEventListener('focusout', () => setTimeout(closeAc, 120));
  // Trait sous le titre dès que la note a défilé.
  const head = need('.note-head', main), edge = (): void => { head.classList.toggle('scrolled', scroller.scrollTop > 0); };
  scroller.addEventListener('scroll', edge, { passive: true });
  renderPreview();
  if (keep) { scroller.scrollTop = keep.top; if (keep.focus) ne.restore(keep.f); }
  edge();
}

/** Un changement venu de l'éditeur : le body est régénéré depuis les blocs (la note chiffrée ne garde pas les blocs sur le disque : le store les écarte). */
function docChanged(n: Note, doc: NoteDoc): void {
  const md = blocks.toMarkdown(doc);
  store.touch(n); if (!n.enc) n.doc = doc;
  store.setBody(n, md); n.updated = Date.now();
  if (md.includes(']]')) onboarding.mark('link');
  scheduleSave(n); schedulePreview(md.length > 30000 ? 400 : 150);
}

let previewRaf = 0, previewT = 0;
function schedulePreview(delay = 0) {
  if (delay) { clearTimeout(previewT); previewT = window.setTimeout(() => { previewT = 0; schedulePreview(); }, delay); return; }
  if (!previewRaf) previewRaf = requestAnimationFrame(() => { previewRaf = 0; renderPreview(); });
}
/** Sous-notes et rétroliens ne dépendent que des autres notes : refaits seulement quand l'index change. */
let linksCache: { idx: object; id: string; title: string; deleted: boolean; kids: string; back: string; count: number } | null = null;

/** Sous-notes, rétroliens et compteur de mots : le contenu de la note est dessiné par l'éditeur. */
function renderPreview() {
  if (!ed) return;
  const n = ed.note, body = store.getBody(n) ?? '';
  const index = store.index();
  let lc = linksCache;
  if (!lc || lc.idx !== index || lc.id !== n.id || lc.title !== n.title || lc.deleted !== !!n.deletedAt) {
    const kids = n.deletedAt ? [] : store.childrenOf(n.id);
    const kidsHTML = kids.length ? `<h4>${icon('notes')}Sous-notes · ${kids.length}<button class="link-btn sn-add" data-act="subnote">${icon('plus')}Ajouter</button></h4>${kids.map(k => `<button class="backlink" data-id="${k.id}"><strong>${esc(titleOf(k))}</strong><span>${esc(store.isLocked(k) ? 'Note chiffrée' : store.meta(k).snippet || 'Aucun contenu')}</span></button>`).join('')}` : '';
    const back = n.deletedAt ? [] : store.backlinks(n);
    const backHTML = back.length ? `<h4>${icon('link')}Rétroliens · ${back.length}</h4>${back.map(b => {
    const key = fold(n.title.trim());
    const line = (store.getBody(b) || '').split('\n').find(l => [...l.matchAll(LINK_RE)].some(m => fold(m[1].trim()) === key)) || '';
    return `<button class="backlink" data-id="${b.id}"><strong>${esc(titleOf(b))}</strong><span>${esc(plain(line).slice(0, 140))}</span></button>`;
  }).join('')}` : '';
    lc = linksCache = { idx: index, id: n.id, title: n.title, deleted: !!n.deletedAt, kids: kidsHTML, back: backHTML, count: back.length };
  }
  const sn = ed.read && $('.subnotes', ed.read); if (sn) paintIfChanged(sn, lc.kids);
  const bl = ed.read && $('.backlinks:not(.subnotes)', ed.read); if (bl) paintIfChanged(bl, lc.back);
  const back = { length: lc.count };
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  need('.status-right').innerHTML = `${back.length ? `<button class="status-btn" data-act="backlinks">${back.length} rétrolien${back.length > 1 ? 's' : ''}</button>` : ''}<span>${words} mot${words > 1 ? 's' : ''}</span>`;
}


function setFocus(on: boolean) {
  focusMode = on; document.body.classList.toggle('focus', on);
  if (on) { ed?.ne?.focus(); toast(`Mode focus — ${keys('esc')} pour quitter`); }
}

/** « Demander à l'IA » : le panneau de la note quand une note est ouverte à l'écran, la fenêtre générale sinon. */
function askAI(): void { if (ed && noteai.eligible(ed.note) && $('.nai')) noteai.open(); else hub.askAI(); }
function toggleSidebar() { ui.side = !ui.side; saveUI(); document.body.classList.toggle('no-side', !ui.side); document.body.classList.toggle('side-open', ui.side); syncTabbar(); }


/** Polices proposées pour les notes (réglage d'appareil `studio.noteFont`, appliqué par `--note-font` sur `.note`). */
const NOTE_FONTS: [string, string][] = [['', 'var(--font)'], ['serif', 'Georgia, "Times New Roman", serif'], ['mono', 'var(--mono)'], ['rounded', 'ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif'], ['hand', '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive']];
const FONT_LABELS: Record<string, string> = { '': 'Police par défaut', serif: 'Serif', mono: 'Monospace', rounded: 'Arrondie', hand: 'Manuscrite' };
const noteFont = (): string => { try { return localStorage.getItem('studio.noteFont') ?? ''; } catch { return ''; } };
function fontSelect(): string {
  return `<select class="fmt-font" aria-label="Police des notes" title="Police des notes">${NOTE_FONTS.map(([k]) => `<option value="${k}"${k === noteFont() ? ' selected' : ''}>${FONT_LABELS[k]}</option>`).join('')}</select>`;
}
function bindFont(main: HTMLElement): void {
  const sel = $<HTMLSelectElement>('.fmt-font', main); if (!sel) return;
  sel.addEventListener('change', () => {
    try { localStorage.setItem('studio.noteFont', sel.value); } catch { /* stockage refusé : la police vaut pour cette note seulement */ }
    need('.note', main).style.setProperty('--note-font', NOTE_FONTS.find(f => f[0] === sel.value)?.[1] ?? 'var(--font)');
  });
}

// Autocomplétion des [[liens]]
let ac: Autocomplete | null = null;
function updateAc(): void {
  const E = ed, ne = E?.ne;
  if (!E || !ne || !ne.hasFocus()) { closeAc(); return; }
  const m = ne.textBefore()?.match(/\[\[([^\[\]\n|]*)$/), at = ne.caretPoint();
  if (!m || !at) { closeAc(); return; }
  const q = m[1] ?? '';
  const items = store.index().live.filter(n => n.id !== E.note.id && n.title.trim())
    .flatMap(n => { const f = fuzzy(q, n.title); return f ? [{ n, f }] : []; })
    .sort((a, b) => b.f.score - a.f.score || b.n.updated - a.n.updated).slice(0, 7).map(x => x.n.title.trim());
  if (q.trim() && !items.some(t => fold(t) === fold(q.trim()))) items.push(q.trim());
  if (!items.length) { closeAc(); return; }
  if (!ac) { const node = el('<div class="ac" role="listbox"></div>'); ac = { node, sel: 0, items: [], q: '' }; need('#layer').append(node); node.addEventListener('mousedown', e => { e.preventDefault(); const b = target(e).closest('[data-i]'); if (b) pickAc(num(b, 'i')); }); }
  const A = ac;
  A.items = items; A.q = q; A.sel = Math.min(A.sel, items.length - 1);
  paintAc();
  const { x, y } = at, w = A.node.offsetWidth, h = A.node.offsetHeight;
  A.node.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  A.node.style.top = (y + h > innerHeight - 8 ? y - h - 28 : y + 4) + 'px';
}
function paintAc(): void {
  const A = ac; if (!A) return;
  A.node.innerHTML = A.items.map((t, i) => `<div class="ac-item${i === A.sel ? ' sel' : ''}" data-i="${i}" role="option">${icon(store.findByTitle(t) ? 'notes' : 'plus')}<span>${esc(t)}</span>${store.findByTitle(t) ? '' : '<em>nouvelle note</em>'}</div>`).join('');
}
function pickAc(i: number): void {
  const ne = ed?.ne, A = ac; if (!ne || !A) return;
  const title = A.items[i], q = A.q;
  if (title === undefined) return;
  const closed = ne.textAfter().startsWith(']]');
  closeAc();
  ne.replaceNear(q.length, closed ? 2 : 0, title + ']]');
}
function closeAc() { if (!ac) return false; ac.node.remove(); ac = null; return true; }

/** Touches traitées avant l'éditeur : liste d'autocomplétion ouverte, ⌘↵ (crée, coche ou décoche la tâche du bloc courant). */
function noteKey(e: KeyboardEvent): boolean {
  if (ac) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ac.sel = (ac.sel + (e.key === 'ArrowDown' ? 1 : -1) + ac.items.length) % ac.items.length; paintAc(); return true; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickAc(ac.sel); return true; }
  }
  if (e.isComposing || !ed?.ne || !matches(e, SC.task)) return false;
  e.preventDefault();
  const ne = ed.ne, f = ne.state(); if (!f || ne.readOnly()) return true;
  const doc = structuredClone(ne.doc()), // copie : l'état d'avant reste intact pour l'annulation
    hit = (list: Block[]): Block | null => { for (const b of list) { if (b.id === f.id) return b; const c = hit(b.children ?? []); if (c) return c; } return null; }, b = hit(doc.blocks);
  if (!b || b.type === 'code' || b.type === 'divider' || b.type === 'image') return true;
  if (b.type === 'todo') { if (b.checked) delete b.checked; else b.checked = true; delete b.doing; }
  else b.type = 'todo';
  ne.setDoc(doc); ne.restore(f); docChanged(ed.note, ne.doc());
  return true;
}

// ---------- Blocs intelligents : tableaux triables et minuteurs ----------
function sortTable(table: HTMLTableElement, col: number, dir: number) {
  const body = table.tBodies[0]; if (!body) return;
  const rows = [...body.rows];
  const num = (s: string) => { const t = s.replace(/[\s  €$£%]/g, '').replace(',', '.'); return t !== '' && !isNaN(Number(t)) ? Number(t) : null; };
  const val = (r: HTMLTableRowElement) => r.cells[col]?.textContent?.trim() ?? '';
  const numeric = rows.every(r => val(r) === '' || num(val(r)) !== null);
  rows.sort((a, b) => (numeric ? (num(val(a)) ?? -Infinity) - (num(val(b)) ?? -Infinity) : val(a).localeCompare(val(b), 'fr', { numeric: true, sensitivity: 'base' })) * dir);
  body.append(...rows);
  [...(table.tHead?.rows[0]?.cells ?? [])].forEach((th, i) => th.setAttribute('aria-sort', i === col ? (dir > 0 ? 'ascending' : 'descending') : 'none'));
}

const timers = read<Record<string, TimerState>>('carnet.timers', {});
const saveTimers = () => write('carnet.timers', timers);
const tLeft = (t: TimerState | undefined, dur: number): number => !t || t.dur !== dur ? dur : t.endAt ? Math.max(0, (t.endAt - Date.now()) / 1000) : t.left ?? dur;
const fmt = (s: number) => { s = Math.ceil(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
function paintTimers(): void {
  if (!ed?.ne) return;
  const id = ed.note.id;
  for (const node of $$('.timer', ed.ne.el)) {
    const dur = num(node, 'dur'), t = timers[`${id}:${node.dataset.timer}`], left = tLeft(t, dur);
    const running = !!(t && t.dur === dur && t.endAt);
    node.classList.toggle('running', running); node.classList.toggle('done', left <= 0);
    node.style.setProperty('--p', (1 - left / dur) * 100 + '%');
    need('.timer-time', node).textContent = left <= 0 ? 'Terminé' : fmt(left);
    need('.timer-toggle', node).title = running ? 'Pause' : 'Démarrer';
  }
}
function toggleTimer(node: HTMLElement, reset: boolean): void {
  if (!ed) return;
  const key = `${ed.note.id}:${node.dataset.timer}`, dur = num(node, 'dur'), t = timers[key], left = tLeft(t, dur);
  if (reset) delete timers[key];
  else if (t && t.dur === dur && t.endAt) timers[key] = { dur, left };
  else {
    timers[key] = { dur, endAt: Date.now() + (left > 0 ? left : dur) * 1000 };
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  }
  saveTimers(); paintTimers();
}
function tickTimers() {
  // Quatre fois par seconde : rien à faire tant qu'aucun minuteur ne tourne (avant, chaque minuteur affiché était
  // réécrit à chaque tour, même à l'arrêt).
  const running = Object.values(timers).some(t => t.endAt);
  if (!running) return;
  let changed = false;
  for (const [key, t] of Object.entries(timers)) {
    if (!t.endAt || t.endAt > Date.now()) continue;
    timers[key] = { dur: t.dur, left: 0 }; changed = true;
    const n = store.get(key.split(':')[0]);
    if (!n) { delete timers[key]; continue; }
    toast(`Minuteur terminé — ${titleOf(n)}`, { label: 'Ouvrir', run: () => openNote(n.id) });
    try { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(0.15, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.9); o.start(); o.stop(a.currentTime + 0.9); } catch { /* son indisponible */ }
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification(i18n.t('Minuteur terminé'), { body: titleOf(n) });
  }
  if (changed) saveTimers();
  if (changed || !document.hidden) paintTimers();
}

async function toggleTask(n: Note, line: number) {
  await flush(n.id);
  await store.toggleTask(n, line);
  syncDoc(n); renderPreview();
}

/** Le texte de la note a changé en dehors de l'éditeur (agent, IA, tâche cochée, synchro) : le body gagne, les blocs sont recalculés. */
function syncDoc(n: Note): void {
  const ne = ed?.note === n ? ed.ne : null; if (!ne) return;
  const body = store.getBody(n) ?? '';
  if (body === ne.markdown()) return;
  const f = ne.state(), top = need('.note-scroll').scrollTop;
  ne.setDoc(blocks.fromMarkdown(body)); ne.restore(f); need('.note-scroll').scrollTop = top;
}

// Une note modifiée en dehors de l'éditeur (agent, IA, synchro) : on recharge le texte affiché.
function refreshNote(n: Note) {
  if (!n || ed?.note !== n || !ed.ne) return;
  syncDoc(n); renderPreview();
}
function insertBlock(text: string) {
  const ne = ed?.ne; if (!ne || ne.readOnly()) return;
  const end = ne.selectionText()?.end;
  if (end == null) ne.appendEnd(text); else ne.insertAfter(end, text);
}
// « #todo » sur une seule ligne : la tâche va dans la liste « Tâches » plutôt que dans une nouvelle note.
async function captureTodo(text: string) {
  const r = await todo.add(text.replace(/(^|\s)#todo\b/gi, ' ').replace(/\s+/g, ' ').trim());
  if (r) toast(`Ajoutée aux tâches${r.due ? ' · échéance enregistrée' : ''}`, { label: 'Voir', run: () => setView({ type: 'tasks' }) });
  return r;
}
// Une capture déclenche les automatisations « déclencheur: capture » (sauf note privée).
function announceCapture(n: Note): void {
  onboarding.mark('note');
  if (!n.enc && !store.meta(n).tags.some(t => /^priv[ée]/.test(t))) events.emit('capture', `${n.title}\n\n${store.getBody(n) ?? ''}`, { noteId: n.id });
}
async function quickCapture(text: string) {
  onboarding.mark('note');
  const c = parseCapture(text);
  if (c.isTodo && !text.trim().includes('\n')) return captureTodo(text);
  const n = await store.createNote({ title: c.title, body: c.body, inbox: !c.tags.length });
  announceCapture(n);
  toast(c.tags.length ? `Rangée dans ${c.tags.map(t => '#' + t).join(' ')}` : 'Ajoutée à la boîte de réception', { label: 'Ouvrir', run: () => openNote(n.id) });
  return n;
}

// ---------- Actions sur la note ----------
async function trash(n: Note) {
  await flush(n.id);
  await store.trashNote(n);
  if (ui.id === n.id) { ui.id = viewNotes()[0]?.id ?? null; document.body.classList.remove('pane-main'); saveUI(); render(); }
  toast(`« ${titleOf(n)} » placée dans la corbeille`, { label: 'Annuler', run: async () => { await store.restoreNote(n); openNote(n.id); } });
}
async function destroy(n: Note) {
  if (!await confirmBox({ title: 'Supprimer définitivement ?', text: `« ${titleOf(n)} » et tout son historique seront effacés de ce navigateur. Cette action est irréversible.`, ok: 'Supprimer', danger: true })) return;
  await store.destroyNote(n.id);
  if (ui.id === n.id) { ui.id = viewNotes()[0]?.id ?? null; saveUI(); render(); }
}
async function togglePin(n: Note) { n.pinned = !n.pinned; await store.saveNote(n, { version: false }); }
async function setExpire(n: Note, ts: number | null) {
  n.expiresAt = ts; await store.saveNote(n, { version: false }); renderMain();
  toast(ts ? `Autodestruction ${full(ts)}` : 'Cette note ne s’autodétruira plus');
}
type Anchor = Element | { x: number; y: number };
function expireMenu(anchor: Anchor, n: Note): void {
  const now = new Date(), tonight = new Date(now); tonight.setHours(23, 59, 0, 0);
  const inH = (h: number) => () => setExpire(n, Date.now() + h * 3600e3);
  menu(anchor, [
    { label: 'Autodestruction' },
    { label: 'Dans 1 heure', run: inH(1) },
    ...(tonight.getTime() - now.getTime() > 3600e3 ? [{ label: 'Ce soir', hint: '23:59', run: () => setExpire(n, tonight.getTime()) }] : []),
    { label: 'Dans 24 heures', run: inH(24) }, { label: 'Dans 7 jours', run: inH(168) }, { label: 'Dans 30 jours', run: inH(720) },
    { label: 'Choisir une date…', run: () => {
      const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
      const m = modal({ title: 'Autodestruction', cls: 'small', html: `<p class="modal-text">À cette date, la note et son historique seront effacés définitivement, sans passer par la corbeille.</p><form><input type="datetime-local" class="field" required min="${local(new Date())}" value="${local(new Date(n.expiresAt || Date.now() + 864e5))}" autofocus><div class="modal-actions"><button type="button" class="btn" data-x>Annuler</button><button class="btn btn-primary">Programmer</button></div></form>` });
      need('[data-x]', m.node).onclick = m.close;
      need('form', m.node).onsubmit = e => { e.preventDefault(); const ts = new Date(need<HTMLInputElement>('input', m.node).value).getTime(); if (ts > Date.now()) { m.close(); setExpire(n, ts); } };
    } },
    ...(n.expiresAt ? ['-' as const, { label: 'Ne plus détruire', run: () => setExpire(n, null) }] : []),
  ]);
}

function encryptDialog(n: Note): void {
  if (!cr.available()) { toast('Le chiffrement nécessite une page servie en HTTPS (ou en local).'); return; }
  const m = modal({ title: 'Chiffrer cette note', cls: 'small', html: `<p class="modal-text">Le contenu sera chiffré dans ce navigateur (AES-256). Le titre reste visible, et l’historique actuel en clair est effacé.<br><strong>Aucune récupération possible si tu oublies le mot de passe.</strong></p><form><input type="password" class="field" placeholder="Mot de passe" autocomplete="new-password" required autofocus><input type="password" class="field" placeholder="Confirmer" autocomplete="new-password" required><p class="lock-err" role="alert"></p><div class="modal-actions"><button type="button" class="btn" data-x>Annuler</button><button class="btn btn-primary">Chiffrer</button></div></form>` });
  need('[data-x]', m.node).onclick = m.close;
  need('form', m.node).onsubmit = async e => {
    e.preventDefault();
    const [a, b] = $$<HTMLInputElement>('input', m.node);
    if (!a || !b) return;
    if (a.value !== b.value) { need('.lock-err', m.node).textContent = 'Les deux mots de passe ne correspondent pas.'; b.select(); return; }
    await flush(n.id); await store.encryptNote(n, a.value);
    m.close(); renderMain(); toast('Note chiffrée');
  };
}
async function lockAction(n: Note): Promise<void> {
  if (!n.enc) { encryptDialog(n); return; }
  if (store.isLocked(n)) { $('.lock-card input')?.focus(); return; }
  await flush(n.id); store.lock(n.id);
}
async function removeEncryption(n: Note) {
  if (!await confirmBox({ title: 'Retirer le chiffrement ?', text: 'Le contenu sera de nouveau enregistré en clair dans ce navigateur.', ok: 'Retirer' })) return;
  await flush(n.id); await store.decryptNote(n); renderMain(); toast('Chiffrement retiré');
}

// ---------- Sous-notes ----------
async function newSubNote(p: Note): Promise<void> {
  onboarding.mark('note');
  await flush(p.id);
  const n = await store.createNote({ parent: p.id });
  await openNote(n.id, { edit: true });
}
async function setParent(n: Note, parent: Note | null): Promise<void> {
  if (parent && store.within(parent, n)) { toast('Une note ne peut pas être rangée sous l’une de ses sous-notes.'); return; }
  n.parent = parent?.id ?? null;
  if (parent && !ui.treeOpen.includes(parent.id)) ui.treeOpen.push(parent.id);
  await store.saveNote(n, { version: false });
  saveUI(); render();
  toast(parent ? `Rangée sous « ${titleOf(parent)} »` : 'Sortie de sa note parente');
}
/** Choix de la note parente : recherche parmi les notes, sauf la note elle-même et ses sous-notes. */
function parentDialog(n: Note): void {
  const m = modal({ title: 'Ranger sous une note', cls: 'small', html: `<input class="field" placeholder="Rechercher une note…" aria-label="Note parente" autocomplete="off" spellcheck="false" autofocus><div class="pal-list pick-list"></div>` });
  const input = need<HTMLInputElement>('input', m.node), list = need('.pick-list', m.node);
  const paint = () => {
    const q = input.value.trim();
    const found = store.index().live.flatMap(x => {
      if (x.id === n.parent || store.within(x, n)) return [];
      const f = q ? fuzzy(q, titleOf(x)) : { score: x.updated / 1e12, pos: [] as number[] };
      return f ? [{ x, f }] : [];
    }).sort((a, b) => b.f.score - a.f.score).slice(0, 30);
    list.innerHTML = found.length ? found.map(({ x, f }) => { const path = store.ancestors(x).map(titleOf).join(' › '); return `<button class="pal-item" data-pick="${x.id}">${icon('notes')}<span class="pal-main"><span class="pal-title">${hl(titleOf(x), f.pos)}</span>${path ? `<span class="pal-sub">${esc(path)}</span>` : ''}</span></button>`; }).join('') : `<div class="pal-empty">Aucune note</div>`;
  };
  input.addEventListener('input', paint); paint();
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $<HTMLElement>('[data-pick]', list)?.click(); } });
  list.addEventListener('click', e => { const b = target(e).closest('[data-pick]'), p = store.get(b?.dataset.pick); if (!p) return; m.close(); void setParent(n, p); });
}

function moreMenu(anchor: Anchor, n: Note): void {
  if (n.deletedAt) { menu(anchor, [{ label: 'Restaurer', icon: 'restore', run: () => store.restoreNote(n).then(() => openNote(n.id)) }, { label: 'Supprimer définitivement', icon: 'trash', danger: true, run: () => destroy(n) }]); return; }
  const locked = store.isLocked(n);
  menu(anchor, [
    ...(locked ? [] : <MenuItem[]>[
      { label: 'Historique des versions', icon: 'history', keys: SC.history, run: () => openHistory(n) },
      { label: 'Mode focus', icon: 'focus', keys: SC.focus, run: () => setFocus(!focusMode) },
      '-']),
    { label: 'Nouvelle sous-note', icon: 'plus', run: () => newSubNote(n) },
    { label: 'Ranger sous une note…', icon: 'notes', run: () => parentDialog(n) },
    ...(store.parentOf(n) ? [{ label: `Sortir de « ${titleOf(store.parentOf(n) as Note)} »`, icon: 'back', run: () => setParent(n, null) }] : []),
    '-',
    { label: n.pinned ? 'Désépingler' : 'Épingler en haut', icon: 'pin', run: () => togglePin(n) },
    { label: n.expiresAt ? 'Modifier l’autodestruction…' : 'Rendre éphémère…', icon: 'hourglass', run: () => expireMenu(anchor, n) },
    ...(n.enc ? (locked ? [] : [{ label: 'Retirer le chiffrement', icon: 'unlock', run: () => removeEncryption(n) }]) : [{ label: 'Chiffrer…', icon: 'lock', run: () => encryptDialog(n) }]),
    ...(n.inbox ? [{ label: 'Sortir de la boîte de réception', icon: 'inbox', run: async () => { n.inbox = false; await store.saveNote(n, { version: false }); } }] : []),
    '-',
    { label: 'Copier le lien [[…]]', icon: 'copy', run: () => navigator.clipboard?.writeText(`[[${titleOf(n)}]]`).then(() => toast('Lien copié')) },
    ...(locked ? [] : [{ label: 'Exporter en Markdown', icon: 'download', run: () => exportNote(n) }]),
    '-',
    { label: 'Placer dans la corbeille', icon: 'trash', danger: true, run: () => trash(n) },
  ]);
}

// ---------- Historique et diff ----------
async function openHistory(n: Note): Promise<void> {
  if (store.isLocked(n)) { toast('Déverrouille la note pour voir son historique.'); return; }
  await flush(n.id);
  const vs = await store.versions(n.id), cur = store.getBody(n) ?? '';
  if (!vs.length) { toast('Pas encore d’historique pour cette note.'); return; }
  const m = modal({ cls: 'history', html: `<aside class="hist-list"><h3>Historique</h3><div class="hist-scroll">${vs.map((v, i) => `<button class="hist-item" data-i="${i}"><strong>${esc(full(v.ts))}</strong><span>${v.body === cur && v.title === n.title ? 'Version actuelle' : esc(rel(v.ts))}</span></button>`).join('')}</div></aside><section class="hist-main"><header class="hist-head"></header><div class="diff"></div></section>` });
  const show = (i: number) => {
    const v = vs[i]; if (!v) return;
    const same = v.body === cur && v.title === n.title;
    $$('.hist-item', m.node).forEach((b, k) => b.classList.toggle('sel', k === i));
    const ops = diffLines(v.body ?? '', cur), add = ops.filter(o => o.t === '+').length, delc = ops.filter(o => o.t === '-').length;
    need('.hist-head', m.node).innerHTML = `<div><strong>${esc(v.title.trim() || 'Sans titre')}</strong><span>${same ? 'Identique à la note actuelle' : `Depuis cette version : <b class="add">+${add}</b> <b class="del">−${delc}</b> ligne${add + delc > 1 ? 's' : ''}`}</span></div><button class="btn btn-primary" ${same ? 'disabled' : ''}>Restaurer cette version</button><button class="icon-btn" data-close aria-label="Fermer">✕</button>`;
    need('.hist-head .btn', m.node).onclick = async () => { await store.restoreVersion(n, v); m.close(); renderMain(); toast('Version restaurée', { label: 'Historique', run: () => openHistory(n) }); };
    need('[data-close]', m.node).onclick = m.close;
    need('.diff', m.node).innerHTML = diffHtml(ops) + (v.title !== n.title ? `<div class="diff-note">Titre à cette date : « ${esc(v.title)} »</div>` : '');
  };
  need('.hist-list', m.node).addEventListener('click', e => { const b = target(e).closest('.hist-item'); if (b) show(num(b, 'i')); });
  need('.hist-list', m.node).addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = $$('.hist-item', m.node), i = items.findIndex(b => b.classList.contains('sel')), k = Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    items[k]?.focus(); show(k);
  });
  const first = vs.length > 1 && vs[0]?.body === cur && vs[0]?.title === n.title ? 1 : 0;
  show(first); $$('.hist-item', m.node)[first]?.focus();
}

function diffHtml(ops: DiffOp[]): string {
  const out: string[] = [], row = (t: string, html: string) => out.push(`<div class="dl ${t === '+' ? 'add' : t === '-' ? 'del' : ''}"><i>${t === '=' ? '' : t === '-' ? '−' : '+'}</i><span>${html || '&nbsp;'}</span></div>`);
  let i = 0;
  while (i < ops.length) {
    if (ops[i].t === '=') {
      let j = i; while (j < ops.length && ops[j].t === '=') j++;
      const run = ops.slice(i, j);
      if (run.length > 8) { run.slice(0, i ? 3 : 0).forEach((o: DiffOp) => row('=', esc(o.s))); out.push(`<div class="dl skip"><span>⋯ ${run.length - (i ? 3 : 0) - (j < ops.length ? 3 : 0)} lignes identiques</span></div>`); if (j < ops.length) run.slice(-3).forEach((o: DiffOp) => row('=', esc(o.s))); }
      else run.forEach((o: DiffOp) => row('=', esc(o.s)));
      i = j; continue;
    }
    let j = i; const dels: string[] = [], adds: string[] = [];
    while (j < ops.length && ops[j].t !== '=') { (ops[j].t === '-' ? dels : adds).push(ops[j].s); j++; }
    if (dels.length === adds.length) { // lignes modifiées : diff mot à mot
      dels.forEach((d, k) => {
        const w = diffWords(d, adds[k]);
        row('-', w.filter(o => o.t !== '+').map(o => o.t === '-' ? `<mark>${esc(o.s)}</mark>` : esc(o.s)).join(''));
        row('+', w.filter(o => o.t !== '-').map(o => o.t === '+' ? `<mark>${esc(o.s)}</mark>` : esc(o.s)).join(''));
      });
    } else { dels.forEach(s => row('-', esc(s))); adds.forEach(s => row('+', esc(s))); }
    i = j;
  }
  return out.join('');
}

// ---------- Capture rapide ----------
function parseCapture(text: string): { title: string; body: string; tags: string[]; isTodo: boolean } {
  const lines = text.trim().split('\n'), tags = [...new Set([...text.matchAll(/(^|\s)#([\p{L}\d][\p{L}\d_/-]*)/gu)].map(m => (m[2] ?? '').toLowerCase()).filter(t => !/^\d+$/.test(t)))];
  const strip = (s: string) => s.replace(/(^|\s)#[\p{L}\d][\p{L}\d_/-]*/gu, ' ').replace(/\s+/g, ' ').trim();
  const head = lines[0] ?? '', first = strip(head), rest = lines.slice(1).join('\n').trim();
  const headTags = [...head.matchAll(/(^|\s)(#[\p{L}\d][\p{L}\d_/-]*)/gu)].map(m => m[2]).join(' ');
  const isTodo = tags.includes('todo');
  const title = (first || rest.split('\n')[0] || 'Capture').slice(0, 80);
  const body = [isTodo ? `- [ ] ${first || title}` : '', rest, headTags].filter(Boolean).join('\n\n');
  return { title, body, tags, isTodo };
}
function openCapture(): void {
  if ($('.capture')) { closeTop(); return; }
  const m = modal({ cls: 'capture', html: `<div class="cap-head">${icon('bolt')}<span>Capture rapide</span></div><textarea rows="1" placeholder="Une idée, une tâche, une info…  #idée  #todo" aria-label="Capture rapide" autofocus></textarea><div class="cap-foot"><span class="cap-dest"></span><span class="cap-hints">${kbd('enter')} ranger · ${kbd('mod+enter')} ranger et ouvrir</span></div>` });
  const ta = need<HTMLTextAreaElement>('textarea', m.node), dest = need('.cap-dest', m.node);
  const update = () => {
    ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 240) + 'px';
    const { tags, isTodo } = parseCapture(ta.value || ' ');
    dest.innerHTML = tags.length ? `${icon('hash')}Rangée dans ${tags.map(t => `<b>#${esc(t)}</b>`).join(' ')}${isTodo ? ' · ajoutée à la liste Tâches' : ''}` : `${icon('inbox')}Ira dans la boîte de réception`;
  };
  ta.addEventListener('input', update); update();
  ta.addEventListener('keydown', async e => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault(); if (!ta.value.trim()) return;
    const open = e.metaKey || e.ctrlKey, c = parseCapture(ta.value);
    if (c.isTodo && !ta.value.trim().includes('\n')) { m.close(); await captureTodo(ta.value); if (open) void setView({ type: 'tasks' }); return; }
    const n = await store.createNote({ title: c.title, body: c.body, inbox: !c.tags.length });
  announceCapture(n);
    m.close();
    if (open) openNote(n.id);
    else toast(c.tags.length ? `Rangée dans ${c.tags.map(t => '#' + t).join(' ')}` : 'Ajoutée à la boîte de réception', { label: 'Ouvrir', run: () => openNote(n.id) });
  });
}

// ---------- Palette de commandes ----------
function commands() {
  const n = store.get(ui.id), live = n && !n.deletedAt, open = live && !store.isLocked(n);
  const c = (label: string, ic: string, run: () => unknown, combo: string, kw = '') => ({ label, icon: ic, run, keys: combo, kw });
  return [
    c('Nouvelle note', 'compose', () => newNote(), SC.newNote, 'créer ajouter'),
    c('Capture rapide', 'bolt', openCapture, SC.capture, 'inbox idée todo'),
    c('Aujourd’hui', 'today', () => setView({ type: 'today' }), SC.today, 'note du jour quotidienne daily'),
    c('Journal des demandes', 'journal', () => setView({ type: 'journal' }), '', 'journal prompts demandes résumé journée claude code historique'),
    c('Projets', 'folder', () => setView({ type: 'projets', project: null }), '', 'dossier dépôt github vscode cockpit'),
    ...(projectsPage.claudeAvailable() ? [c('Agents en grille', 'board', openSalonGrid, SC.workspace, 'espace agents salon lounge claude code vues split grille parallèle diffuser côte à côte')] : []),
    ...(projectsPage.claudeAvailable() ? [c('Planification', 'today', () => setView({ type: 'planner' }), '', 'planifier file attente cron récurrent nuit fenêtre 5 h quota abonnement agents')] : []),
    ...(commerce.available() ? [c('Boutiques', 'shop', () => setView({ type: 'commerce' }), '', 'shopify boutique e-commerce ventes commandes produits stock chiffres publicité meta facebook marketplace marketing')] : []),
    ...(models.available() ? [c('Modèles locaux', 'cpu', () => setView({ type: 'models' }), '', 'modèle local ollama llama qwen mistral gemma installer télécharger serveur déployer open source')] : []),
    c('Nouveau projet', 'plus', () => projectsPage.createDialog(), '', 'créer projet dossier dépôt'),
    ...(terminal.project() ? [
      c('Terminal : nouveau', 'terminal', () => terminal.newTerm(), '', 'terminal shell console zsh bash commande tiroir'),
      c('Terminal : ouvrir dans…', 'terminal', () => terminal.openMenu(), '', 'terminal shell dépôt copie worktree serveur ssh script npm lancer'),
    ] : []),
    ...(open && n ? [c('Ranger la note dans un projet…', 'folder', () => { const a = $('[data-act=project]'); if (a) menu(a, projectsPage.projectMenuItems(n)); }, '', 'projet déplacer tag')] : []),
    c('Tâches', 'check', () => setView({ type: 'tasks' }), SC.tasks, 'todo liste à faire'),
    c('Linear : mes tickets', 'linear', () => setView({ type: 'linear', tab: 'issues' }), SC.notifs, 'linear issues tickets'),
    c('Linear : projets', 'linear', () => setView({ type: 'linear', tab: 'projects' }), '', 'linear projects roadmap'),
    c('Linear : notifications', 'bell', () => setView({ type: 'linear', tab: 'notifs' }), '', 'linear boîte inbox mentions'),
    c('GitHub : actualité des dépôts', 'github', () => setView({ type: 'github' }), '', 'github repos commits pull requests'),
    ...(voice.available() ? [c('Note vocale', 'mic', () => voice.record(), '', 'dictée micro voix enregistrer')] : []),
    c('Ajouter une tâche', 'plus', async () => { await setView({ type: 'tasks' }); }, '', 'todo nouvelle tâche'),
    c('Notes', 'notes', () => setView({ type: 'all' }), '', 'liste toutes'),
    c('Boîte de réception', 'inbox', () => setView({ type: 'inbox' }), '', 'inbox'),
    c('Accueil', 'home', () => setView({ type: 'home' }), '', 'widgets tableau de bord dashboard'),
    c('Demander à l’IA', 'sparkle', askAI, SC.ask, 'claude chatgpt openai assistant question panneau'),
    ...(store.get(ui.id) ? [c('Améliorer la note avec l’IA', 'sparkle', () => (ed?.ne ? noteai.improve() : hub.askAI('', { improve: true })), '', 'réécrire corriger orthographe clarifier ia')] : []),
    c('Automatisations', 'bot', () => setView({ type: 'agents' }), '', 'agents ia automatiser routine planifier déclencheur'),
    c('Nouvelle automatisation', 'bot', () => setView({ type: 'agents' }), '', 'créer agent modèle planifier'),
    c('Réglages : sécurité et chiffrement', 'shield', () => hub.openConnections('coffre'), '', 'sécurité mot de passe face id touch id passkey'),
    c('Réglages : intelligence artificielle', 'sparkle', () => hub.openConnections('ia'), '', 'clé api anthropic chatgpt ollama'),
    c('Réglages : autorisations des agents', 'terminal', () => hub.openConnections('autorisations'), '', 'claude code commandes terminal shell bash permissions web path'),
    c('Réglages : Linear', 'linear', () => hub.openConnections('linear'), '', 'issues tickets'),
    c('Lier un téléphone ou un ordinateur', 'phone', () => hub.openConnections('appareils'), '', 'appareils synchronisation iphone mac qr'),
    c('Synchroniser maintenant', 'refresh', () => { link.syncNow(); toast('Recherche des appareils…'); }, '', 'appareils sync'),
    ...(vault.isOpen() ? [c('Verrouiller le coffre', 'lock', async () => { await flushAll(); try { sessionStorage.setItem('studio.manualLock', '1'); } catch { /* ignoré */ } vault.lock(); }, '', 'sécurité fermer')] : []),
    c('Graphe des notes', 'graph', () => setView({ type: 'graph' }), SC.graph, 'liens carte'),
    c('Corbeille', 'trash', () => setView({ type: 'trash' }), '', 'supprimées'),
    ...(open ? [
      c('Mode focus', 'focus', () => setFocus(!focusMode), SC.focus, 'zen concentration plein écran'),
      c('Historique des versions', 'history', () => openHistory(n), SC.history, 'diff restaurer version'),
      c('Exporter cette note en Markdown', 'download', () => exportNote(n), '', 'md télécharger'),
      c('Insérer un agent', 'bot', () => insertBlock(hub.AGENT_TEMPLATE), '', 'bloc automatisation'),
      c('Insérer un schéma de base de données', 'db', () => insertBlock(hub.SCHEMA_TEMPLATE), '', 'sql erd tables diagramme'),
      c('Insérer un bloc de commandes', 'terminal', () => insertBlock(savedCommands.TEMPLATE), '', 'commandes shell terminal bash cli snippet mémo'),
      c('Insérer une liste Linear', 'linear', () => insertBlock('```linear\nassigné: moi\nétat: en cours, à faire\nlimite: 10\n```\n'), '', 'issues'),
      c('Linear : créer une issue depuis la sélection', 'linear', hub.issueFromSelection, '', 'ticket tâche'),
    ] : []),
    ...(live ? [
      c('Nouvelle sous-note', 'plus', () => newSubNote(n), '', 'sous-page enfant arborescence imbriquer'),
      c('Ranger la note sous une autre note…', 'notes', () => parentDialog(n), '', 'parente sous-note déplacer arborescence imbriquer'),
      c(n.pinned ? 'Désépingler la note' : 'Épingler la note', 'pin', () => togglePin(n), '', 'pin favori'),
      c(n.expiresAt ? 'Modifier l’autodestruction' : 'Rendre la note éphémère', 'hourglass', () => { const a = $('[data-act=more]'); if (a) expireMenu(a, n); }, '', 'éphémère expiration autodestruction date'),
      n.enc ? c(store.isLocked(n) ? 'Déverrouiller la note' : 'Verrouiller la note', 'lock', () => lockAction(n), SC.lock, 'chiffrement mot de passe')
        : c('Chiffrer la note', 'lock', () => encryptDialog(n), '', 'mot de passe chiffrement sécurité'),
      c('Placer la note dans la corbeille', 'trash', () => trash(n), '', 'supprimer effacer'),
    ] : []),
    c('Verrouiller toutes les notes chiffrées', 'lock', async () => { await flushAll(); toast(`${store.lockAll()} note(s) verrouillée(s)`); }, '', 'sécurité'),
    c('Exporter tout en JSON (sauvegarde complète)', 'download', exportJSON, '', 'backup sauvegarde'),
    c('Exporter tout en Markdown (.zip)', 'download', exportZip, '', 'archive md'),
    c('Importer des notes (Notion, Evernote, Obsidian…)', 'upload', () => need('#file').click(), '', 'import restaurer markdown json keep onenote bear joplin apple simplenote zip enex'),
    c('Importer un dossier de notes…', 'upload', () => need('#dir').click(), '', 'import obsidian logseq coffre vault markdown'),
    c('Thème : automatique', 'today', () => setTheme('auto'), '', 'apparence système'),
    c('Thème : clair', 'today', () => setTheme('light'), '', 'apparence light'),
    c('Thème : sombre', 'moon', () => setTheme('dark'), '', 'apparence dark nuit'),
    c('Afficher ou masquer la barre latérale', 'sidebar', toggleSidebar, SC.sidebar, 'sidebar'),
    c('Aide et raccourcis', 'help', openHelp, '?', 'aide help prise en main débuter comment'),
    c('Nouveautés de Studio', 'bolt', news.open, '', 'nouveautés quoi de neuf version changements mise à jour'),
    ...plugins.commands().map(x => c(x.label, x.icon, x.run, '', x.kw)),
    c('Extensions', 'plug', () => hub.openConnections('extensions'), '', 'plugins spotify n8n webhook modules'),
    c('Réglages', 'gear', () => hub.openConnections('coffre'), SC.settings, 'préférences paramètres options'),
  ];
}
function setTheme(t: string) { ui.theme = t; saveUI(); applyTheme(); }
function setBackdrop(b: string) { ui.backdrop = b === 'sky' ? 'sky' : 'plain'; localStorage.setItem('studio.backdrop.v3', '1'); saveUI(); applyTheme(); }

const hl = (text: string, pos: number[]) => { const set = new Set(pos); let out = ''; [...text.normalize('NFC')].forEach((ch, i) => { out += set.has(i) ? `<b>${esc(ch)}</b>` : esc(ch); }); return out; };

// Corps « plié » (sans accents ni casse) de chaque note, gardé tant que le texte ne change pas : la palette cherche
// dans tout le carnet à chaque touche.
const foldedBodies = new WeakMap<Note, { body: string; folded: string }>();
function foldedBody(n: Note, body: string): string {
  const c = foldedBodies.get(n); if (c?.body === body) return c.folded;
  const folded = fold(body); foldedBodies.set(n, { body, folded }); return folded;
}

/** Palette, section Projets : ceux de la barre d'abord (avec leur ⌘n), agents au travail et fils en attente en sous-titre. */
function paletteProjects(q: string, fromBar = false): PaletteItem[] {
  const order = new Map(projbar.tabs().map((p, i) => [p.id, i])), out: PaletteItem[] = [];
  for (const p of projectsModel.projects()) {
    const f = q ? fuzzy(q, p.name) || (fuzzy(q, p.repos.join(' ')) && { score: 30, pos: [] as number[] }) : { score: 0, pos: [] as number[] };
    if (!f) continue;
    const s = projbar.status(p.id), k = projbar.shortcut(p.id);
    const sub = [s.live ? '<span class="pal-live">au travail</span>' : '', s.wait ? `${s.wait} <span>à toi</span>` : ''].filter(Boolean).join(' · ');
    out.push({ score: q ? f.score * 2 + 20 : -(order.get(p.id) ?? 99), icon: 'folder', tile: projIcons.tile(p, 'pal-tile', 16), title: `<span data-no-i18n>${hl(p.name, f.pos)}</span>`,
      ...(sub ? { sub } : {}), hint: 'projet', ...(k ? { keys: k } : {}), run: () => openProjectHere(p.id) });
  }
  out.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return out.slice(0, q ? 6 : fromBar ? 9 : 4);
}
/** Palette, fils du Salon en cours (au travail, ouverts, PR, copies à relire) de tous les projets : Entrée ouvre le fil dans le Salon. */
function paletteThreads(q: string, fromBar = false): PaletteItem[] {
  if (!projectsPage.claudeAvailable() || (!q && !fromBar)) return [];
  const out: PaletteItem[] = [];
  for (const p of projectsModel.projects()) for (const s of projectsPage.sideSessions(p.id)) {
    const title = s.title || 'Sans titre', f = q ? fuzzy(q, title) : { score: s.live ? 1 : 0, pos: [] as number[] };
    if (!f) continue;
    out.push({ score: q ? f.score * 2 : f.score, icon: 'sparkle', tile: projIcons.tile(p, 'pal-tile', 16), title: hl(title, f.pos),
      ...(s.live ? { sub: '<span class="pal-live">au travail</span>' } : s.stage ? { sub: esc(s.stage.label) } : {}), hint: p.name, run: () => salon.openThread(p.id, s.id) });
  }
  out.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return out.slice(0, q ? 6 : 5);
}
/** Palette, vues : celles de l'app que les commandes ne nomment pas déjà, et chaque onglet de projet (« Lightbox › Code »). */
function paletteViews(q: string, named: Set<string>): PaletteItem[] {
  const out: PaletteItem[] = [], off = new Set([...(commerce.available() ? [] : ['commerce']), ...(models.available() ? [] : ['models']), ...(projectsPage.claudeAvailable() ? [] : ['planner', 'claude']), 'tag']);
  for (const [k, v] of Object.entries(VIEWS)) {
    if (off.has(k) || named.has(fold(v.label))) continue;
    const f = fuzzy(q, v.label); if (f) out.push({ score: f.score, icon: v.icon, title: hl(v.label, f.pos), hint: 'vue', run: () => setView({ type: k }) });
  }
  for (const p of projectsModel.projects()) for (const [k, label, ic] of projectsPage.tabsOf(p)) {
    const text = `${p.name} › ${label}`, f = fuzzy(q, text); if (!f) continue;
    out.push({ score: f.score, icon: ic, tile: projIcons.tile(p, 'pal-tile', 16), title: hl(text, f.pos), hint: 'onglet', run: () => openSideRow({ pjOpen: p.id, pjTab: k }) });
  }
  out.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return out.slice(0, 6);
}

function paletteResults(raw: string, opts: { projects?: boolean } = {}): PaletteSection[] {
  const cmdOnly = raw.startsWith('>'), tagOnly = raw.startsWith('#');
  const q = raw.replace(/^[>#]/, '').trim(), out: PaletteSection[] = [];
  const idx = store.index();
  if (tagOnly) {
    const tags = [...idx.tags].flatMap(([t, c]) => { const f = fuzzy(q, t); return f ? [{ t, c, f }] : []; }).sort((a, b) => b.f.score - a.f.score);
    return [{ label: 'Tags', items: tags.map(x => ({ icon: 'hash', title: hl(x.t, x.f.pos), sub: `${x.c} note${x.c > 1 ? 's' : ''}`, run: () => setView({ type: 'tag', tag: x.t }) })) }];
  }
  let notes: PaletteItem[] = [];
  if (!cmdOnly) {
    const fq = fold(q), words = fq.split(/\s+/).filter(Boolean);
    for (const n of idx.live) {
      const t = titleOf(n), f = q ? fuzzy(q, t) : { score: 0, pos: [] }, raw = store.getBody(n), body = raw && hideImages(raw);
      let score = f ? f.score * 2 : -Infinity, sub = store.isLocked(n) ? 'Note chiffrée' : store.meta(n).snippet;
      if (q && body) {
        const fb = foldedBody(n, body);
        if (words.every(w => fb.includes(w))) {
          const at = fb.indexOf(words[0]), s = Math.max(0, at - 30), nb = body.normalize('NFC');
          const frag = nb.slice(s, at + 90).replace(/\n/g, ' ');
          sub = (s ? '…' : '') + hl(frag, Array.from({ length: words[0].length }, (_, i) => at - s + i));
          score = Math.max(score, 150);
        } else sub = esc(sub);
      } else sub = esc(sub);
      if (score === -Infinity) continue;
      notes.push({ score: score + (q ? 0 : n.updated / 1e10), icon: n.enc ? 'lock' : n.daily ? 'today' : 'notes', title: hl(t, f ? f.pos : []), sub, hint: rel(n.updated), run: () => openNote(n.id) });
    }
    notes.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)); notes = notes.slice(0, q ? 8 : 5);
  }
  const all = commands();
  const found = all.flatMap(c => { const f = q ? (fuzzy(q, c.label) || (fuzzy(q, c.kw) && { score: 40, pos: [] as number[] })) : { score: 0, pos: [] as number[] }; return f && (!q || f.score > 0 || f.pos.length) ? [{ c, f }] : []; });
  if (q) found.sort((a, b) => b.f.score - a.f.score);
  const cmds: PaletteItem[] = found.slice(0, q ? 7 : 40).map(x => ({ score: x.f.score, icon: x.c.icon, title: hl(x.c.label, x.f.pos), keys: x.c.keys, run: x.c.run }));
  const sn = { label: q ? 'Notes' : 'Récentes', items: notes }, sc = { label: 'Commandes', items: cmds };
  const sp: PaletteItem[] = cmdOnly ? [] : paletteProjects(q, opts.projects), st: PaletteItem[] = cmdOnly ? [] : paletteThreads(q, opts.projects);
  const sv: PaletteItem[] = cmdOnly || !q ? [] : paletteViews(q, new Set(all.map(c => fold(c.label))));
  const main: PaletteSection[] = [sn, { label: 'Projets', items: sp }, { label: 'Fils des agents', items: st }, sc, { label: 'Vues', items: sv }];
  // Sans recherche : depuis la barre des projets, projets et fils d'abord ; sinon notes récentes, projets, commandes.
  // Avec une recherche : la section dont le meilleur résultat l'emporte passe devant (tri stable).
  const best = (s: PaletteSection) => s.items[0]?.score ?? -Infinity;
  if (q) main.sort((a, b) => best(b) - best(a));
  else if (opts.projects) main.unshift(...main.splice(1, 2));
  out.push(...main.filter(s => s.items.length));
  // Commandes enregistrées dans les blocs ```commandes : Entrée les copie.
  if (q && !cmdOnly) {
    const saved = savedCommands.all().flatMap(({ note, c }) => {
      const label = c.label || c.cmd.split('\n')[0] || '', fl = fuzzy(q, label), f = fl || fuzzy(q, c.cmd);
      return f ? [{ note, c, f, label, pos: fl ? fl.pos : [] }] : [];
    }).sort((a, b) => b.f.score - a.f.score).slice(0, 6);
    if (saved.length) out.splice(1, 0, { label: 'Commandes enregistrées', items: saved.map(x => ({ icon: 'terminal', title: hl(x.label, x.pos), sub: `<code>${esc(x.c.cmd.replace(/\\\n\s*/g, ' '))}</code>`, hint: [titleOf(x.note), x.c.section].filter(Boolean).join(' · '), run: () => savedCommands.copy(x.c.cmd) })) });
  }
  if (q && !cmdOnly && !store.findByTitle(q)) out.push({ label: 'Créer', items: [{ icon: 'plus', title: `Créer la note « ${esc(q)} »`, run: () => newNote({ title: q }) }] });
  return out.filter(s => s.items.length);
}

/** Palette de commandes ; `projects` (bouton « Ouvrir » de la barre des projets) met projets et fils en tête. */
function openPalette(prefill = '', opts: { projects?: boolean } = {}): void {
  onboarding.mark('palette');
  if ($('.palette')) { closeTop(); return; }
  const m = modal({ cls: 'palette', html: `<div class="pal-input">${icon('search')}<input type="text" placeholder="${opts.projects ? 'Chercher un projet, un fil ou une note' : 'Rechercher une note, lancer une commande…'}" aria-label="Palette de commandes" autocomplete="off" spellcheck="false" autofocus></div><div class="pal-list" role="listbox"></div><div class="pal-foot"><span>${kbd('enter')} ouvrir</span><span><kbd>↑</kbd><kbd>↓</kbd> naviguer</span><span><kbd>&gt;</kbd> commandes</span><span><kbd>#</kbd> tags</span><span>${kbd('esc')} fermer</span></div>` });
  const input = need<HTMLInputElement>('input', m.node), list = need('.pal-list', m.node);
  let flat: PaletteItem[] = [], sel = 0;
  const paint = () => { $$('.pal-item', list).forEach((b, i) => { b.classList.toggle('sel', i === sel); if (i === sel) b.scrollIntoView({ block: 'nearest' }); }); };
  const update = () => {
    const secs = paletteResults(input.value, opts); flat = secs.flatMap(s => s.items); sel = 0; let i = 0;
    list.innerHTML = flat.length ? secs.map(s => `<div class="pal-label">${s.label}</div>${s.items.map(it => `<button class="pal-item" data-i="${i++}" role="option" tabindex="-1">${it.tile ?? icon(it.icon)}<span class="pal-main"><span class="pal-title">${it.title}</span>${it.sub ? `<span class="pal-sub">${it.sub}</span>` : ''}</span>${it.hint ? `<span class="pal-hint">${esc(it.hint)}</span>` : ''}${kbd(it.keys)}</button>`).join('')}`).join('') : `<div class="pal-empty">Aucun résultat</div>`;
    list.scrollTop = 0; paint();
  };
  const run = (i: number) => { const it = flat[i]; if (!it) return; m.close(); void it.run(); };
  input.value = prefill; input.addEventListener('input', update); update();
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) { e.preventDefault(); sel = (sel + 1) % (flat.length || 1); paint(); }
    else if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) { e.preventDefault(); sel = (sel - 1 + flat.length) % (flat.length || 1); paint(); }
    else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(sel); }
  });
  list.addEventListener('mousemove', e => { const b = target(e).closest('.pal-item'); if (b && num(b, 'i') !== sel) { sel = num(b, 'i'); $$('.pal-item', list).forEach((x, i) => x.classList.toggle('sel', i === sel)); } });
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => { const b = target(e).closest('.pal-item'); if (b) run(num(b, 'i')); });
}

/** Tous les raccourcis, pour la page d'aide. */
function shortcutRows(): [string, string][] {
  return [['Palette de commandes', SC.palette], ['Projets 1 à 9 de la barre', 'mod+1'], ['Projet suivant', 'ctrl+tab'], ['Projet précédent', 'ctrl+shift+tab'],['Capture rapide', SC.capture], ['Nouvelle note', SC.newNote], ['Aujourd’hui', SC.today], ['Mode focus', SC.focus], ['Graphe', SC.graph], ['Historique', SC.history], ['Verrouiller la note chiffrée', SC.lock], ['Barre latérale', SC.sidebar], ['Réglages', SC.settings], ['Tâches', SC.tasks], ['Linear', SC.notifs], ['Demander à l’IA', SC.ask], ['Créer ou cocher une tâche', SC.task], ['Gras / italique', SC.bold], ['Indenter / désindenter', 'tab'], ['Aide et raccourcis', '?'],
    ...(terminal.available() ? [['Terminaux du projet (dans un projet)', 'mod+j'], ['Agrandir le tiroir de terminaux', 'mod+shift+j']] as [string, string][] : [])];
}
function openHelp(): void { void setView({ type: 'help' }); }

// ---------- Import / export ----------
const stamp = () => store.dayKey();
async function exportJSON() {
  await flushAll();
  const json = await hub.sealBackup(await store.exportJSON()); if (!json) return;
  download(`carnet-${stamp()}.json`, new Blob([json], { type: 'application/json' }));
  toast(vault.enabled() ? 'Sauvegarde chiffrée téléchargée' : 'Sauvegarde JSON téléchargée');
}
async function exportZip() {
  await flushAll();
  const { files, skipped } = store.markdownFiles();
  if (!files.length) return toast('Aucune note à exporter.');
  if (vault.enabled() && !await confirmBox({ title: 'Exporter en clair ?', text: 'Le coffre est actif, mais un export Markdown est lisible par n’importe qui. Pour une sauvegarde chiffrée, utilise l’export JSON.', ok: 'Exporter en clair' })) return;
  download(`carnet-${stamp()}.zip`, zip(files));
  toast(`${files.length} note${files.length > 1 ? 's' : ''} exportée${files.length > 1 ? 's' : ''}${skipped ? ` — ${skipped} chiffrée${skipped > 1 ? 's' : ''} ignorée${skipped > 1 ? 's' : ''} (présentes dans l’export JSON)` : ''}`);
}
async function exportNote(n: Note) { await flush(n.id); download(store.markdownName(n), new Blob([store.toMarkdown(n)], { type: 'text/markdown;charset=utf-8' })); }
const IMG_TYPE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff' };
const importImage: notesImport.ImageFn = async (bytes, name) =>
  (await readImage(new File([bytes as BlobPart], name, { type: IMG_TYPE[name.split('.').pop()?.toLowerCase() ?? ''] ?? '' })))?.src ?? null;
// Fichiers ou dossiers choisis ou déposés : notes d'autres outils (features/notes/import.ts), sauvegardes Studio, paquets .carnet.
async function importFiles(files: { file: File; path?: string }[]) {
  let notes = 0, last: Note | null = null; const errors: string[] = [], rest: typeof files = [];
  for (const x of files) {
    if (x.path || !/\.carnet$/i.test(x.file.name)) { rest.push(x); continue; }
    try { await hub.importPacket(await x.file.text()); } catch (e) { errors.push(`${x.file.name} (${errMsg(e)})`); }
  }
  if (rest.length) {
    if (rest.length > 3 || rest.some(x => x.file.size > 1e6)) toast('Import en cours…');
    try {
      const res = await notesImport.convert(await notesImport.sources(rest), importImage);
      for (const text of res.studio) { try { notes += await store.importJSON(await hub.openBackup(text)); } catch (e) { errors.push(errMsg(e)); } }
      const made = await store.importNotes(res.notes);
      notes += made.length; if (made.length === 1) last = made[0]!;
      errors.push(...res.skipped);
    } catch (e) { errors.push(errMsg(e)); }
  }
  if (last) openNote(last.id); else render();
  toast(`${notes} note${notes > 1 ? 's' : ''} importée${notes > 1 ? 's' : ''}${errors.length ? ` · non importé : ${errors.slice(0, 5).join(', ')}${errors.length > 5 ? `… (+${errors.length - 5})` : ''}` : ''}`);
}

// ---------- Graphe ----------
function mountGraph(main: HTMLElement): void {
  const idx = store.index(), nodes: GraphInput[] = idx.live.map(n => ({ id: n.id, title: titleOf(n) })), edges: { a: string; b: string }[] = [], ghosts = new Map<string, string>(), seen = new Set<string>();
  for (const n of idx.live) for (const l of store.meta(n).links) {
    let id = idx.byTitle.get(fold(l));
    if (!id) { id = 'ghost:' + fold(l); if (!ghosts.has(id)) { ghosts.set(id, l); nodes.push({ id, title: l, ghost: true }); } }
    const k = [n.id, id].sort().join('|');
    if (id !== n.id && !seen.has(k)) { seen.add(k); edges.push({ a: n.id, b: id }); }
  }
  main.innerHTML = `<header class="toolbar">${tbLeft()}${crumb('Graphe')}<div class="tb-side tb-right"></div></header>
    <div class="graph-wrap"><canvas aria-label="Graphe des liens entre notes"></canvas>
      <div class="graph-info">${idx.live.length} note${idx.live.length > 1 ? 's' : ''} · ${edges.length} lien${edges.length > 1 ? 's' : ''}${ghosts.size ? ` · ${ghosts.size} à créer` : ''}</div>
      <div class="graph-ctl"><button data-z="0.8" aria-label="Dézoomer">−</button><button data-z="0" aria-label="Recentrer">⌖</button><button data-z="1.25" aria-label="Zoomer">+</button></div>
      ${nodes.length ? '' : '<div class="empty"><div class="empty-card"><h3>Rien à relier pour l’instant</h3><p>Écris <code>[[Titre d’une note]]</code> pour créer un lien.</p></div></div>'}
    </div>`;
  const g = createGraph(need<HTMLCanvasElement>('canvas', main), { nodes, edges, currentId: ui.id, onOpen: node => void (node.ghost ? openByTitle(node.title) : openNote(node.id)) });
  graph = g;
  need('.graph-ctl', main).addEventListener('click', e => { const z = target(e).dataset.z; if (z === '0') g.reset(); else if (z) g.zoom(Number(z)); });
}

// ---------- Rendu global et événements ----------
function render() {
  document.body.classList.toggle('no-side', !ui.side); document.body.classList.toggle('side-open', ui.side);
  document.body.dataset.v = ui.view.type;
  document.body.classList.toggle('no-list', WIDE.has(ui.view.type));
  renderSidebar(); renderList(); renderMain();
  terminal.follow(ui.view);
  motion.view(need('#main'), ui.view.type, ui.view.type === 'projets' ? (ui.view.project ?? '') : '');
}

// Sauvegardes en rafale (import, frappe, synchro) : une seule reconstruction de la barre et de la liste par image.
let sideQueued = false;
const sideSoon = (): void => {
  if (sideQueued) return;
  sideQueued = true;
  requestAnimationFrame(() => { sideQueued = false; renderSidebar(); renderList(); });
};

store.onChange((kind, id, remote) => {
  if (ui.id && !store.notes.has(ui.id)) { ui.id = null; saveUI(); }
  sideSoon();
  if (ui.view.type === 'home' && !topLayer() && !need('#main').contains(document.activeElement)) return renderMain();
  if (ui.view.type === 'tasks') return todo.refresh();
  if (ui.view.type === 'projets') return projectsPage.refresh();
  const typing = ed && document.activeElement && need('#main').contains(document.activeElement) && !remote;
  if (['lock', 'unlock', 'destroy', 'purge', 'import'].includes(kind) || (remote && (!id || id === ui.id) && !pending.has(ui.id))) renderMain();
  else if (kind === 'save' && ed && id !== ed.note.id && !typing) renderPreview();
  else if (kind === 'save' && ed && id !== ed.note.id) schedulePreview();
});

// Clics délégués : une seule écoute pour toute l'application.
async function onClick(e: MouseEvent): Promise<void> {
  const t = target(e);
  if (usagebar.click(t)) return;
  const toggle = t.closest('[data-tree-toggle]');
  if (toggle) { // replier ou déplier une branche de l'arborescence, sans ouvrir la note
    const id = toggle.dataset.treeToggle ?? '', on = ui.treeOpen.includes(id);
    ui.treeOpen = ui.treeOpen.filter(x => x !== id && store.notes.has(x)).concat(on ? [] : [id]);
    saveUI(); renderSidebar(); return;
  }
  const pre = t.closest<HTMLElement>(PRE_ROW);
  if (pre && !t.closest('[data-side-more]') && preSelect(pre)) await new Promise<void>(r => requestAnimationFrame(() => setTimeout(r))); // tactile, clavier : laisse peindre la sélection
  const cmd = t.closest('[data-cmd-copy]');
  if (cmd) { await savedCommands.copy(cmd.dataset.cmdCopy ?? ''); return; }
  const anchor = t.closest('[data-act]'), act = anchor?.dataset.act, n = store.get(ui.id);
  if (anchor && act) {
    if (act === 'new') { await newNote(); return; }
    if (act === 'pj-create') { await projectsPage.createDialog(); return; }
    if (act === 'workspace') { workspaceMenu(anchor); return; }
    if (act === 'to-agents') { await pickZone('pilot'); return; }
    if (act === 'more-views') { ui.moreOpen = !ui.moreOpen; saveUI(); renderSidebar(); return; }
    if (act === 'tags') { ui.tagsOpen = !ui.tagsOpen; saveUI(); renderSidebar(); return; }
    if (act === 'palette') { openPalette(); return; }
    if (act === 'capture') { openCapture(); return; }
    if (act === 'voice') { voice.record(); return; }
    if (act === 'sidebar') { toggleSidebar(); return; }
    if (act === 'back') { document.body.classList.remove('pane-main'); return; }
    if (!n) return;
    if (act === 'more') moreMenu(anchor, n);
    else if (act === 'subnote') await newSubNote(n);
    else if (act === 'expire') expireMenu(anchor, n);
    else if (act === 'lock') await lockAction(n);
    else if (act === 'history') await openHistory(n);
    else if (act === 'ai') noteai.toggle();
    else if (act === 'ask') askAI();
    else if (act === 'improve') noteai.improve();
    else if (act === 'focus') setFocus(!focusMode);
    else if (act === 'restore') { await store.restoreNote(n); await openNote(n.id); }
    else if (act === 'destroy') await destroy(n);
    else if (act === 'project') menu(anchor, projectsPage.projectMenuItems(n));
    else if (act === 'claude') { const pj = projectsModel.projectOfNote(n); if (pj) { await flushAll(); await projectsPage.toClaude(pj, { notes: [n.id] }); } }
    else if (act === 'backlinks') menu(anchor, [{ label: 'Rétroliens' }, ...store.backlinks(n).map(b => ({ label: titleOf(b), icon: 'notes', run: () => openNote(b.id) }))]);
    return;
  }
  if (await plugins.click(t)) return;
  if (await hub.click(e)) return;
  let x: HTMLElement | null;
  if ((x = t.closest('#rail [data-zone]'))) { await pickZone((x.dataset.zone ?? 'home') as Zone, x); return; }
  if ((x = t.closest('#sidebar [data-side-more]'))) { const row = x.closest<HTMLElement>('[data-pj-open]'); if (row) sideRowMenu(row, x); return; }
  if ((x = t.closest('[data-pj-open], [data-project-open]')) && !t.closest('.pj')) { await openSideRow(x.dataset); return; }
  if ((x = t.closest('[data-chat]'))) { await setView(x.dataset.chat ? { type: 'claude', chat: x.dataset.chat } : { type: 'claude' }); return; }
  if ((x = t.closest('.tabbar [data-tab="agents"]'))) { const pid = projectsPage.claudeAvailable() ? (projectsModel.byId(salonLast)?.id ?? projectsModel.projects()[0]?.id) : undefined; if (pid) await openSideRow({ pjOpen: pid, pjTab: 'salon', salonAll: '1' }); else await setView({ type: 'projets' }); return; }
  if ((x = t.closest('[data-view]'))) { await setView({ type: x.dataset.view ?? 'home' }); return; }
  if ((x = t.closest('[data-open-note]')) && store.get(x.dataset.openNote)) { await openNote(x.dataset.openNote ?? ''); return; }
  if ((x = t.closest('[data-tag]'))) { e.preventDefault(); await setView({ type: 'tag', tag: x.dataset.tag ?? '' }); return; }
  if ((x = t.closest('#list [data-id], .backlink[data-id]'))) { await openNote(x.dataset.id ?? ''); return; }
  if ((x = t.closest('.wikilink'))) { e.preventDefault(); await openByTitle(x.dataset.link ?? ''); return; }
  const E = ed; if (!E?.ne || !E.ne.el.contains(t)) return;
  if ((x = t.closest('.calc[data-copy]'))) { const v = x.dataset.copy ?? ''; await navigator.clipboard?.writeText(v); toast(`Résultat copié : ${v}`); return; }
  const timer = t.closest('.timer'); if (timer && t.closest('button')) { toggleTimer(timer, !!t.closest('.timer-reset')); return; }
  const th = t.closest<HTMLTableCellElement>('table.sortable th'), table = th?.closest<HTMLTableElement>('table');
  if (th && table) {
    const i = $$('table.sortable', E.ne.el).indexOf(table), col = th.cellIndex;
    const dir = th.getAttribute('aria-sort') === 'ascending' ? -1 : 1;
    E.sorts.set(i, { col, dir }); sortTable(table, col, dir);
  }
}
document.addEventListener('click', e => { onClick(e).catch(err => { console.error(err); toast(errMsg(err)); }); });

document.addEventListener('change', e => {
  const t = target(e);
  if (plugins.change(t)) return;
  if (t.matches('.md input[type=checkbox][data-line]') && ed) void toggleTask(ed.note, num(t, 'line'));
  else if (t.matches('.tg-task input')) { const n = store.get(t.dataset.note); if (n) void toggleTask(n, num(t, 'line')); }
  else if (t instanceof HTMLInputElement && (t.id === 'file' || t.id === 'dir') && t.files) { void importFiles([...t.files].map(file => ({ file }))); t.value = ''; }
});

document.addEventListener('contextmenu', e => {
  const row = target(e).closest('#sidebar [data-pj-open]');
  if (row) { e.preventDefault(); sideRowMenu(row, { x: e.clientX, y: e.clientY }); return; }
  const item = target(e).closest('#list .note-item[data-id]'); if (!item) return;
  const n = store.get(item.dataset.id); if (!n) return;
  e.preventDefault(); moreMenu({ x: e.clientX, y: e.clientY }, n);
});

document.addEventListener('keydown', e => {
  // Le tiroir de terminaux d'abord : ⌘J dans un projet, ⌘⇧J, ⌘T, ⌘D, ⌘1…9, et les touches déjà envoyées au shell (Ctrl+K, Échap).
  if (terminal.key(e)) return;
  if (e.key === 'Escape') {
    if (closeAc()) return e.preventDefault();
    if (closeTop()) return e.preventDefault();
    if (focusMode) return setFocus(false);
    if (document.body.classList.contains('side-open') && matchMedia('(max-width: 900px)').matches) return toggleSidebar();
    return;
  }
  if (matches(e, SC.palette) || (isMac && e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'k')) { e.preventDefault(); return openPalette(); }
  if (matches(e, SC.capture)) { e.preventDefault(); return openCapture(); }
  if (matches(e, SC.ask)) { e.preventDefault(); return askAI(); }
  if (matches(e, SC.workspace)) { e.preventDefault(); return openSalonGrid(); }
  if (matches(e, SC.settings)) { e.preventDefault(); return hub.openConnections('coffre'); }
  if (matches(e, SC.tasks)) { e.preventDefault(); return setView({ type: 'tasks' }); }
  if (matches(e, SC.notifs)) { e.preventDefault(); return setView({ type: 'linear' }); }
  if (topLayer()) return;
  if (e.key === '?' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLElement && e.target.isContentEditable))) { e.preventDefault(); openHelp(); return; }
  const n = store.get(ui.id), open = n && !n.deletedAt && !store.isLocked(n);
  const on = (combo: string, fn: () => unknown): boolean => { if (!matches(e, combo)) return false; e.preventDefault(); void fn(); return true; };
  on(SC.newNote, () => newNote()) || on(SC.today, () => setView({ type: 'today' })) || on(SC.graph, () => setView({ type: 'graph' }))
    || on(SC.sidebar, toggleSidebar)
    || (open && (on(SC.focus, () => setFocus(!focusMode)) || on(SC.history, () => openHistory(n))))
    || (n && n.enc && on(SC.lock, () => lockAction(n)));
});

// Fenêtre étroite : la barre latérale devient un volet, fermé par défaut
matchMedia('(max-width: 900px)').addEventListener('change', e => { ui.side = !e.matches; document.body.classList.toggle('no-side', !ui.side); document.body.classList.toggle('side-open', ui.side); });
// Glisser-déposer de fichiers ou de dossiers de notes n'importe où dans la fenêtre
need('#scrim').addEventListener('click', () => { if (ui.side) toggleSidebar(); });
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); void notesImport.dropped(e.dataTransfer).then(importFiles, err => toast(errMsg(err))); } }); // dossiers lus pendant l'événement
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });
addEventListener('pagehide', flushAll);

// ---------- Démarrage ----------
const SEED = [
  ['Bienvenue dans Studio', `Tes notes vivent **uniquement dans ce navigateur** : pas de compte, pas de serveur, et tout fonctionne hors ligne.

## L’essentiel en 30 secondes
- [ ] Ouvrir la palette avec \`${keys(SC.palette)}\` et taper quelques lettres
- [ ] Capturer une idée avec \`${keys(SC.capture)}\`, en ajoutant \`#idée\` ou \`#todo\`
- [ ] Suivre un lien : [[Blocs intelligents]]
- [x] Installer Studio (c’est déjà fait)

Les liens s’écrivent \`[[Titre de la note]]\`. Les notes qui pointent vers celle-ci apparaissent en bas, dans les rétroliens, et la vue **Graphe** dessine l’ensemble.

Pour tout le reste, voir [[Raccourcis et astuces]].

#carnet`],
  ['Blocs intelligents', `Le Markdown fait un peu plus que de la mise en forme.

## Calculs
Un loyer à 3 : \`= 1450 / 3\` par personne, soit \`= 1450 / 3 * 12\` par an.

= (120 + 80) * 1,2

## Minuteur
Une session de travail : [timer 25m] puis une pause : [timer 5m]

## Tableau triable
Clique sur un en-tête pour trier.

| Projet | Heures | Budget |
|--------|-------:|-------:|
| Refonte du site | 42 | 3 600 € |
| Application mobile | 118 | 12 400 € |
| Audit | 9 | 950 € |

## Tâches
- [ ] Une tâche à cocher ici ou depuis la vue Aujourd’hui
- [x] Une tâche terminée

Retour à [[Bienvenue dans Studio]].

#carnet`],
  ['Raccourcis et astuces', `- **Historique** : chaque note garde ses versions, avec comparaison visuelle et restauration.
- **Notes éphémères** : menu ⋯ puis « Rendre éphémère » pour une autodestruction à la date choisie.
- **Chiffrement** : le cadenas protège une note par mot de passe, chiffrée dans le navigateur.
- **Mode focus** : \`${keys(SC.focus)}\` masque tout sauf le texte.
- **Aujourd’hui** : une note par jour, et les tâches non cochées de toutes les autres notes.
- **Export** : depuis la palette, en Markdown (.zip) ou en JSON (sauvegarde complète).

Dans l’éditeur, \`${keys(SC.task)}\` crée ou coche une tâche, et taper \`[[\` propose les notes existantes.

Voir aussi [[Blocs intelligents]], [[IA, agents et schémas]] et [[Bienvenue dans Studio]].

#carnet`],
  ['IA, agents et schémas', `Commence par **Réglages** (menu Studio en haut à gauche, ou ⌘ virgule) → **Sécurité** : tout le carnet est alors chiffré, et tes clés API aussi.

## Schéma de base de données
Écris du SQL (\`CREATE TABLE…\`) dans un bloc \`sql\`, ou ce format court dans un bloc \`schema\`. Les tables se déplacent à la souris.

\`\`\`schema
users
  id uuid pk
  email text unique
  name text?

projects
  id uuid pk
  owner_id uuid > users.id
  title text

tasks
  id uuid pk
  project_id uuid > projects.id
  assignee_id uuid? > users.id
  done bool default=false
\`\`\`

## Agent
Un agent est une consigne que l’IA exécute avec des outils (notes, Linear, autres agents). Toute modification te sera soumise.

\`\`\`agent
nom: Revue du matin
outils: notes, linear
sortie: journal
planning: jours ouvrés 9h
---
Liste mes tâches ouvertes les plus urgentes, puis propose les 3 priorités du jour sous forme de cases à cocher.
\`\`\`

## Linear
\`\`\`linear
assigné: moi
état: en cours, à faire
limite: 8
\`\`\`

Les notes chiffrées et celles taguées \`#privé\` ne sont jamais envoyées à une IA.

#carnet`],
];

// Note rapide de l'app Mac (⌃⌥N, panneau natif QuickNote.swift) : rangée comme la capture rapide, ouverte avec ⌘↩.
// « locked » tant que le coffre n'est pas ouvert et la page prête : le brouillon reste dans le panneau.
let booted = false;
async function nativeQuickNote(text: string, open: boolean): Promise<'ok' | 'locked' | 'empty' | 'error'> {
  if (!booted) return 'locked';
  if (!text.trim()) return 'empty';
  const c = parseCapture(text), todoOnly = c.isTodo && !text.trim().includes('\n');
  const r = await quickCapture(text);
  if (!r) return 'error';
  if (open) { if (todoOnly) void setView({ type: 'tasks' }); else if ('id' in r) void openNote(r.id); }
  return 'ok';
}

// Points d'entrée pour l'app native (menu Réglages, enregistrement avant de quitter).
window.carnet = { quickNote: nativeQuickNote, flush: async () => { await flushAll(); }, settings: () => hub.openConnections('coffre'), voice: (p: unknown) => voice.onNative(p), bio: (p: unknown) => biometric.onNative(p as biometric.BioReply), reply: (p: unknown) => native.onReply(p),
  term: (p: unknown) => terminal.onNative(p), termClose: () => terminal.closeFocused() };

async function start() {
  i18n.init(); i18n.guard(k => store.findByTitle(k)?.title.trim() === k); applyTheme(); motion.init(); codeblock.init(); cat.init();
  if (!VIEWS[ui.view?.type] && ui.view?.type !== 'tag') ui.view = { type: 'home' };
  await hub.gate(); // coffre : rien n'est lu avant le déverrouillage
  const pbHost = $('#projbar'); if (pbHost) projbar.mount(pbHost); // squelette jusqu'à `configure`, plus bas
  const gone = await store.init();
  todo.init({ flush, refreshNote, toggleTask, tbLeft, crumb });
  const shared = { setView, openNote, capture: quickCapture, view: () => ui.view.type, viewState: () => ui.view, renderSidebar, tbLeft, crumb,
    onCount: () => { renderSidebar(); linearView.refreshCount(); if (ui.view.type === 'home' && !topLayer() && !need('#main').contains(document.activeElement)) renderMain(); } };
  registerBuiltins();
  usagebar.init(); planner.init(); planner.onChange(renderSidebar); // jauge d'usage de la barre latérale, file d'attente des agents planifiés
  home.init(shared); journal.init(shared); chat.init({ ...shared, refreshNote }); automations.init(shared); projectsPage.init(shared); help.init({ ...shared, shortcuts: shortcutRows }); models.init(shared); commerce.init(shared); voice.init(shared); linearView.init(shared); githubPage.init(shared);
  terminal.init({ ...shared, salonOn: projectsPage.claudeAvailable });

  noteai.init({
    editor: () => (ed && $('.nai') && !ed.note.deletedAt && !store.isLocked(ed.note) ? { note: ed.note, field: ed.ne } : null),
    flush, openNote: id => void openNote(id), refreshNote,
  });
  hub.init({
    openNote, setView, renderMain, flush, flushAll, refreshNote, capture: quickCapture, crumb,
    theme: () => ui.theme, setTheme, backdrop: () => ui.backdrop, setBackdrop, exportJSON, exportZip, pickFiles: () => need('#file').click(), openHelp,
    refreshPreview: () => renderPreview(), current: () => store.get(ui.id), view: () => ui.view.type, tbLeft,
    selection: () => ed?.ne?.selectionText() ?? null,
    insertAtLineEnd: (pos, text) => { ed?.ne?.replace(pos, pos, text); },
  });
  // Plugins optionnels (Spotify, n8n…) : démarrés ici, coffre ouvert, avant que l'adresse de la page ne soit nettoyée.
  plugins.boot({ settings: hub.refreshSettings, note: () => { const n = store.get(ui.id); return n && !n.deletedAt && !store.isLocked(n) ? { title: n.title, body: store.getBody(n) ?? '' } : null; } });
  const firstRun = !store.notes.size && !read('carnet.seeded', false);
  if (firstRun) {
    const t = Date.now();
    for (const [i, [title, body]] of SEED.entries()) await store.createNote({ title, body, created: t - i * 1000, updated: t - i * 1000, pinned: i === 0 });
    write('carnet.seeded', true);
    ui.id = store.findByTitle(SEED[0]?.[0] ?? '')?.id ?? null;
  }
  if (ui.view.type === 'tag' && !store.index().tags.has(ui.view.tag ?? '')) ui.view = { type: 'all' };
  if (ui.view.type === 'today') ui.id = (await store.dailyNote()).id;
  if (!store.get(ui.id)) ui.id = WIDE.has(ui.view.type) ? null : viewNotes()[0]?.id ?? null;
  if (matchMedia('(max-width: 900px)').matches) ui.side = false;
  projbar.configure({ current: shownProject, open: openProjectHere, openAll: openAllProjects, palette: () => openPalette() });
  render();
  notifs.init(shared); github.init(shared);
  // Notes et tâches envoyées par les agents Claude Code à leur projet (app Mac) : créées ici, à leur arrivée.
  agentItems.init(shared);
  agentGuard.init();
  document.body.insertAdjacentHTML('beforeend', tabbarHTML()); syncTabbar();
  if (voice.available()) document.body.insertAdjacentHTML('beforeend', `<button class="fab-mic" data-act="voice" aria-label="Note vocale">${icon('mic')}</button>`);
  for (const g of gone.filter(g => g.expired)) toast(`« ${g.title.trim() || 'Sans titre'} » s’est autodétruite`);
  booted = true;
  const params = new URLSearchParams(location.search);
  if (params.has('capture')) openCapture(); else if (params.has('new')) newNote(); else if (params.has('today')) setView({ type: 'today' });
  if (params.size) history.replaceState(null, '', location.pathname);

  setInterval(tickTimers, 250);
  setInterval(async () => {
    const out = await store.purge();
    for (const g of out.filter(g => g.expired)) toast(`« ${g.title.trim() || 'Sans titre'} » s’est autodétruite`);
    if (!out.length && !topLayer() && !document.hidden) { renderList(); const chip = $('.chip-warn'); const n = store.get(ui.id); if (chip?.lastChild && n?.expiresAt) chip.lastChild.textContent = until(n.expiresAt); }
  }, 30000);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  // L'app Mac embarque ses fichiers : elle cherche ses nouvelles versions dans les Releases du dépôt (voir core/update.ts).
  // Les nouveautés sont présentées après une mise à jour, et la relance proposée quand une version est prête (features/news.ts).
  news.init({ setView, flushAll, firstRun });
  update.start();
}
start().catch(e => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<div class="fatal">Studio n’a pas pu démarrer : ${esc(e.message)}.<br>Le stockage local du navigateur est peut-être désactivé (navigation privée ?).</div>`); });

// Build de test uniquement (retiré du build normal) : accès direct aux modules pour les tests automatisés.
if (__TEST__) Object.assign(window, { __studio: { store, vault, todo, notifs, hub, github, linear, link, biometric, usage, ai, agentGuard, news, terminal, app: { setView } } });
