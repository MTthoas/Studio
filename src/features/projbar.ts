// Barre des projets : la première des trois barres, tout en haut de l'app. Elle répond à une seule question : quel projet.
// « Tous » en tête (rien de filtré), puis les projets ouverts récemment en onglets (8 au plus) : couleur, nom, point vert
// qui pulse si des agents travaillent, compteur orange si un fil attend l'utilisateur. ⌘1…⌘9 et ⌃Tab pour passer de l'un à
// l'autre. À droite, la recherche (⌘K), seule entrée de recherche de l'app, puis la charge de la machine.
// Glisser un onglet le range (déposé sur un onglet épinglé, il s'épingle) ; clic droit : épingler, déplacer, fermer de la barre.
// Rien ici ne connaît app.ts : la navigation et la palette arrivent par `configure` (pas d'import circulaire).
import { esc } from '../lib/markdown.ts';
import { icon, kbd, keys, isMac, menu, topLayer, target, toast, errMsg, paintIfChanged } from '../ui/kit.ts';
import type { MenuItem } from '../ui/kit.ts';
import * as model from './projects/model.ts';
import * as page from './projects/page.ts';
import * as projIcons from '../ui/projicons.ts';
import * as sysmon from '../integrations/sysmon.ts';
import { t } from '../ui/i18n.ts';

type Project = ReturnType<typeof model.projects>[number];
/** Ce que l'app fournit : le projet affiché, comment en ouvrir un « ici », la palette, et (option) le nombre de fils « À toi ». */
export interface Deps {
  /** Projet affiché ; `all` quand rien n'est filtré (Salon de tous les projets, liste des projets) : « Tous » est choisi. */
  current(): { pid: string; all: boolean };
  /** Ouvre le projet dans la vue en cours si elle a un sens pour lui (Salon filtré, même onglet), sinon sa page. */
  open(pid: string): unknown;
  /** « Tous » : les fils de tous les projets, ou la liste des projets. */
  openAll(): unknown;
  palette(): void;
  /** Fils qui attendent l'utilisateur (« À toi » du Salon). Absent : les copies à relire du projet. */
  waiting?(pid: string): number;
}

const KEY = 'studio.projbar', MAX = 8;
interface Saved { pins: string[]; recent: string[]; hidden: string[] }
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []);
function load(): Saved {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Saved> | null; return { pins: strs(s?.pins), recent: strs(s?.recent), hidden: strs(s?.hidden) }; }
  catch { return { pins: [], recent: [], hidden: [] }; }
}
let st: Saved = load();
function save(): void { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* stockage indisponible : l'ordre vit le temps de la session */ } }

let deps: Deps | null = null, host: HTMLElement | null = null, lastPid: string | null = null, lastSel = '', dragId = '';

/** Branche la barre sur l'app (appelé une fois au démarrage, avant `mount`). */
export function configure(d: Deps): void { deps = d; refresh(); }

const pinned = (id: string): boolean => st.pins.includes(id);
/** Onglets affichés, dans l'ordre : épinglés, puis ouverts récemment, puis (premier lancement) les projets dans leur ordre. */
export function tabs(): Project[] {
  const all = model.projects(), by = new Map(all.map(p => [p.id, p])), out: Project[] = [], seen = new Set<string>();
  const add = (id: string): void => { const p = by.get(id); if (p && !seen.has(id) && out.length < MAX) { seen.add(id); out.push(p); } };
  st.pins.forEach(add);
  st.recent.filter(id => !st.hidden.includes(id)).forEach(add);
  all.filter(p => !st.hidden.includes(p.id)).forEach(p => add(p.id));
  return out;
}
/** Raccourci d'un projet de la barre (`mod+3`), vide s'il n'y est pas. */
export function shortcut(pid: string): string { const i = tabs().findIndex(p => p.id === pid); return i >= 0 && i < 9 ? `mod+${i + 1}` : ''; }
/** État d'un projet : agents au travail, fils qui attendent l'utilisateur. */
export function status(pid: string): { live: number; wait: number } {
  if (!page.claudeAvailable()) return { live: 0, wait: 0 };
  const t = page.sideSessions(pid);
  return { live: t.filter(s => s.live).length, wait: deps?.waiting ? deps.waiting(pid) : t.filter(s => !s.live && s.stage?.cls === 'st-review').length };
}

/** Le projet qui vient d'être ouvert entre dans la barre (en tête des non épinglés) ; déjà visible, l'ordre ne bouge pas. */
function track(pid: string): void {
  if (!model.byId(pid)) return;
  st.hidden = st.hidden.filter(x => x !== pid);
  const vis = tabs().map(p => p.id);
  if (!vis.includes(pid)) st.recent = [pid, ...st.recent.filter(x => x !== pid)];
  else st.recent = [...vis.filter(x => !pinned(x)), ...st.recent.filter(x => !vis.includes(x))]; // fige l'ordre visible
  st.recent = st.recent.slice(0, 40); save();
}

// ---------- Charge de la machine (CPU, GPU), à droite ----------
// Emplacement toujours vide dans le HTML de la barre (elle ne se redessine donc pas à chaque mesure) ; `paintSys` le remplit
// puis ne change que les chiffres et la largeur des jauges, sans recréer de nœud.
const SYS = '<span class="pb-sys" data-no-i18n hidden></span>';
const meter = (k: 'cpu' | 'gpu', label: string): string => `<span class="pb-meter" data-sys="${k}"><span class="pb-m-l">${label}</span><i class="pb-m-bar" aria-hidden="true"><i></i></i><b></b></span>`;
function paintSys(): void {
  const el = host?.querySelector<HTMLElement>('.pb-sys'); if (!el) return;
  const s = sysmon.current();
  if (!s) { el.hidden = true; return; }
  if (!el.firstChild) { el.innerHTML = meter('cpu', 'CPU') + meter('gpu', 'GPU'); el.title = t('Charge de la machine qui exécute les agents'); }
  for (const k of ['cpu', 'gpu'] as const) {
    const m = el.querySelector<HTMLElement>(`[data-sys="${k}"]`), v = s[k]; if (!m) continue;
    m.hidden = v === null; if (v === null) continue;
    const txt = `${v}\u00a0%`, b = m.querySelector('b'), bar = m.querySelector<HTMLElement>('.pb-m-bar > i');
    if (b && b.textContent !== txt) b.textContent = txt;
    if (bar) bar.style.width = `${v}%`;
    m.classList.toggle('hot', v >= 85);
  }
  el.hidden = false;
}

function build(): string {
  if (!deps) return `<div class="pb-scroll"><div class="pb-tabs" aria-busy="true" aria-label="Projets ouverts">${'<span class="pb-skel"></span>'.repeat(3)}</div></div>`;
  const cur = deps.current();
  if (cur.pid !== lastPid) { lastPid = cur.pid; if (cur.pid) track(cur.pid); } // seulement au changement : « Fermer de la barre » tient
  const list = tabs(), sel = cur.all ? '' : cur.pid, claude = page.claudeAvailable();
  if (claude) list.forEach(p => page.preloadSessions(p));
  const open = `<button type="button" class="pb-open" data-pb-act="palette" title="Chercher un projet, un fil, une note ou une commande (${keys('mod+k')})" aria-label="Rechercher">${icon('search')}<span>Rechercher</span>${kbd('mod+k')}</button>${SYS}`;
  const all = `<button type="button" class="pb-tab pb-all${cur.all ? ' sel' : ''}" role="tab" aria-selected="${cur.all}" tabindex="${cur.all ? 0 : -1}" data-pb-act="all" title="Tous les projets">${icon('dash')}<span class="pb-name">Tous</span></button><i class="pb-sep" aria-hidden="true"></i>`;
  if (!list.length) return `<div class="pb-scroll"><p class="pb-empty">Aucun projet pour l’instant</p><button type="button" class="pb-create" data-act="pj-create">Nouveau projet</button></div>${open}`;
  const focusable = cur.all ? '' : list.some(p => p.id === sel) ? sel : list[0]?.id;
  const tab = (p: Project, i: number): string => {
    const s = claude ? status(p.id) : { live: 0, wait: 0 }, on = p.id === sel, k = i < 9 ? `mod+${i + 1}` : '', pin = pinned(p.id);
    return `<button type="button" class="pb-tab${on ? ' sel' : ''}${pin ? ' pinned' : ''}" role="tab" aria-selected="${on}" tabindex="${p.id === focusable ? 0 : -1}" draggable="true" data-pb="${esc(p.id)}">`
      + projIcons.tile({ icon: p.icon, hue: p.hue, repos: p.repos }, 'pb-tile', 14)
      + (pin ? `<i class="pb-pin" aria-hidden="true">${icon('pin')}</i><span class="sr-only">Épinglé</span>` : '')
      + `<span class="pb-name" data-no-i18n>${esc(p.name)}</span>`
      + (s.live ? `<i class="pb-live" title="Agents au travail"></i><span class="sr-only">au travail</span>` : '')
      + (s.wait ? `<span class="pb-wait" title="Fils qui t’attendent">${s.wait}</span><span class="sr-only">à toi</span>` : '')
      + (k ? `<span class="pb-key">${kbd(k)}</span>` : '') + '</button>';
  };
  const cut = list.findIndex(p => !pinned(p.id));
  const items = list.map((p, i) => (i === cut && cut > 0 ? '<i class="pb-sep" aria-hidden="true"></i>' : '') + tab(p, i)).join('');
  return `<div class="pb-scroll"><div class="pb-tabs" role="tablist" aria-label="Projets ouverts">${all}${items}</div></div>${open}`;
}

/** Redessine la barre (appelé après chaque rendu de la barre latérale : vue, conversations, archives). Ne réécrit rien si rien n'a changé. */
export function refresh(): void {
  if (!host) return;
  let html: string;
  try { html = build(); } catch (err) { console.error(err); html = `<div class="pb-scroll"><p class="pb-err" role="status">Barre des projets indisponible</p><button type="button" class="pb-create" data-pb-act="retry">Réessayer</button></div>`; }
  const sc0 = host.querySelector<HTMLElement>('.pb-scroll'), left = sc0?.scrollLeft ?? 0;
  const had = host.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null, fid = had?.dataset.pb ?? '', fact = had?.dataset.pbAct ?? '';
  if (paintIfChanged(host, html)) {
    const sc = host.querySelector<HTMLElement>('.pb-scroll'); if (sc) sc.scrollLeft = left;
    const back = fid ? host.querySelector<HTMLElement>(`[data-pb="${CSS.escape(fid)}"]`) : fact ? host.querySelector<HTMLElement>(`[data-pb-act="${CSS.escape(fact)}"]`) : null;
    back?.focus({ preventScroll: true });
  }
  const sel = host.querySelector<HTMLElement>('.pb-tab.sel')?.dataset.pb ?? '';
  if (sel !== lastSel) { lastSel = sel; reveal(); }
  paintSys();
  fades();
}

/** L'onglet choisi est ramené dans la zone visible (défilement horizontal, fenêtre étroite). */
function reveal(): void {
  const sc = host?.querySelector<HTMLElement>('.pb-scroll'), t = sc?.querySelector<HTMLElement>('.pb-tab.sel');
  if (!sc || !t) return;
  const l = t.offsetLeft, r = l + t.offsetWidth;
  if (l < sc.scrollLeft + 24) sc.scrollLeft = Math.max(0, l - 24);
  else if (r > sc.scrollLeft + sc.clientWidth - 24) sc.scrollLeft = r - sc.clientWidth + 24;
}
/** Fondu des bords quand des onglets dépassent d'un côté. */
function fades(): void {
  const sc = host?.querySelector<HTMLElement>('.pb-scroll'); if (!sc) return;
  const max = sc.scrollWidth - sc.clientWidth;
  sc.classList.toggle('fade-l', sc.scrollLeft > 2); sc.classList.toggle('fade-r', max > 2 && sc.scrollLeft < max - 2);
}

function go(pid: string): void {
  if (!deps || !pid) return;
  Promise.resolve(deps.open(pid)).catch((err: unknown) => { console.error(err); toast(errMsg(err)); });
}
/** ⌃Tab / ⌃⇧Tab : projet suivant ou précédent de la barre (en boucle). */
function step(d: number): void {
  const list = tabs(); if (!list.length || !deps) return;
  const cur = deps.current(), i = cur.all ? -1 : list.findIndex(p => p.id === cur.pid);
  const j = i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length;
  const p = list[j]; if (p) go(p.id);
}

/** Range `id` avant ou après `to` ; il prend la zone de `to` (épinglé ou non). */
function place(id: string, to: string, after: boolean): void {
  if (id === to) return;
  const rest = tabs().map(p => p.id).filter(x => x !== id);
  let at = rest.indexOf(to); if (at < 0) return;
  if (after) at++;
  rest.splice(at, 0, id);
  const pins = new Set(st.pins.filter(x => x !== id)); if (pinned(to)) pins.add(id);
  st.pins = [...rest.filter(x => pins.has(x)), ...st.pins.filter(x => pins.has(x) && !rest.includes(x))];
  st.recent = [...rest.filter(x => !pins.has(x)), ...st.recent.filter(x => !rest.includes(x))];
  save(); refresh();
}
function move(id: string, d: number): void {
  const vis = tabs().map(p => p.id), i = vis.indexOf(id), to = vis[i + d];
  if (i >= 0 && to) place(id, to, d > 0);
}
function togglePin(id: string): void {
  if (pinned(id)) { st.pins = st.pins.filter(x => x !== id); st.recent = [id, ...st.recent.filter(x => x !== id)]; }
  else { st.pins = [...st.pins, id]; st.recent = st.recent.filter(x => x !== id); }
  save(); refresh();
}
function hide(id: string): void {
  const was: Saved = { pins: [...st.pins], recent: [...st.recent], hidden: [...st.hidden] };
  st.pins = st.pins.filter(x => x !== id); st.recent = st.recent.filter(x => x !== id); st.hidden = [...st.hidden.filter(x => x !== id), id];
  save(); refresh();
  toast('Retiré de la barre des projets', { label: 'Annuler', run: () => { st = was; save(); refresh(); } });
}
function tabMenu(id: string, anchor: Element | { x: number; y: number }): void {
  const p = model.byId(id); if (!p) return;
  const vis = tabs().map(x => x.id), i = vis.indexOf(id), k = shortcut(id);
  const items: MenuItem[] = [
    { label: p.name },
    { label: 'Ouvrir', icon: 'folder', ...(k ? { keys: k } : {}), run: () => go(id) },
    '-',
    { label: pinned(id) ? 'Désépingler' : 'Épingler', icon: 'pin', run: () => togglePin(id) },
    ...(i > 0 ? [{ label: 'Déplacer vers la gauche', run: () => move(id, -1) }] : []),
    ...(i >= 0 && i < vis.length - 1 ? [{ label: 'Déplacer vers la droite', run: () => move(id, 1) }] : []),
    '-',
    { label: 'Fermer de la barre', icon: 'x', run: () => hide(id) },
  ];
  menu(anchor, items);
}

export function openPalette(): void { deps?.palette(); }

/** Raccourcis globaux, pris avant les vues (capture) : ⌘1…⌘8 = onglet n, ⌘9 = dernier, ⌃Tab / ⌃⇧Tab = suivant / précédent.
 *  Laissés au terminal quand il a le focus (ses propres ⌘1…9), et à toute fenêtre par-dessus (palette, menu, boîte). */
function onKey(e: KeyboardEvent): void {
  if (!deps || !host?.isConnected || e.isComposing || e.defaultPrevented || topLayer()) return;
  if (e.target instanceof Element && e.target.closest('#tmd')) return;
  const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  // Le code physique d'abord : sur un clavier AZERTY, ⌘1 arrive en `&`.
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || '')?.[1] ?? (/^[1-9]$/.test(e.key) ? e.key : '');
  if (digit && mod && !e.shiftKey && !e.altKey) {
    const list = tabs(), p = digit === '9' ? list[list.length - 1] : list[Number(digit) - 1];
    if (!p) return;
    e.preventDefault(); e.stopPropagation(); go(p.id); return;
  }
  if (e.key === 'Tab' && e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); step(e.shiftKey ? -1 : 1); }
}

const tabOf = (e: Event): HTMLElement | null => target(e).closest<HTMLElement>('.pb-tab[data-pb]');
function clearMarks(): void { host?.querySelectorAll('.pb-before, .pb-after').forEach(x => x.classList.remove('pb-before', 'pb-after')); }

/** Pose la barre dans son hôte (`#projbar`, première ligne de la grille de #app) et branche ses écoutes. */
export function mount(h: HTMLElement): void {
  if (host === h) { refresh(); return; }
  host = h;
  document.body.classList.add('pb-on');
  sysmon.watch(paintSys);
  h.addEventListener('click', e => {
    const t = target(e), act = t.closest<HTMLElement>('[data-pb-act]')?.dataset.pbAct;
    if (act === 'palette') { openPalette(); return; }
    if (act === 'retry') { refresh(); return; }
    if (act === 'all') { Promise.resolve(deps?.openAll()).catch((err: unknown) => { console.error(err); toast(errMsg(err)); }); return; }
    const tab = tabOf(e); if (tab) go(tab.dataset.pb ?? '');
  });
  h.addEventListener('auxclick', e => { const tab = tabOf(e); if (tab && e.button === 1) { e.preventDefault(); hide(tab.dataset.pb ?? ''); } }); // clic molette : ferme
  h.addEventListener('contextmenu', e => {
    const tab = tabOf(e); if (!tab) return;
    e.preventDefault(); e.stopPropagation();
    tabMenu(tab.dataset.pb ?? '', e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : tab); // touche Menu / ⇧F10 : sous l'onglet
  });
  // Flèches, Début, Fin entre les onglets (un seul arrêt de tabulation pour toute la barre).
  h.addEventListener('keydown', e => {
    const tab = tabOf(e); if (!tab || e.metaKey || e.ctrlKey || e.altKey) return;
    const all = [...h.querySelectorAll<HTMLElement>('.pb-tab')], i = all.indexOf(tab);
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const n = all[Math.max(0, Math.min(all.length - 1, to))]; if (!n) return;
    all.forEach(b => { b.tabIndex = b === n ? 0 : -1; }); n.focus();
    const sc = n.closest<HTMLElement>('.pb-scroll'); if (sc) { const l = n.offsetLeft, r = l + n.offsetWidth; if (l < sc.scrollLeft) sc.scrollLeft = l - 24; else if (r > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = r - sc.clientWidth + 24; }
  });
  // Glisser-déposer : un trait marque la place ; déposé sur un onglet épinglé, l'onglet s'épingle.
  h.addEventListener('dragstart', e => {
    const tab = tabOf(e); if (!tab || !e.dataTransfer) return;
    dragId = tab.dataset.pb ?? ''; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-studio-tab', dragId);
    tab.classList.add('pb-dragging');
  });
  h.addEventListener('dragover', e => {
    if (!dragId) return;
    const tab = tabOf(e); clearMarks();
    if (!tab || tab.dataset.pb === dragId) return;
    e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    const r = tab.getBoundingClientRect(); tab.classList.add(e.clientX > r.left + r.width / 2 ? 'pb-after' : 'pb-before');
  });
  h.addEventListener('drop', e => {
    if (!dragId) return;
    e.preventDefault(); e.stopPropagation();
    const tab = tabOf(e), id = dragId; dragId = '';
    if (tab && tab.dataset.pb && tab.dataset.pb !== id) place(id, tab.dataset.pb, tab.classList.contains('pb-after'));
    clearMarks();
  });
  h.addEventListener('dragend', () => { dragId = ''; clearMarks(); h.querySelectorAll('.pb-dragging').forEach(x => x.classList.remove('pb-dragging')); });
  // Molette verticale = défilement horizontal des onglets (souris sans défilement latéral).
  h.addEventListener('wheel', e => {
    const sc = target(e).closest<HTMLElement>('.pb-scroll');
    if (!sc || sc.scrollWidth <= sc.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault(); sc.scrollLeft += e.deltaY;
  }, { passive: false });
  h.addEventListener('scroll', fades, true);
  addEventListener('resize', fades);
  addEventListener('keydown', onKey, true);
  refresh();
}
