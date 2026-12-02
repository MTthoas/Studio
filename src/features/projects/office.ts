// Le Bureau : un open-space en 3D isométrique (2.5D) où les agents d'un fil (des chats) travaillent.
// Monde à part : couleurs fixes, indépendantes du thème ; seul le cadre (.of-*, css/office.css) suit l'app.
// La scène logique fait 390×268 (dalles de 32×16, pièce de 13×10 dalles) ; elle est dessinée en vectoriel à la
// résolution de l'écran (décor fixe mis en cache), noms et bulles par-dessus, écartés pour ne jamais se chevaucher.
// Zones, du fond vers l'entrée : café et fenêtres au mur de droite, labo de tests (écran CI) au fond à droite,
// plan au mur de gauche, postes au centre, salon (canapé) devant à droite, accueil du portier près de la porte.
// mount(host, get, onPick) lit get() toutes les ~200 ms et anime les transitions : chaque état a sa place
// (type/read → poste, test → labo, handoff → feuille portée au poste de `to`, wait → pancarte « ? » au poste,
// idle → café, fenêtre ou plante, done → canapé). Allées : CL et CR (chemins en L, avec accélération et freinage).
// Mouvement réduit (préférence système ou data-motion="off") : téléportation, ni nuages ni particules, une image
// par seconde. Pause quand la scène est cachée.
import { t as tr } from '../../ui/i18n.ts';

export interface OfficeAgent { id: string; name: string; role: string; color: string; state: 'type' | 'read' | 'test' | 'handoff' | 'wait' | 'idle' | 'done'; file?: string; to?: string; text?: string }
export interface OfficeState { lead: OfficeAgent; subs: OfficeAgent[]; plan: { done: number; total: number }; waitingYou: boolean; porter: { text: string; to?: string } | null }
/** Objets de la pièce qu'on peut cliquer en plein écran (office-play.ts). */
export type OfficeSpot = 'board' | 'lab' | 'coffee' | 'door' | 'sofa';
export interface OfficeApi { zoom: (by: number) => void; reset: () => void; follow: (id: string, close?: boolean) => void }
/** Options du plein écran, toutes facultatives : sans elles la scène reste celle de l'onglet de colonne.
 *  `fill` : le canvas remplit l'hôte, avec une caméra (molette, glisser) ; `pad` : marges laissées aux panneaux
 *  (haut, droite, bas, gauche, en px) ; `spots` : objets cliquables et leur étiquette ; `selected` : chat choisi. */
export interface OfficeOpts { fill?: boolean; pad?: () => [number, number, number, number]; spots?: Partial<Record<OfficeSpot, string>>; onSpot?: (s: OfficeSpot) => void; selected?: () => string; api?: (a: OfficeApi) => void }

const W = 390, H = 268;
const U = 13, V = 10;          // pièce, en dalles : u le long du mur de droite, v le long du mur de gauche
const HW = 16, HH = 8;         // demi-dalle à l'écran
const WALL = 66, TH = 0.3;     // hauteur et épaisseur des murs
const OX = V * HW + 11, OY = WALL + 8; // cadrage serré : la pièce occupe toute la largeur
const CL = 2.75, CR = 10.85;   // allées : entre l'espace plan et les postes, entre les postes et le salon
const SPEED = 5;               // dalles par seconde, en vitesse de croisière
const SEAT = 9;                // hauteur de l'assise des chaises
type St = OfficeAgent['state'];
type Pt = { u: number; v: number };
type Face = 'pu' | 'pv' | 'nu' | 'nv'; // vers +u (bas-droite), +v (bas-gauche), -u (haut-gauche), -v (haut-droite)
type Pose = 'walk' | 'sit' | 'stand' | 'nap' | 'sign' | 'lab' | 'coffee' | 'plant' | 'board' | 'window';
interface Goal { key: string; u: number; v: number; pose: Pose; face: Face }
interface Pal { c: string; d: string; l: string; b: string }
interface Desk { u: number; v: number; seat: Pt }
interface Errand { kind: 'handoff' | 'board' | 'lab'; phase: 0 | 1; t: number; to: string }
interface Cat {
  id: string; name: string; role: string; color: string; pal: Pal; seed: number;
  u: number; v: number; path: Pt[]; trav: number; face: Face; pose: Pose; goal: Goal | null; step: number; land: number; hl: number;
  state: St; file: string; text: string; to: string; desk: number;
  bubble: string; bt: number; b0: number; mark: '' | 'ok' | 'ko'; mt: number; got: number; carry: boolean; errand: Errand | null;
}
interface Mail { phase: 0 | 1 | 2; t: number; text: string; to: string }
interface Fx { x: number; y: number; vx: number; vy: number; life: number; max: number; c: string; r: number }
interface Hop { x: number; y: number; to: string; t: number; dur: number; plane: boolean }
interface Box { x: number; y: number; w: number; h: number }

const DOOR: Pt = { u: 0.45, v: 8.65 };
const PORTER: Pt = { u: 0.55, v: 7.0 };
const BOARD: Pt = { u: 0.95, v: 3.6 };
const COFFEE: Pt[] = [{ u: 1.15, v: 1.55 }, { u: 2.2, v: 1.55 }];
const WINDOW: Pt[] = [{ u: 4.6, v: 1.5 }, { u: 7.2, v: 1.5 }];
const LAB: Pt[] = [{ u: 9.7, v: 1.6 }, { u: 10.8, v: 1.6 }, { u: 11.9, v: 1.6 }];
const SOFA: Pt[] = [{ u: 11.95, v: 5.2 }, { u: 11.95, v: 6.25 }, { u: 11.95, v: 7.3 }];
const RUG: Pt[] = [{ u: 11.4, v: 8.45 }, { u: 12.25, v: 8.45 }, { u: 11.4, v: 9.3 }, { u: 12.25, v: 9.3 }, { u: 11.45, v: 3.75 }, { u: 12.3, v: 3.75 }];
const PLANT: Pt = { u: 11.6, v: 2.75 };
const PLANTS: [number, number, number][] = [[12.45, 2.55, 1.15], [0.45, 5.75, 0.85], [8.65, 0.45, 1]];
const WINS: [number, number][] = [[3.7, 5.5], [6.3, 8.1]];
const SPARE = ['#f0a15e', '#7fd0a8', '#ef8fc0', '#6fd3d0', '#b9a3f0', '#f0d36f', '#8fb8f0', '#e88a7a'];
const INK = '#2a2433', PAPER = '#fffdf8', PINK = '#f4a3b4';
const DOT: Record<St, string> = { type: '#5aa9f0', read: '#57c79a', test: '#f0b341', handoff: '#b48cf0', wait: '#f0844b', idle: '#a7a1b3', done: '#8fbf9a' };
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';

const hashStr = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const rnd = (n: number): number => ((Math.imul(n + 0x9e37, 2654435761) >>> 0) % 1000) / 1000;
const near = (a: Pt, b: Pt): boolean => Math.abs(a.u - b.u) < 0.02 && Math.abs(a.v - b.v) < 0.02;
const slot = (list: Pt[], i: number): Pt => { const p = list[i % list.length]; return { u: p.u, v: p.v + 0.8 * Math.floor(i / list.length) }; };
const tpl = (key: string, ...v: string[]): string => tr(key).replace(/\{(\d)\}/g, (_, i: string) => v[Number(i)] ?? '');
const short = (f: string): string => f.split('/').filter(Boolean).slice(-2).join('/') || f;
const X = (u: number, v: number): number => OX + (u - v) * HW;
const Y = (u: number, v: number, z = 0): number => OY + (u + v) * HH - z;
const ease = (k: number): number => k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k);

const tones = new Map<string, string>();
/** Éclaircit (k > 0) ou assombrit (k < 0) une couleur #rrggbb. */
function tone(hex: string, k: number): string {
  const key = hex + k;
  let s = tones.get(key);
  if (!s) {
    const n = parseInt(hex.slice(1), 16), to = k > 0 ? [255, 255, 255] : [28, 20, 38], a = Math.abs(k);
    s = `rgb(${[n >> 16 & 255, n >> 8 & 255, n & 255].map((c, i) => Math.round(c + (to[i] - c) * a)).join(',')})`;
    tones.set(key, s);
  }
  return s;
}

/** Postes en rangées : 2×2 jusqu'à 4 chats, 3×2 jusqu'à 6, 3×3 jusqu'à 9. L'écran est au fond, la chaise devant. */
function layout(n: number): Desk[] {
  const cols = n <= 4 ? [3.7, 6.7] : [3.3, 5.8, 8.3];
  const rows = n <= 6 ? [2.6, 5.7] : [2.3, 4.75, 7.2];
  const out: Desk[] = [];
  for (const v of rows) for (const u of cols) out.push({ u, v, seat: { u: u + 1, v: v + 1.35 } });
  return out;
}

/** Chemin en L par l'allée la plus proche : les postes ne se traversent pas. Le long du mur du fond, tout droit. */
function route(a: Pt, b: Pt): Pt[] {
  if (near(a, b)) return [];
  const pts: Pt[] = [];
  if (Math.abs(a.v - b.v) < 0.05 || (Math.abs(a.v - b.v) < 0.3 && Math.max(a.v, b.v) < 2.1)) pts.push({ u: b.u, v: a.v });
  else {
    const c = Math.abs(a.u - CL) + Math.abs(b.u - CL) <= Math.abs(a.u - CR) + Math.abs(b.u - CR) ? CL : CR;
    pts.push({ u: c, v: a.v }, { u: c, v: b.v });
  }
  pts.push({ u: b.u, v: b.v });
  return pts.filter((p, i) => !near(p, i ? pts[i - 1] : a));
}

// Objets cliquables : centre et demi-côtés à l'écran, en unités logiques.
const SPOTS: Record<OfficeSpot, [number, number, number, number]> = {
  board: [X(0, 5) + 22.4, Y(0, 5, 57) + 6, 24, 20],
  lab: [X(10.8, 0.5), Y(10.8, 0.5, 16), 32, 20],
  coffee: [X(1.6, 0.5), Y(1.6, 0.5, 16), 24, 18],
  door: [X(0, 9.2) + 10.2, Y(0, 9.2, 45.4) + 17.7, 11, 24],
  sofa: [X(12.4, 6.25), Y(12.4, 6.25, 8), 20, 18],
};
const ZMAX = 3;

export function mount(host: HTMLElement, get: () => OfficeState, onPick?: (id: string) => void, opts: OfficeOpts = {}): () => void {
  const fill = !!opts.fill, spots = opts.spots ?? {};
  const box = document.createElement('div'); box.className = fill ? 'of-box of-fill' : 'of-box';
  const cv = document.createElement('canvas'); cv.className = 'of-cv';
  cv.width = W; cv.height = H; cv.tabIndex = 0; cv.setAttribute('role', 'img');
  cv.setAttribute('data-no-i18n', ''); // libellé déjà traduit ici, phrase par phrase
  cv.setAttribute('aria-label', tr('Bureau des agents'));
  const sr = document.createElement('span'); sr.className = 'of-sr'; sr.setAttribute('aria-live', 'polite');
  box.append(cv, sr); host.append(box);
  const g0 = cv.getContext('2d');
  const bg = document.createElement('canvas'); bg.width = W; bg.height = H;
  const bx0 = bg.getContext('2d');
  if (!g0 || !bx0) { box.remove(); return () => {}; }
  const g: CanvasRenderingContext2D = g0, bgx: CanvasRenderingContext2D = bx0;
  let cx: CanvasRenderingContext2D = g; // contexte courant des aides de dessin

  // ---- aides de dessin (unités logiques) ----
  const P = (u: number, v: number, z = 0): [number, number] => [X(u, v), Y(u, v, z)];
  function poly(pts: number[], fill: string | CanvasGradient): void {
    cx.beginPath(); cx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) cx.lineTo(pts[i], pts[i + 1]);
    cx.closePath(); cx.fillStyle = fill; cx.fill();
  }
  /** Pavé : dessus, face avant gauche (+v), face avant droite (+u). */
  function cube(u: number, v: number, z: number, du: number, dv: number, dz: number, col: string, top?: string, left?: string, right?: string): void {
    poly([...P(u + du, v, z), ...P(u + du, v + dv, z), ...P(u + du, v + dv, z + dz), ...P(u + du, v, z + dz)], right ?? tone(col, -0.18));
    poly([...P(u, v + dv, z), ...P(u + du, v + dv, z), ...P(u + du, v + dv, z + dz), ...P(u, v + dv, z + dz)], left ?? col);
    poly([...P(u, v, z + dz), ...P(u + du, v, z + dz), ...P(u + du, v + dv, z + dz), ...P(u, v + dv, z + dz)], top ?? tone(col, 0.16));
  }
  /** Repère local en px posé sur un plan : 'top' (sol, dessus : x le long de u, y le long de v), 'fv' (face tournée
   *  vers +v : x le long de u, y vers le bas), 'fu' (face tournée vers +u : x le long de -v, y vers le bas). 16 px = 1 dalle. */
  function plane(kind: 'top' | 'fv' | 'fu', u: number, v: number, z: number, fn: () => void): void {
    cx.save();
    const [px, py] = P(u, v, z);
    if (kind === 'top') cx.transform(1, 0.5, -1, 0.5, px, py);
    else if (kind === 'fv') cx.transform(1, 0.5, 0, 1, px, py);
    else cx.transform(1, -0.5, 0, 1, px, py);
    fn(); cx.restore();
  }
  const rect = (x: number, y: number, w: number, h: number, c: string | CanvasGradient): void => { cx.fillStyle = c; cx.fillRect(x, y, w, h); };
  const oval = (x: number, y: number, rx: number, ry: number, c: string | CanvasGradient): void => { cx.beginPath(); cx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), 0, 0, Math.PI * 2); cx.fillStyle = c; cx.fill(); };
  const tri = (a: number, b: number, c: number, d: number, e: number, f: number, col: string): void => { cx.beginPath(); cx.moveTo(a, b); cx.lineTo(c, d); cx.lineTo(e, f); cx.closePath(); cx.fillStyle = col; cx.fill(); };
  const rrect = (x: number, y: number, w: number, h: number, r: number, c: string): void => { cx.beginPath(); cx.roundRect(x, y, w, h, r); cx.fillStyle = c; cx.fill(); };
  const line = (pts: number[], c: string, w: number): void => {
    cx.beginPath(); cx.moveTo(pts[0], pts[1]);
    if (pts.length === 6) cx.quadraticCurveTo(pts[2], pts[3], pts[4], pts[5]); else for (let i = 2; i < pts.length; i += 2) cx.lineTo(pts[i], pts[i + 1]);
    cx.strokeStyle = c; cx.lineWidth = w; cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.stroke();
  };
  const shade = (u: number, v: number, du: number, dv: number, a: number): void => // ombre portée douce au sol
    plane('top', u, v, 0, () => { rrect(-2, -2, du * 16 + 6, dv * 16 + 6, 5, `rgba(40,28,50,${a})`); });

  // ---- couleurs des chats (n'importe quelle couleur CSS ; var(--x) lue sur l'hôte ; sinon une teinte stable) ----
  const pals = new Map<string, Pal>();
  function hexOf(color: string, seed: number): string {
    let s = color.trim();
    const m = s.match(/^var\((--[\w-]+)/);
    if (m) s = getComputedStyle(host).getPropertyValue(m[1]).trim();
    bgx.fillStyle = '#010203'; bgx.fillStyle = s || '#010203';
    const hex = String(bgx.fillStyle);
    return hex === '#010203' || !/^#[0-9a-f]{6}$/i.test(hex) ? SPARE[seed % SPARE.length] : hex;
  }
  function palOf(color: string, seed: number): Pal {
    const key = color + '|' + seed;
    let p = pals.get(key);
    if (!p) { const h = hexOf(color, seed); p = { c: h, d: tone(h, -0.32), l: tone(h, 0.32), b: tone(h, 0.7) }; pals.set(key, p); }
    return p;
  }
  const porter: Cat = {
    id: '', name: tr('Portier'), role: '', color: '#c9b48a', pal: { c: '#c9b48a', d: '#8f7a52', l: '#e2d4b4', b: '#f3ecdc' }, seed: 7,
    u: PORTER.u, v: PORTER.v, path: [], trav: 0, face: 'pu', pose: 'stand', goal: null, step: 0, land: 0, hl: 0, state: 'idle', file: '', text: '', to: '',
    desk: -1, bubble: '', bt: 0, b0: 0, mark: '', mt: 0, got: 0, carry: false, errand: null,
  };

  // ---- état de la scène ----
  const cats = new Map<string, Cat>();
  let order: string[] = [];
  let desks = layout(4);
  let solo = true, waitingYou = false, plan = { done: 0, total: 0 }, shown = 0, flash = -9;
  let mail: Mail | null = null, mailKey: string | null = null, hops: Hop[] = [], fx: Fx[] = [];
  let labMark: '' | 'ok' | 'ko' = '', labAt = -99, doorK = 0, hour = new Date().getHours() + new Date().getMinutes() / 60;
  let first = true, clock = 0, soloT = 6, soloLab = false, hover = '', focus = -1;
  let label = '', labelAt = -1e9, pending = '';
  let painted = false, S = 1, dpr = 1, raf = 0, timer = 0, last = 0, readAcc = 1, visible = true, alive = true;
  // Caméra (plein écran) : K, TX, TY placent la scène dans le canvas ; hors plein écran K = S, sans décalage.
  let K = 1, TX = 0, TY = 0, S0 = 1, zoom = 1, zoomTo = 1, camX = W / 2, camY = H / 2, follow = '', spot: OfficeSpot | '' = '';
  let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null, dragged = false;
  /** Zone laissée libre par les panneaux, en pixels du canvas : [gauche, haut, largeur, hauteur]. */
  function free(): [number, number, number, number] {
    const [t, r, b, l] = opts.pad?.() ?? [0, 0, 0, 0];
    const w = cv.width - (l + r) * dpr, h = cv.height - (t + b) * dpr;
    return w > 120 * dpr && h > 90 * dpr ? [l * dpr, t * dpr, w, h] : [0, 0, cv.width, cv.height];
  }
  /** Recalcule la caméra : la pièce entière tient dans la zone libre au zoom 1 ; au-delà, le centre reste dans la pièce. */
  function cam(): void {
    const [fx, fy, fw, fh] = free();
    S0 = Math.min(fw / W, fh / H); K = S0 * zoom;
    const hw = fw / (2 * K), hh = fh / (2 * K);
    camX = hw >= W / 2 ? W / 2 : Math.max(hw, Math.min(W - hw, camX));
    camY = hh >= H / 2 ? H / 2 : Math.max(hh, Math.min(H - hh, camY));
    TX = fx + fw / 2 - camX * K; TY = fy + fh / 2 - camY * K;
  }
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = (): boolean => !!mq?.matches || document.documentElement.dataset.motion === 'off';

  function newCat(a: OfficeAgent, at: Pt): Cat {
    const seed = hashStr(a.id);
    return {
      id: a.id, name: a.name, role: a.role, color: a.color, pal: palOf(a.color, seed), seed, u: at.u, v: at.v, path: [], trav: 0, face: 'pu', pose: 'stand',
      goal: null, step: 0, land: 0, hl: 0, state: a.state, file: a.file ?? '', text: a.text ?? '', to: a.to ?? '', desk: -1,
      bubble: '', bt: 0, b0: 0, mark: '', mt: 0, got: 0, carry: false, errand: null,
    };
  }
  const leadCat = (): Cat | undefined => cats.get(order[0]);
  function find(ref: string): Cat | undefined {
    if (!ref) return undefined;
    const c = cats.get(ref);
    if (c) return c;
    const r = ref.toLowerCase();
    for (const k of cats.values()) if (k.name.toLowerCase() === r || k.role.toLowerCase() === r) return k;
    return undefined;
  }
  const say = (c: Cat, text: string, sec = 4): void => { c.bubble = text; c.bt = sec; c.b0 = sec; };
  const hot = (c: Cat): boolean => !!c.id && (c.id === hover || (focus >= 0 && order[focus] === c.id) || c.id === opts.selected?.());

  /** Où doit être ce chat, et dans quelle pose. Les compteurs répartissent les places partagées. */
  function goalFor(c: Cat, n: Map<string, number>): Goal {
    const d = desks[Math.max(0, c.desk)] ?? desks[0];
    const mk = (p: Pt, pose: Pose, face: Face): Goal => ({ key: `${pose}:${p.u.toFixed(2)},${p.v.toFixed(2)}`, u: p.u, v: p.v, pose, face });
    const take = (k: string): number => { const i = n.get(k) ?? 0; n.set(k, i + 1); return i; };
    const e = c.errand;
    if (e) {
      if (e.kind === 'board') return mk(BOARD, 'board', 'nu');
      if (e.kind === 'lab') return mk(LAB[1], 'lab', 'nv');
      const t = find(e.to);
      if (t && t !== c) {
        const tg = t.goal ?? { u: t.u, v: t.v };
        return tg.u > 10.5 ? mk({ u: tg.u - 0.85, v: tg.v }, 'stand', 'pu') : mk({ u: Math.min(12.6, tg.u + 0.85), v: tg.v + 0.1 }, 'stand', 'nu');
      }
      return mk(BOARD, 'board', 'nu');
    }
    const isLead = c.id === order[0];
    switch (c.state) {
      case 'test': return mk(slot(LAB, take('lab')), 'lab', 'nv');
      case 'done': { const i = take('nap'); return mk(i < SOFA.length ? SOFA[i] : slot(RUG, i - SOFA.length), 'nap', 'pv'); }
      case 'idle': {
        const prefs: [Pt[], Pose, Face][] = c.seed % 2
          ? [[[PLANT], 'plant', 'pu'], [WINDOW, 'window', 'nv'], [COFFEE, 'coffee', 'nv']]
          : [[COFFEE, 'coffee', 'nv'], [WINDOW, 'window', 'nv'], [[PLANT], 'plant', 'pu']];
        for (const [list, pose, face] of prefs) if ((n.get(pose) ?? 0) < list.length) return mk(list[take(pose)], pose, face);
        return mk(slot(COFFEE, take('coffee')), 'coffee', 'nv');
      }
      case 'wait': return mk(d.seat, 'sign', 'pv');
      default:
        if (isLead && waitingYou) return mk(d.seat, 'sign', 'pv');
        return mk(d.seat, 'sit', 'nv');
    }
  }
  function regoal(): void {
    const n = new Map<string, number>();
    for (const id of order) {
      const c = cats.get(id); if (!c) continue;
      const goal = goalFor(c, n);
      if (c.goal && c.goal.key === goal.key) { c.goal = goal; continue; }
      c.goal = goal;
      if (first || reduced()) { c.u = goal.u; c.v = goal.v; c.path = []; }
      else { c.path = route({ u: c.u, v: c.v }, goal); c.trav = 0; }
    }
  }

  /** Lit get() et repère ce qui a changé. */
  function read(): void {
    let st: OfficeState;
    try { st = get(); } catch { return; }
    if (!st || !st.lead) return;
    const now = new Date(); hour = now.getHours() + now.getMinutes() / 60;
    const list = [st.lead, ...(st.subs ?? []).slice(0, 8)];
    solo = !st.subs || st.subs.length === 0;
    waitingYou = !!st.waitingYou;
    const want = list.length <= 4 ? 4 : list.length <= 6 ? 6 : 9;
    if (desks.length !== want) desks = layout(want);
    const ids = new Set(list.map(a => a.id));
    for (const id of [...cats.keys()]) if (!ids.has(id)) cats.delete(id);
    order = list.map(a => a.id);
    // postes : le chef au premier, chacun garde le sien tant qu'il existe
    const used = new Set<number>([0]);
    list.forEach((a, i) => {
      let c = cats.get(a.id);
      if (!c) { c = newCat(a, first ? { u: 0, v: 0 } : DOOR); cats.set(a.id, c); if (!first && a.state === 'handoff') c.state = 'idle'; }
      if (i === 0) c.desk = 0;
      else if (c.desk > 0 && c.desk < desks.length && !used.has(c.desk)) used.add(c.desk);
      else c.desk = -1;
    });
    list.forEach((a, i) => {
      const c = cats.get(a.id)!;
      if (i > 0 && c.desk < 0) { let k = 1; while (used.has(k)) k++; c.desk = k; used.add(k); }
      c.name = a.name || c.name; c.role = a.role || ''; if (c.color !== a.color) { c.color = a.color; c.pal = palOf(a.color, c.seed); }
      const file = a.file ?? '', text = a.text ?? '', to = a.to ?? '';
      if (text && text !== c.text) {
        say(c, text, 4.5);
        if (a.state === 'test') {
          c.mark = /✗|échec|echou|fail|rouge|cass/i.test(text) ? 'ko' : /✓|pass|réussi|vert|\bok\b/i.test(text) ? 'ok' : '';
          c.mt = 5; if (c.mark) { labMark = c.mark; labAt = clock; }
        }
      } else if (!text && file && file !== c.file) say(c, '✎ ' + short(file), 3.5);
      if (a.state !== c.state || (a.state === 'handoff' && to !== c.to)) {
        c.errand = null; c.carry = false;
        if (a.state === 'handoff') { c.errand = { kind: 'handoff', phase: 0, t: 0, to }; c.carry = true; }
      }
      c.state = a.state; c.file = file; c.text = text; c.to = to;
    });
    // plan : le chef va cocher le tableau quand une étape est faite
    const p = { done: Math.max(0, st.plan?.done ?? 0), total: Math.max(0, st.plan?.total ?? 0) };
    const lead = leadCat();
    if (p.done < shown || p.total !== plan.total) shown = Math.min(p.done, shown);
    if (p.done > shown) {
      if (first || !lead || lead.errand || !['type', 'read', 'idle', 'handoff'].includes(lead.state) || waitingYou) shown = p.done;
      else lead.errand = { kind: 'board', phase: 0, t: 0, to: '' };
    }
    plan = p;
    // portier : une nouvelle lettre déclenche l'enveloppe, la lecture puis l'avion en papier
    const key = st.porter ? st.porter.text + '|' + (st.porter.to ?? '') : '';
    // Première lecture : la lettre déjà là n'est pas rejouée (retour sur l'onglet, changement de fil).
    if (key && mailKey !== null && key !== mailKey && st.porter) mail = { phase: 0, t: reduced() ? 0 : 0.8, text: st.porter.text, to: st.porter.to ?? '' };
    mailKey = key;
    regoal();
    first = false;
    pending = summary(); // libellé accessible, posé au plus toutes les 2 s
  }

  function sentence(c: Cat): string {
    const f = c.file ? short(c.file) : '';
    switch (c.state) {
      case 'type': return f ? tpl('{0} écrit dans {1}', c.name, f) : tpl('{0} écrit du code', c.name);
      case 'read': return f ? tpl('{0} relit {1}', c.name, f) : tpl('{0} relit le code', c.name);
      case 'test': return tpl('{0} lance les tests', c.name);
      case 'handoff': { const t = find(c.to); return t ? tpl('{0} passe le relais à {1}', c.name, t.name) : tpl('{0} passe le relais', c.name); }
      case 'wait': return tpl('{0} attend ta réponse', c.name);
      case 'idle': return tpl('{0} fait une pause', c.name);
      case 'done': return tpl('{0} a fini, il fait la sieste', c.name);
    }
    return c.name;
  }
  function summary(): string {
    const parts = order.map(id => cats.get(id)).filter((c): c is Cat => !!c).map(sentence);
    if (waitingYou && ![...cats.values()].some(c => c.state === 'wait')) parts.push(tr('on attend ta réponse'));
    if (plan.total) parts.push(tpl('plan : {0} étapes sur {1}', String(plan.done), String(plan.total)));
    if (mail) { const t = find(mail.to) ?? leadCat(); if (t) parts.push(tpl('le portier transmet un message à {0}', t.name)); }
    if (!parts.length) return tr('Bureau des agents');
    return tpl('Bureau des agents : {0}', parts.join(', '));
  }

  // ---- simulation ----
  const head = (c: Cat): [number, number] => [X(c.u, c.v), Y(c.u, c.v) - (c.pose === 'sit' ? SEAT + 22 : c.pose === 'nap' ? 10 : 22)];
  function burst(x: number, y: number, cols: string[], n: number, up = 26): void {
    if (reduced()) return;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (rnd(i * 13 + Math.floor(clock * 60)) - 0.5) * 2.2, s = up * (0.5 + rnd(i * 7 + Math.floor(clock * 31)) * 0.7);
      fx.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.9, max: 0.9, c: cols[i % cols.length], r: 0.9 + rnd(i) * 0.7 });
    }
  }
  function update(dt: number): void {
    const rm = reduced();
    for (const id of order) {
      const c = cats.get(id); if (!c) continue;
      if (c.bt > 0) c.bt -= dt;
      if (c.mt > 0) c.mt -= dt;
      if (c.land > 0) c.land -= dt;
      c.hl += ((hot(c) ? 1 : 0) - c.hl) * Math.min(1, dt * 14);
      if (c.path.length) {
        let rem = 0, pu = c.u, pv = c.v;
        for (const p of c.path) { rem += Math.abs(p.u - pu) + Math.abs(p.v - pv); pu = p.u; pv = p.v; }
        let left = SPEED * Math.min(1, 0.4 + c.trav * 2.2, 0.3 + rem * 1.8) * dt; // accélère au départ, freine à l'arrivée
        while (left > 0 && c.path.length) {
          const p = c.path[0], du = p.u - c.u, dv = p.v - c.v, d = Math.hypot(du, dv);
          if (d > 0.001) c.face = Math.abs(du) > Math.abs(dv) ? (du > 0 ? 'pu' : 'nu') : (dv > 0 ? 'pv' : 'nv');
          if (d <= left) { c.u = p.u; c.v = p.v; c.path.shift(); left -= d; c.step += d; c.trav += d; }
          else { c.u += du / d * left; c.v += dv / d * left; c.step += left; c.trav += left; left = 0; }
        }
        c.pose = 'walk';
        if (!c.path.length) c.land = rm ? 0 : 0.3;
      } else if (c.goal) { c.pose = c.goal.pose; c.face = c.goal.face; c.u = c.goal.u; c.v = c.goal.v; }
      const e = c.errand;
      if (e && !c.path.length && c.goal) {
        if (e.phase === 0) {
          e.phase = 1;
          if (e.kind === 'handoff') {
            const t = find(e.to); c.carry = false; e.t = 0.9;
            if (t && t !== c) { say(c, '→ ' + t.name, 2.4); const [hx, hy] = head(c); hops.push({ x: hx + 4, y: hy + 8, to: t.id, t: 0, dur: rm ? 0.01 : 0.45, plane: false }); }
            else { shown = plan.done; flash = clock; e.t = 1.2; }
          } else if (e.kind === 'board') {
            shown = plan.done; flash = clock; e.t = 1.3;
            if (plan.total) say(c, `${plan.done}/${plan.total} ✓`, 2.2);
            const [bx, by] = P(0, 3.6, 40); burst(bx + 4, by, ['#57c79a', '#f0d36f', '#5aa9f0', '#ef8fc0'], 12);
          } else e.t = 1.4;
        } else if ((e.t -= dt) <= 0) { c.errand = null; regoal(); }
      }
    }
    // seul : le chef fait le tour de la pièce entre deux fichiers
    const lead = leadCat();
    if (solo && lead && !lead.errand && !lead.path.length && (lead.state === 'type' || lead.state === 'read') && !waitingYou) {
      soloT -= dt;
      if (soloT <= 0) { lead.errand = { kind: soloLab ? 'lab' : 'board', phase: 0, t: 0, to: '' }; soloLab = !soloLab; soloT = 8 + rnd(Math.floor(clock)) * 5; regoal(); }
    }
    if (porter.bt > 0) porter.bt -= dt;
    if (mail) {
      mail.t -= dt;
      if (mail.t <= 0) {
        if (mail.phase === 0) { mail.phase = 1; mail.t = rm ? 0.01 : 1.1; say(porter, mail.text, 4.5); }
        else if (mail.phase === 1) { mail.phase = 2; mail.t = rm ? 0 : 0.9; if (!rm) { const [hx, hy] = head(porter); hops.push({ x: hx + 6, y: hy - 2, to: mail.to, t: 0, dur: 0.9, plane: true }); } }
        else { const t = find(mail.to) ?? leadCat(); if (t) { say(t, '✉', 2.2); t.got = clock; } mail = null; }
      }
    }
    for (const h of hops) {
      h.t += dt / h.dur;
      if (h.t >= 1 && !h.plane) { const t = find(h.to); if (t) { t.got = clock; const [tx, ty] = head(t); burst(tx, ty + 6, [PAPER, '#f0d36f'], 6, 16); } }
    }
    hops = hops.filter(h => h.t < 1);
    for (const p of fx) { p.life -= dt; p.vy += 60 * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    fx = fx.filter(p => p.life > 0);
    const open = (!!mail && mail.phase === 0) || order.some(id => { const c = cats.get(id); return !!c && c.u < 1.6 && c.v > 7.9; });
    doorK = rm ? (open ? 1 : 0) : Math.max(0, Math.min(1, doorK + (open ? dt * 4 : -dt * 2.5)));
  }

  // ---- décor fixe (sol, zones, murs), dessiné une fois par taille dans `bg` ----
  function paintBg(): void {
    cx = bgx;
    bgx.setTransform(1, 0, 0, 1, 0, 0); bgx.clearRect(0, 0, bg.width, bg.height);
    bgx.setTransform(S, 0, 0, S, 0, 0);
    // ombre sous la pièce
    bgx.save(); bgx.shadowColor = 'rgba(20,12,30,.28)'; bgx.shadowBlur = 22 * S; bgx.shadowOffsetY = 8 * S;
    poly([...P(0, 0), ...P(U, 0), ...P(U, V), ...P(0, V)], '#c9ab83'); bgx.restore();
    // parquet en lames décalées
    plane('top', 0, 0, 0, () => {
      const woods = ['#dcc29c', '#d6ba92', '#dfc7a3', '#d3b68d'];
      for (let r = 0; r < V * 2; r++) for (let x = -((r * 19) % 48); x < U * 16; x += 48) {
        rect(Math.max(0, x), r * 8, Math.min(48, U * 16 - Math.max(0, x), x + 48), 8, woods[hashStr(`${r}:${x}`) % woods.length]);
        rect(Math.max(0, x), r * 8 + 7.6, Math.min(48, U * 16 - Math.max(0, x)), 0.4, '#c6a67d');
        if (x > 0) rect(x, r * 8, 0.4, 8, '#c6a67d');
      }
    });
    // zones au sol
    const zone = (u: number, v: number, du: number, dv: number, a: string, b: string, check: boolean): void => plane('top', u, v, 0, () => {
      rrect(0, 0, du * 16, dv * 16, 3, a);
      if (check) for (let i = 0; i < du * 2; i++) for (let j = 0; j < dv * 2; j++) if ((i + j) % 2) rect(i * 8, j * 8, Math.min(8, du * 16 - i * 8), Math.min(8, dv * 16 - j * 8), b);
      if (!check) { cx.strokeStyle = b; cx.lineWidth = 1.2; cx.beginPath(); cx.roundRect(2.5, 2.5, du * 16 - 5, dv * 16 - 5, 2); cx.stroke(); }
    });
    zone(0, 0, 3.1, 2.25, '#ece2d3', '#e2d5c2', true);          // café
    zone(8.85, 0, U - 8.85, 2.35, '#dde2e8', '#d2d8df', true);   // labo
    zone(0.25, 2.1, 2.2, 3.3, '#a9b8cf', '#93a4be', false);      // plan
    zone(11.1, 3.3, 1.85, 6.35, '#8db5a5', '#79a393', false);    // salon
    zone(0.05, 8.1, 0.95, 1.2, '#8f7860', '#7b6550', false);     // paillasson
    // noms des zones, peints au sol
    const word = (u: number, v: number, s: string, c: string): void => plane('top', u, v, 0, () => {
      cx.font = `700 5px ${SANS}`; cx.fillStyle = c; cx.textBaseline = 'middle'; cx.fillText(s.toUpperCase(), 0, 0);
    });
    word(0.55, 5.05, tr('Plan'), 'rgba(52,66,96,.55)');
    word(9.1, 2.05, tr('Tests'), 'rgba(70,80,96,.5)');
    word(0.2, 1.95, tr('Café'), 'rgba(110,86,60,.5)');
    word(11.25, 9.35, tr('Salon'), 'rgba(40,80,66,.55)');
    word(1.15, 9.1, tr('Courrier'), 'rgba(110,86,60,.5)');
    // ombre douce au pied des murs
    plane('top', 0, 0, 0, () => {
      const a = cx.createLinearGradient(0, 0, 0, 12); a.addColorStop(0, 'rgba(60,40,60,.2)'); a.addColorStop(1, 'rgba(60,40,60,0)'); rect(0, 0, U * 16, 12, a);
      const b = cx.createLinearGradient(0, 0, 12, 0); b.addColorStop(0, 'rgba(60,40,60,.16)'); b.addColorStop(1, 'rgba(60,40,60,0)'); rect(0, 0, 12, V * 16, b);
    });
    // murs : celui du fond à droite (fenêtres, café, labo), puis celui de gauche (plan, porte)
    cube(-TH, -TH, 0, U + TH, TH, WALL, '#f1ebe1', '#fbf8f3', '#f1ebe1', '#d9d0c2');
    cube(-TH, 0, 0, TH, V, WALL, '#e6ded1', '#fbf8f3', '#d9d0c2', '#e6ded1');
    plane('fv', 0, 0, WALL, () => {
      const l = cx.createLinearGradient(0, 0, 0, WALL); l.addColorStop(0, 'rgba(255,255,255,.35)'); l.addColorStop(1, 'rgba(255,255,255,0)'); rect(0, 0, U * 16, WALL, l);
      rect(0, WALL - 4, U * 16, 4, '#d8cebe'); rect(0, WALL - 4, U * 16, 0.6, '#e9e2d6');
    });
    plane('fu', 0, V, WALL, () => {
      const l = cx.createLinearGradient(0, 0, 0, WALL); l.addColorStop(0, 'rgba(255,255,255,.22)'); l.addColorStop(1, 'rgba(255,255,255,0)'); rect(0, 0, V * 16, WALL, l);
      rect(0, WALL - 4, V * 16, 4, '#cfc4b3'); rect(0, WALL - 4, V * 16, 0.6, '#e0d7c9');
    });
    // étagère du café, cadre de la porte, affiche
    plane('fv', 0.5, 0, 44, () => {
      rect(0, 0, 38, 2, '#b98f63'); rect(0, 2, 38, 1, '#9c7651');
      [['#e8743b', 3, 5], ['#57c79a', 9, 4], ['#f0d36f', 14, 6], ['#5aa9f0', 22, 5], ['#ef8fc0', 29, 4]].forEach(([c, x, h]) => rrect(Number(x), -Number(h), 4, Number(h), 1, String(c)));
    });
    plane('fu', 0, 9.35, 47, () => { rect(0, 0, 23, 47, '#b49a7c'); rect(1.6, 1.6, 19.8, 45.4, '#3a3142'); });
    plane('fu', 0, 6.75, 50, () => {
      rect(0, 0, 16, 20, '#3a3446'); rect(1.2, 1.2, 13.6, 17.6, '#f6e7d0');
      oval(8, 10, 4.5, 4.5, '#f0a15e'); oval(5, 7, 2.5, 2.5, '#5aa9f0'); rect(3, 13, 10, 2, '#57c79a');
    });
    cx = g;
  }

  // ---- éléments animés du décor ----
  function sky(): [string, string, boolean, number] { // haut, bas, nuit, intensité de la lumière au sol
    const h = hour;
    if (h >= 8 && h < 17.5) return ['#86c3ec', '#d4ecfa', false, 1];
    if ((h >= 17.5 && h < 20) || (h >= 6.5 && h < 8)) return ['#f0a57f', '#fbdcb3', false, 0.7];
    return ['#1d2746', '#3a4870', true, 0];
  }
  function windowsDraw(t: number, rm: boolean): void {
    const [top, bot, night, li] = sky();
    for (const [a, b] of WINS) {
      const w = (b - a) * 16;
      plane('fv', a, 0, 56, () => {
        const gr = cx.createLinearGradient(0, 0, 0, 36); gr.addColorStop(0, top); gr.addColorStop(1, bot); rect(0, 0, w, 36, gr);
        cx.save(); cx.beginPath(); cx.rect(0, 0, w, 36); cx.clip();
        if (night) { for (let i = 0; i < 7; i++) oval(rnd(i * 5 + a) * w, rnd(i * 3 + a * 7) * 20 + 2, 0.4, 0.4, `rgba(255,255,255,${0.5 + 0.4 * Math.sin(t * 2 + i)})`); oval(w * 0.7, 8, 3, 3, '#f3efd6'); }
        else for (let k = 0; k < 3; k++) {
          const x = ((rm ? 0 : t * (1.6 + k * 0.5)) + k * 37 + a * 23) % (w + 30) - 15, y = 7 + k * 7;
          oval(x, y, 7, 2.4, 'rgba(255,255,255,.9)'); oval(x + 3, y - 1.8, 4, 2.2, 'rgba(255,255,255,.9)');
        }
        // toits au loin
        rect(0, 28, w, 8, night ? '#2b3556' : '#9db7c9'); rect(w * 0.15, 24, 7, 4, night ? '#2b3556' : '#9db7c9'); rect(w * 0.6, 22, 9, 6, night ? '#2b3556' : '#9db7c9');
        if (night) { rect(w * 0.62, 24, 1.2, 1.2, '#f0d36f'); rect(w * 0.18, 29, 1.2, 1.2, '#f0d36f'); }
        cx.restore();
        cx.strokeStyle = '#ffffff'; cx.lineWidth = 2; cx.strokeRect(0, 0, w, 36);
        rect(w / 2 - 0.8, 0, 1.6, 36, '#ffffff'); rect(0, 17, w, 1.4, '#ffffff');
        rect(0, 0, w, 1.2, 'rgba(0,0,0,.08)');
      });
      cube(a - 0.08, 0, 18.5, b - a + 0.16, 0.22, 1.6, '#f7f3ec');
      if (li > 0) plane('top', a, 0, 0, () => { // la lumière des fenêtres au sol
        const gr = cx.createLinearGradient(0, 0, 0, 58); gr.addColorStop(0, `rgba(255,244,214,${0.42 * li})`); gr.addColorStop(1, 'rgba(255,244,214,0)');
        cx.beginPath(); cx.moveTo(4, 4); cx.lineTo(w + 4, 4); cx.lineTo(w + 18, 58); cx.lineTo(18, 58); cx.closePath(); cx.fillStyle = gr; cx.fill();
      });
    }
  }
  function clockDraw(): void {
    plane('fv', 5.9, 0, 50, () => {
      oval(0, 0, 5.2, 5.2, '#3a3446'); oval(0, 0, 4.4, 4.4, '#fbfaf6');
      const now = new Date(), m = now.getMinutes(), h = (now.getHours() % 12) + m / 60;
      const hand = (a: number, l: number, c: string, w: number): void => line([0, 0, Math.sin(a) * l, -Math.cos(a) * l], c, w);
      hand((m / 60) * Math.PI * 2, 3.6, '#6a6478', 0.6); hand((h / 12) * Math.PI * 2, 2.5, INK, 0.9); oval(0, 0, 0.6, 0.6, '#e8743b');
    });
  }
  function boardDraw(): void {
    const T = plan.total, D = Math.min(shown, T), w = 44.8, h = 34;
    plane('fu', 0, 5.0, 57, () => {
      rrect(-1.6, -1.6, w + 3.2, h + 3.2, 1.5, '#8d94a3'); rect(0, 0, w, h, '#fcfcf9');
      rect(4, h + 1.6, w - 8, 1.6, '#aeb4c0'); rect(8, h + 0.6, 4, 1, '#e8743b'); rect(13, h + 0.6, 4, 1, '#5aa9f0');
      cx.font = `700 4.4px ${SANS}`; cx.textBaseline = 'middle'; cx.fillStyle = '#3a4560'; cx.fillText(tr('Plan').toUpperCase(), 3, 4.6);
      if (!T) { // pas de plan : des post-it
        [['#f6e27a', 4, 10], ['#f7b7c8', 17, 13], ['#a8d4f5', 30, 9], ['#bfe8c9', 9, 22]].forEach(([c, x, y]) => {
          rect(Number(x), Number(y), 10, 9, String(c)); rect(Number(x) + 2, Number(y) + 3, 6, 0.7, 'rgba(0,0,0,.25)'); rect(Number(x) + 2, Number(y) + 5, 4, 0.7, 'rgba(0,0,0,.25)');
        });
        return;
      }
      const txt = `${D}/${T}`;
      cx.font = `700 4.4px ${MONO}`; cx.fillStyle = D === T ? '#2f9e6e' : '#7a7486'; cx.fillText(txt, w - 3 - cx.measureText(txt).width, 4.6);
      const rows = Math.min(T, 5), start = T <= 5 ? 0 : Math.max(0, Math.min(T - 5, D - 2));
      for (let i = 0; i < rows; i++) {
        const k = start + i, on = k < D, y = 9.5 + i * 4.4, len = 14 + Math.floor(rnd(k + 3) * 20);
        const fresh = on && k === D - 1 && clock - flash < 1.4;
        if (fresh) rect(1.5, y - 0.8, w - 3, 4, `rgba(240,211,111,${(0.7 * (1 - (clock - flash) / 1.4)).toFixed(2)})`);
        rrect(3, y, 2.8, 2.8, 0.6, on ? '#2f9e6e' : '#d3d6dd');
        if (on) line([3.6, y + 1.5, 4.3, y + 2.2, 5.3, y + 0.7], '#ffffff', 0.5);
        rect(8, y + 1, len, 0.9, on ? '#9ac4b0' : '#8d94a3');
      }
      rrect(3, h - 4, w - 6, 1.6, 0.8, '#e3e6ec'); rrect(3, h - 4, Math.max(1.6, (w - 6) * D / T), 1.6, 0.8, '#2f9e6e');
    });
  }
  function ciDraw(t: number, busy: boolean, rm: boolean): void {
    const w = 46, h = 26;
    plane('fv', 9.5, 0, 54, () => {
      rrect(-1.5, -1.5, w + 3, h + 3, 1.5, '#2c303b'); rect(0, 0, w, h, '#161a24');
      cx.font = `700 3.6px ${SANS}`; cx.textBaseline = 'middle'; cx.fillStyle = '#8a93a6'; cx.fillText(tr('Tests').toUpperCase(), 2.5, 3.2);
      const recent = clock - labAt < 12 && labMark;
      if (busy) {
        const k = rm ? 0.6 : (t * 0.45) % 1;
        rrect(2.5, h - 5, w - 5, 2, 1, '#2a3040'); rrect(2.5, h - 5, (w - 5) * k, 2, 1, '#f0b341');
        for (let i = 0; i < 4; i++) { const on = (i + 1) / 5 < k; rect(2.5, 7 + i * 3.2, 1.8, 1.8, on ? '#57c79a' : '#3a4152'); rect(6, 7.4 + i * 3.2, 10 + rnd(i) * 18, 1, on ? '#5e6b84' : '#3a4152'); }
        oval(w - 5, 3.2, 1.1, 1.1, Math.floor(t * 3) % 2 ? '#f0b341' : '#5e4a20');
      } else if (recent) {
        const ok = labMark === 'ok', c = ok ? '#57c79a' : '#e5534b';
        oval(w / 2, h / 2 + 1, 7, 7, ok ? 'rgba(87,199,154,.18)' : 'rgba(229,83,75,.18)');
        if (ok) line([w / 2 - 3.5, h / 2 + 1, w / 2 - 1, h / 2 + 3.5, w / 2 + 4, h / 2 - 2.5], c, 1.6);
        else { line([w / 2 - 3, h / 2 - 2, w / 2 + 3, h / 2 + 4], c, 1.6); line([w / 2 + 3, h / 2 - 2, w / 2 - 3, h / 2 + 4], c, 1.6); }
      } else {
        for (let i = 0; i < 12; i++) rect(4 + (i % 6) * 6.6, 9 + Math.floor(i / 6) * 7, 4.5, 4.5, i % 5 === 3 ? '#2f4a3f' : '#232a38');
      }
      rect(0, 0, w, 0.8, 'rgba(255,255,255,.06)');
    });
  }
  function doorDraw(): void {
    const k = ease(doorK);
    plane('fu', 0, 9.2, 45.4, () => {
      rect(0, 0, 20.4, 45.4, '#2a2333');
      if (k > 0.02) { const gr = cx.createLinearGradient(0, 0, 0, 45); gr.addColorStop(0, 'rgba(255,236,200,.0)'); gr.addColorStop(1, `rgba(255,236,200,${0.35 * k})`); rect(0, 0, 20.4, 45.4, gr); }
    });
    // le battant tourne autour de ses gonds (côté entrée)
    const ang = k * 1.35, du = Math.sin(ang) * 1.27, dv = Math.cos(ang) * 1.27;
    const a = P(0.02, 9.2, 0), b = P(0.02 + du, 9.2 - dv, 0), c = P(0.02 + du, 9.2 - dv, 45), d = P(0.02, 9.2, 45);
    poly([...a, ...b, ...c, ...d], k > 0.5 ? '#9c7a5c' : '#a8845f');
    if (k < 0.5) { const m = P(0.02, 9.2 - dv * 0.16, 22); oval(m[0], m[1], 0.9, 0.9, '#f0d36f'); }
  }

  // ---- mobilier (trié par profondeur) ----
  function screen(d: Desk, c: Cat | undefined, here: boolean, t: number, rm: boolean, i: number): void {
    const w = 18.6, h = 12.2;
    plane('fv', d.u + 0.42, d.v + 0.24, 36.4, () => {
      if (!c) { rect(0, 0, w, h, '#1b1e27'); rect(0, 0, w, 3, 'rgba(255,255,255,.05)'); return; }
      if (!here) { // économiseur d'écran
        rect(0, 0, w, h, '#1d2433');
        const fx2 = 2 + ((t * 5 + i * 7) % (w - 4)), fy = h / 2 + Math.sin(t * 2 + i) * 2.5;
        oval(fx2, fy, 1.6, 1, '#6fd3d0'); tri(fx2 - 1.5, fy, fx2 - 3, fy - 1, fx2 - 3, fy + 1, '#3aa3a0');
        return;
      }
      if (c.state === 'read' || (c.pose === 'sign')) {
        rect(0, 0, w, h, '#eeeae2');
        const o = rm ? 0 : Math.floor(t * 1.2);
        for (let l = 0; l < 5; l++) rect(2, 1.6 + l * 2, 4 + rnd(l + o + i) * 10, 0.8, '#9a93a8');
        rect(1, 1.4 + ((rm ? 0 : Math.floor(t * 0.8)) % 5) * 2, 0.8, 1.2, '#e8743b');
        return;
      }
      rect(0, 0, w, h, '#1f2a3e');
      const o = rm ? 0 : Math.floor(t * 5), tints = ['#9fd0ff', '#f0d36f', '#8fe0b0', '#ef8fc0', '#c3b5ff'];
      for (let l = 0; l < 5; l++) {
        const k = l + o + i * 17, ind = Math.floor(rnd(k) * 3) * 1.6;
        const w1 = 2 + rnd(k + 1) * 5, w2 = 1 + rnd(k + 2) * 5;
        const typing = l === 4 && !rm ? ((t * 5) % 1) * (w1 + w2 + 1) : w1 + w2 + 1;
        rect(1.5 + ind, 1.4 + l * 2, Math.min(w1, typing), 0.8, tints[k % 5]);
        const bw = Math.max(0, Math.min(w2, typing - w1 - 1)); if (bw) rect(2.5 + ind + w1, 1.4 + l * 2, bw, 0.8, tints[(k + 1) % 5]);
      }
      if (Math.floor(t * 3) % 2) rect(w - 2.4, h - 2.2, 0.8, 1.2, '#ffffff');
    });
  }
  function chair(u: number, v: number, col: string): void {
    const [x, y] = P(u, v);
    oval(x, y, 6, 2.6, 'rgba(40,28,50,.18)');
    line([x - 4.5, y, x + 4.5, y], '#3a3f4c', 1); line([x, y - 2, x, y + 2], '#3a3f4c', 1);
    rect(x - 0.7, y - SEAT + 2, 1.4, SEAT - 2, '#5a6070');
    cube(u - 0.3, v - 0.3, SEAT - 2, 0.6, 0.6, 2, col);
  }
  const chairBack = (u: number, v: number, col: string): void => cube(u - 0.3, v + 0.2, SEAT, 0.6, 0.12, 11, col);
  function deskDraw(d: Desk, i: number, t: number, rm: boolean): void {
    const c = [...cats.values()].find(k => k.desk === i);
    const here = !!c && (c.pose === 'sit' || c.pose === 'sign') && !c.path.length && near(c, d.seat);
    shade(d.u, d.v, 2, 0.95, 0.12);
    cube(d.u + 0.08, d.v + 0.08, 0, 0.12, 0.75, 15, '#4a5060'); cube(d.u + 1.8, d.v + 0.08, 0, 0.12, 0.75, 15, '#4a5060');
    cube(d.u + 0.2, d.v + 0.1, 6, 1.6, 0.08, 9, '#dcd6cc');
    cube(d.u, d.v, 15, 2, 0.95, 1.6, '#e9e3d9', '#f6f2eb');
    // écran sur pied
    cube(d.u + 0.92, d.v + 0.2, 16.6, 0.16, 0.1, 9, '#3a3f4c');
    cube(d.u + 0.75, d.v + 0.12, 16.6, 0.5, 0.3, 0.6, '#3a3f4c');
    cube(d.u + 0.36, d.v + 0.12, 23, 1.28, 0.1, 14, '#2c303b');
    screen(d, c, here, t, rm, i);
    // clavier, tasse, papiers
    cube(d.u + 0.62, d.v + 0.5, 16.6, 0.76, 0.24, 0.8, '#d5d9e1', '#eef0f4');
    if (here && c && c.state === 'type' && !rm) { const k = Math.floor(t * 10 + i) % 6, [kx, ky] = P(d.u + 0.68 + k * 0.11, d.v + 0.58, 17.5); oval(kx, ky, 0.8, 0.4, '#9fd0ff'); }
    if (c) {
      cube(d.u + 1.6, d.v + 0.55, 16.6, 0.2, 0.2, 3, i === 0 ? '#e8743b' : '#f5f2ec');
      if (!rm && i === 0 && here) { const [mx, my] = P(d.u + 1.7, d.v + 0.65, 21); const s = (t * 0.8) % 1; oval(mx + Math.sin(t * 3) * 0.6, my - s * 5, 0.8, 1.1, `rgba(255,255,255,${(0.5 * (1 - s)).toFixed(2)})`); }
      if (c.got > 0 && clock - c.got < 6) plane('top', d.u + 0.15, d.v + 0.45, 16.6, () => { rect(0, 0, 7, 5.5, PAPER); rect(1, 1.2, 5, 0.6, '#e8743b'); rect(1, 2.6, 4, 0.5, '#9a93a8'); rect(1, 3.6, 4.5, 0.5, '#9a93a8'); });
    } else {
      cube(d.u + 1.55, d.v + 0.4, 16.6, 0.28, 0.28, 3, '#b9774d'); const [px, py] = P(d.u + 1.69, d.v + 0.54, 21); oval(px, py, 3, 2.4, '#5fa86a'); oval(px + 0.8, py - 1.6, 1.8, 1.6, '#72bd7d');
    }
    if (here && c && (c.state === 'type' || c.state === 'read')) { // lueur de l'écran
      const [gx, gy] = P(d.u + 1, d.v + 0.5, 17);
      const gr = cx.createRadialGradient(gx, gy, 1, gx, gy, 22);
      gr.addColorStop(0, c.state === 'read' ? 'rgba(255,248,225,.28)' : 'rgba(140,200,255,.30)'); gr.addColorStop(1, 'rgba(140,200,255,0)');
      oval(gx, gy, 22, 11, gr);
    }
  }
  function labDraw(t: number, busy: number, rm: boolean): void {
    shade(8.95, 0, 3.75, 1, 0.1);
    cube(9.0, 0.05, 0, 3.6, 0.85, 14, '#d3d8df', undefined, '#dfe3e9', '#bcc2cb');
    plane('fv', 9.0, 0.9, 13, () => { for (let k = 0; k < 4; k++) { rect(k * 14.4 + 1, 1.5, 12.4, 10, 'rgba(255,255,255,.18)'); rect(k * 14.4 + 6, 4, 3, 0.8, '#9aa2ae'); } });
    cube(8.95, 0, 14, 3.7, 0.95, 1.4, '#f4f6f8', '#fbfcfd');
    const cols = ['#57c79a', '#ef8fc0', '#f0b341'];
    cols.forEach((c, i) => {
      const [x, y] = P(9.6 + i * 1.1, 0.45, 15.4);
      oval(x, y - 3, 3, 3, 'rgba(230,236,244,.9)'); rect(x - 1, y - 9, 2, 5, 'rgba(230,236,244,.9)');
      cx.save(); cx.beginPath(); cx.ellipse(x, y - 3, 2.6, 2.6, 0, 0, Math.PI * 2); cx.clip(); rect(x - 3, y - 3.4, 6, 4, c); cx.restore();
      oval(x - 1, y - 4.2, 0.6, 0.6, 'rgba(255,255,255,.8)');
      if (!rm) for (let k = 0; k < (busy ? 3 : 1); k++) { const ph = (t * (busy ? 1.6 : 0.5) + i * 0.37 + k * 0.33) % 1; oval(x + Math.sin(ph * 9 + k) * 0.7, y - 6 - ph * 9, 0.6 * (1 - ph) + 0.2, 0.6 * (1 - ph) + 0.2, c); }
    });
    // banc de test : diodes
    cube(12.05, 0.2, 15.4, 0.45, 0.5, 9, '#3a3f4c');
    plane('fv', 12.05, 0.7, 23, () => { for (let k = 0; k < 3; k++) oval(2 + k * 2.2, 2, 0.6, 0.6, busy && !rm && Math.floor(t * 6 + k) % 2 ? '#57c79a' : k === 0 ? '#2f9e6e' : '#4a5262'); rect(1, 5, 5.5, 0.6, '#5e6676'); });
  }
  function coffeeDraw(t: number, busy: boolean, rm: boolean): void {
    shade(0.25, 0, 2.75, 1, 0.1);
    cube(0.3, 0.05, 0, 2.6, 0.85, 14, '#b98f63', undefined, '#b98f63', '#9c7651');
    plane('fv', 0.3, 0.9, 13, () => { for (let k = 0; k < 3; k++) { rect(k * 13.8 + 1, 1.5, 12, 10, 'rgba(255,255,255,.1)'); rect(k * 13.8 + 5, 3, 4, 0.8, '#e9dcc8'); } });
    cube(0.25, 0, 14, 2.7, 0.95, 1.4, '#efe9df', '#f8f5ef');
    cube(0.55, 0.15, 15.4, 0.62, 0.5, 11, '#3a3f4c', '#4a5060');
    plane('fv', 0.55, 0.65, 25, () => { rect(1.5, 1.5, 6.5, 3, '#1f2430'); rect(2, 2, 3, 2, busy && Math.floor(t * 2) % 2 ? '#57c79a' : '#2f6e55'); rect(3.5, 6, 3, 3.2, '#22262f'); oval(8.4, 2.6, 0.8, 0.8, '#e5534b'); });
    for (let k = 0; k < 3; k++) { const [x, y] = P(1.6 + k * 0.35, 0.5, 15.4); rrect(x - 1.2, y - 3, 2.4, 3, 0.5, ['#f5f2ec', '#e8743b', '#5aa9f0'][k]); }
    if (!rm) { const [x, y] = P(0.85, 0.5, 26.4); for (let k = 0; k < (busy ? 3 : 1); k++) { const s = (t * 0.7 + k / 3) % 1; oval(x + Math.sin(t * 2 + k * 2) * 1.2, y - s * 10, 1 + s, 1.2 + s * 0.8, `rgba(255,255,255,${(0.45 * (1 - s)).toFixed(2)})`); } }
  }
  function plantDraw(u: number, v: number, s: number, i: number, t: number, rm: boolean): void {
    shade(u - 0.25, v - 0.25, 0.5, 0.5, 0.14);
    cube(u - 0.22 * s, v - 0.22 * s, 0, 0.44 * s, 0.44 * s, 9 * s, '#c47f52', '#a86a44');
    const [x, y] = P(u, v, 9 * s), sw = rm ? 0 : Math.sin(t * 1.2 + i * 2) * 0.06;
    cx.save(); cx.translate(x, y); cx.rotate(sw);
    const leaves: [number, number, number, number, string][] = [[-5, -5, 5, 3, '#4f9a5a'], [5, -6, 5, 3, '#4f9a5a'], [0, -9, 5.5, 5, '#5fae69'], [-3, -14, 4, 4, '#6fbf78'], [3, -15, 4, 4.5, '#5fae69'], [0, -19, 3, 3.5, '#7fcb87']];
    for (const [lx, ly, rx, ry, c] of leaves) oval(lx * s, ly * s, rx * s, ry * s, c);
    cx.restore();
  }
  function sofaDraw(part: 0 | 1): void {
    const col = '#d08c5b';
    if (part === 0) {
      shade(11.5, 4.3, 1.5, 3.9, 0.14);
      cube(11.55, 4.55, 0, 1.4, 3.3, 7, col, undefined, '#c27e4f', '#b3713f');
      cube(12.55, 4.55, 7, 0.4, 3.3, 10, col, '#e0a274', '#c27e4f', '#a9693a');
      for (let k = 0; k < 3; k++) cube(11.6, 4.62 + k * 1.06, 7, 0.95, 1.0, 2.2, '#dd9b6b', '#e7ae83');
      cube(11.55, 4.3, 0, 1.4, 0.28, 12.5, col, '#e0a274');
      cube(12.2, 4.7, 9, 0.3, 0.6, 5, '#f0d36f', '#f6e39a');
    } else cube(11.55, 7.85, 0, 1.4, 0.28, 12.5, col, '#e0a274');
  }
  function lampDraw(night: boolean): void {
    const [x, y] = P(12.6, 9.35);
    oval(x, y, 4, 1.8, 'rgba(40,28,50,.2)'); rect(x - 0.6, y - 34, 1.2, 34, '#4a5060');
    const top = y - 34;
    poly([x - 5, top + 6, x + 5, top + 6, x + 3.4, top - 2, x - 3.4, top - 2], night ? '#ffe7a8' : '#f3e3c0');
    if (night) { const gr = cx.createRadialGradient(x, top + 8, 1, x, top + 8, 40); gr.addColorStop(0, 'rgba(255,220,150,.28)'); gr.addColorStop(1, 'rgba(255,220,150,0)'); oval(x, top + 8, 40, 30, gr); }
  }
  function counterDraw(): void {
    shade(0.95, 6.25, 0.8, 1.55, 0.12);
    cube(1.0, 6.3, 0, 0.6, 1.4, 14, '#b98f63', undefined, '#a98058', '#9c7651');
    cube(0.95, 6.25, 14, 0.75, 1.5, 1.4, '#efe9df', '#f8f5ef');
    const [bx, by] = P(1.3, 7.3, 15.4); oval(bx, by, 2, 0.8, '#b08a3a'); cx.beginPath(); cx.arc(bx, by, 1.8, Math.PI, 0); cx.fillStyle = '#f0c44f'; cx.fill(); oval(bx, by - 2, 0.5, 0.5, '#b08a3a');
    plane('top', 1.05, 6.45, 15.4, () => { rect(0, 0, 7, 5, '#f5f2ec'); rect(1, 1, 5, 3, '#e3dccd'); });
  }

  // ---- chats ----
  function catDraw(c: Cat, t: number, rm: boolean): void {
    const [fx0, fy0] = P(c.u, c.v), p = c.pal, isHot = hot(c);
    const pose = c.pose, sit = pose === 'sit', nap = pose === 'nap';
    const walk = pose === 'walk', ph = c.step * 7.5;
    const lift = c.hl * 2.5, bob = walk ? -Math.abs(Math.sin(ph)) * 1.6 : 0;
    const k = c.land > 0 ? Math.sin((1 - c.land / 0.3) * Math.PI) : 0;
    const br = rm ? 0 : Math.sin(t * 2.4 + (c.seed % 50)) * (nap ? 0.05 : 0.018);
    const sx = 1 + k * 0.1 + br * 0.5, sy = 1 - k * 0.13 + br;
    const sway = rm ? 0 : Math.sin(t * (walk ? 6 : 2.2) + (c.seed % 9)) * (walk ? 2.4 : 1.6);
    const blink = !rm && (t * 0.6 + (c.seed % 100) / 37) % 4 < 0.1;
    // ombre, anneau au survol
    if (!sit) oval(fx0, fy0, (nap ? 9.5 : 7.2) - lift * 0.4, (nap ? 3.6 : 3) - lift * 0.15, 'rgba(40,24,50,.24)');
    if (isHot) { cx.beginPath(); cx.ellipse(fx0, fy0 - (sit ? SEAT - 3 : 0), 10.5, 4.8, 0, 0, Math.PI * 2); cx.strokeStyle = p.c; cx.lineWidth = 1.4; cx.stroke(); oval(fx0, fy0 - (sit ? SEAT - 3 : 0), 10.5, 4.8, 'rgba(255,255,255,.18)'); }
    if (sit) chair(c.u, c.v, '#4f5668');
    cx.save();
    cx.translate(fx0, fy0 + bob - lift - (sit ? SEAT : 0));
    const flip = c.face === 'pv' || c.face === 'nu';
    if (flip) cx.scale(-1, 1);
    cx.scale(sx, sy);
    const body = (x: number, y: number, rx: number, ry: number): void => {
      const gr = cx.createRadialGradient(x - rx * 0.3, y - ry * 0.45, 0.5, x, y, Math.max(rx, ry) * 1.15);
      gr.addColorStop(0, p.l); gr.addColorStop(0.55, p.c); gr.addColorStop(1, p.d); oval(x, y, rx, ry, gr);
    };
    if (nap) {
      line([-7.5, -2, -4, 2, 5, 0.6], p.d, 2.4);
      body(0, -4.4, 8.2, 4.6); oval(-1, -2.6, 4.8, 1.8, p.b);
      body(5.2, -6.2, 4.6, 3.9);
      tri(2.4, -8.6, 2.6, -12.2, 5.2, -9.6, p.c); tri(6.2, -9.8, 8.8, -11.8, 8.9, -8.4, p.c);
      line([3.4, -6.4, 4.4, -5.8, 5.4, -6.4], INK, 0.6); line([6.4, -6.4, 7.2, -5.8, 8.1, -6.4], INK, 0.6);
      oval(7.4, -4.8, 0.6, 0.45, PINK);
      cx.restore();
      if (!rm) for (let j = 0; j < 3; j++) {
        const s = (t * 0.45 + j / 3) % 1;
        cx.font = `700 ${(3.4 + s * 2.4).toFixed(1)}px ${SANS}`; cx.fillStyle = `rgba(90,110,160,${(0.85 * (1 - s)).toFixed(2)})`;
        cx.fillText('z', fx0 + 7 + s * 6 + Math.sin(s * 6) * 1.2, fy0 - 10 - s * 12);
      } else { cx.font = `700 5px ${SANS}`; cx.fillStyle = 'rgba(90,110,160,.8)'; cx.fillText('z', fx0 + 9, fy0 - 14); }
      return;
    }
    const back = c.face === 'nu' || c.face === 'nv';
    const l1 = walk ? Math.max(0, Math.sin(ph)) * 1.6 : 0, l2 = walk ? Math.max(0, -Math.sin(ph)) * 1.6 : 0;
    const leg = (x: number, l: number, col: string): void => rrect(x - 1.3, -3.6 - l, 2.6, 3.6, 1.2, col);
    if (sit) {
      const typing = c.state === 'type' && !rm, pw = typing ? Math.sin(t * 22 + c.seed) * 0.9 : 0;
      const tilt = c.state === 'read' && !rm ? Math.sin(t * 0.8 + c.seed) * 0.6 : 0;
      line([-3, -2, -9, 0, -10 + sway * 0.6, -6], p.d, 2.4);
      body(0, -6, 6.2, 5.2);
      line([3.5, -8.5, 7, -11 + pw], p.c, 2.2); line([-2.5, -8.5, 3, -12.5 - pw], p.c, 2.2);
      cx.save(); cx.translate(tilt, 0);
      body(0.6, -14.8, 6.4, 5.7);
      tri(-4.8, -17.8, -4.6, -24, -0.6, -19.6, p.c); tri(2.4, -19.8, 6.2, -23.6, 6.4, -17.4, p.c);
      tri(-4, -18.6, -3.9, -22.4, -1.4, -19.8, p.d); tri(3, -19.8, 5.6, -22.2, 5.6, -18.4, p.d);
      line([-1, -19.4, -1.2, -17], p.d, 0.9); line([1.6, -19.6, 1.6, -17.2], p.d, 0.9);
      cx.restore();
      cx.restore();
      chairBack(c.u, c.v, '#4f5668');
      return;
    }
    if (!back) {
      line([-4, -6, -11, -7, -9.5 + sway, -16], p.d, 2.6);
      leg(-3.4, l1, p.d); leg(-0.4, l2, p.d);
      body(0, -7.6, 6.2, 5.4); oval(1.8, -6.6, 3.1, 3.6, p.b);
      leg(1.8, l2, p.c); leg(4.4, l1, p.c);
      oval(1.9, -3.4, 1.1, 0.6, p.b); oval(4.5, -3.4, 1.1, 0.6, p.b);
      body(1.6, -16.2, 6.6, 5.9);
      tri(-3.4, -19.6, -3.6, -25.8, 1, -21.4, p.c); tri(3.6, -21.4, 7.6, -25.2, 7.8, -18.8, p.c);
      tri(-2.6, -20.2, -2.8, -24, 0, -21.2, PINK); tri(4.4, -21.2, 6.9, -23.8, 7, -19.8, PINK);
      if (c.seed % 3 === 0) { line([0, -21.8, 0.4, -19.6], p.d, 0.8); line([2, -22, 2, -19.8], p.d, 0.8); }
      if (c.seed % 3 === 1) oval(-0.4, -17.4, 2.6, 2.4, p.d);
      oval(3.8, -13.6, 2.6, 1.8, p.b);
      if (blink) { line([-0.6, -16.4, 1.2, -16.4], INK, 0.7); line([3.8, -16.4, 5.6, -16.4], INK, 0.7); }
      else { oval(0.3, -16.4, 1.15, 1.55, INK); oval(4.7, -16.4, 1.15, 1.55, INK); oval(0.7, -17, 0.45, 0.45, '#ffffff'); oval(5.1, -17, 0.45, 0.45, '#ffffff'); }
      tri(3.1, -14.6, 4.5, -14.6, 3.8, -13.7, PINK);
      oval(-1.6, -13.8, 1.4, 0.8, 'rgba(244,163,180,.45)'); oval(7.3, -13.8, 1.2, 0.8, 'rgba(244,163,180,.45)');
      if (c.id && c.id === order[0]) { line([-2.6, -10.6, 1.6, -10, 6, -10.8], '#f0b341', 1.3); oval(1.8, -9.2, 1, 1, '#f0c44f'); }
      if (c === porter) { body(1.2, -21.4, 6.2, 1.9); rrect(-2.6, -25, 7.8, 4.2, 1.6, '#3a4f7a'); rect(-2.6, -22.4, 7.8, 1, '#f0c44f'); }
      if (c.carry) { cx.save(); cx.translate(6.4, -9); cx.rotate(-0.12); rect(-1, -4, 6.4, 7.6, PAPER); rect(0, -2.6, 4.4, 0.6, '#9a93a8'); rect(0, -1, 3.6, 0.6, '#9a93a8'); rect(0, 0.6, 4, 0.6, '#9a93a8'); cx.restore(); oval(6.4, -6.6, 1.4, 1.2, p.c); }
      if (pose === 'plant') {
        rrect(6.6, -11, 5, 4, 1, '#4f8fd0'); line([11.4, -10.4, 14, -12.6], '#4f8fd0', 1);
        if (!rm) for (let j = 0; j < 3; j++) { const s = (t * 1.6 + j / 3) % 1; oval(14.4 + s * 2, -12.4 + s * 9, 0.5, 0.7, 'rgba(120,190,240,.85)'); }
      }
      if (pose === 'sign') {
        const sb = rm ? 0 : Math.sin(t * 3 + c.seed) * 0.8;
        line([7.4, -8, 7.6, -30 + sb], '#9c7651', 1.2);
        oval(7.4, -9, 1.4, 1.2, p.c);
        rrect(1.2, -41 + sb, 13, 11.5, 2, INK); rrect(2.2, -40 + sb, 11, 9.5, 1.5, PAPER);
        cx.save(); if (flip) { cx.translate(7.7, 0); cx.scale(-1, 1); cx.translate(-7.7, 0); }
        cx.font = `800 8px ${SANS}`; cx.fillStyle = '#e8743b'; cx.textBaseline = 'middle'; cx.textAlign = 'center'; cx.fillText('?', 7.7, -34.8 + sb); cx.textAlign = 'start';
        cx.restore();
      }
    } else {
      leg(-2.6, l1, p.d); leg(2.4, l2, p.d);
      body(0, -7.6, 6.2, 5.4);
      body(0.8, -16, 6.4, 5.8);
      tri(-4.6, -19, -4.4, -25.4, -0.4, -20.8, p.c); tri(2.6, -21, 6.6, -25, 6.8, -18.6, p.c);
      tri(-3.8, -19.8, -3.7, -23.6, -1.2, -20.8, p.d); tri(3.2, -20.8, 6, -23.4, 6, -19.6, p.d);
      line([-1.2, -21, -1.4, -18], p.d, 0.9); line([1.6, -21.2, 1.6, -18.2], p.d, 0.9);
      line([-2, -4, -9, -3, -8.4 + sway, -12.6], p.d, 2.6);
      const up = rm ? 0.5 : pose === 'lab' ? Math.max(0, Math.sin(t * 5 + c.seed)) : pose === 'board' ? Math.max(0, Math.sin(t * 7)) : 0;
      if (pose === 'lab' || pose === 'board') { line([4, -11, 6.4, -17 - up * 3], p.c, 2.2); oval(6.5, -17.6 - up * 3, 1.3, 1.3, p.l); }
      if (pose === 'coffee') { line([4.6, -10.4, 6.6, -12.6], p.c, 2); rrect(6, -15.6, 3.2, 3.6, 0.6, '#f5f2ec'); if (!rm) { const s = (t * 0.9) % 1; oval(7.6 + Math.sin(t * 3) * 0.6, -17 - s * 5, 0.8, 1, `rgba(255,255,255,${(0.6 * (1 - s)).toFixed(2)})`); } }
      if (c.carry) { cx.save(); cx.translate(5.4, -12); cx.rotate(0.1); rect(-1, -4, 6.4, 7.6, PAPER); rect(0, -2.6, 4.4, 0.6, '#9a93a8'); rect(0, -1, 3.6, 0.6, '#9a93a8'); cx.restore(); }
    }
    cx.restore();
    // résultat des tests : pastille qui saute au-dessus de la tête
    if (c.mark && c.mt > 0 && pose === 'lab') {
      const ok = c.mark === 'ok', pop = rm ? 1 : ease(Math.min(1, (5 - c.mt) / 0.25)) * (1 + 0.15 * Math.sin(Math.min(1, (5 - c.mt) / 0.25) * Math.PI));
      const mx = fx0 + 1, my = fy0 - 33 - lift - (rm ? 0 : Math.sin(t * 3) * 0.8);
      cx.save(); cx.translate(mx, my); cx.scale(pop, pop);
      oval(0, 0, 4.6, 4.6, ok ? '#2f9e6e' : '#d9534f'); oval(0, 0, 4.6, 4.6, 'rgba(255,255,255,.08)');
      if (ok) line([-2, 0, -0.5, 1.6, 2.3, -1.6], '#ffffff', 1.1); else { line([-1.6, -1.6, 1.6, 1.6], '#ffffff', 1.1); line([1.6, -1.6, -1.6, 1.6], '#ffffff', 1.1); }
      cx.restore();
    }
  }

  // ---- image ----
  function draw(t: number): void {
    const rm = reduced();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    if (fill) cam();
    g.setTransform(K / S, 0, 0, K / S, TX, TY);
    g.drawImage(bg, 0, 0);
    g.setTransform(K, 0, 0, K, TX, TY);
    cx = g;
    const all = order.map(id => cats.get(id)).filter((c): c is Cat => !!c);
    const at = (pose: Pose): number => all.filter(c => c.pose === pose).length;
    const night = sky()[2];
    windowsDraw(t, rm); clockDraw(); boardDraw(); ciDraw(t, at('lab') > 0, rm); doorDraw();
    // par profondeur : u + v croissant
    const items: { k: number; f: () => void }[] = [];
    items.push({ k: 2.0, f: () => coffeeDraw(t, at('coffee') > 0, rm) });
    items.push({ k: 11.5, f: () => labDraw(t, at('lab'), rm) });
    desks.forEach((d, i) => {
      items.push({ k: d.u + d.v + 1.45, f: () => deskDraw(d, i, t, rm) });
      const c = all.find(k => k.desk === i);
      if (!(c && c.pose === 'sit' && !c.path.length)) items.push({ k: d.u + d.v + 2.05, f: () => { chair(d.seat.u, d.v + 1.08, '#4f5668'); chairBack(d.seat.u, d.v + 1.08, '#4f5668'); } });
    });
    PLANTS.forEach(([u, v, s], i) => items.push({ k: u + v, f: () => plantDraw(u, v, s, i, t, rm) }));
    items.push({ k: 16.1, f: () => sofaDraw(0) }, { k: 20.1, f: () => sofaDraw(1) }, { k: 21.95, f: () => lampDraw(night) });
    items.push({ k: PORTER.u + PORTER.v, f: () => { porter.face = mail && mail.phase === 0 ? 'pv' : 'pu'; porter.carry = !!mail && mail.phase === 1; catDraw(porter, t, rm); } });
    items.push({ k: 8.4, f: counterDraw });
    for (const c of all) items.push({ k: c.u + c.v + (c.pose === 'nap' ? 0.01 : 0.02), f: () => catDraw(c, t, rm) });
    // chat choisi (plein écran) : un anneau au sol, sous lui
    const pick = opts.selected?.() ?? '', pc = pick ? cats.get(pick) : undefined;
    if (pc) items.push({ k: pc.u + pc.v - 0.3, f: () => {
      const [px, py] = P(pc.u, pc.v), k = rm ? 0 : Math.sin(t * 4) * 0.8;
      cx.beginPath(); cx.ellipse(px, py + 1, 11 + k, 5.5 + k / 2, 0, 0, Math.PI * 2);
      cx.fillStyle = 'rgba(255,255,255,.22)'; cx.fill(); cx.strokeStyle = pc.pal.l; cx.lineWidth = 1.4; cx.stroke();
    } });
    items.sort((a, z) => a.k - z.k).forEach(it => it.f());
    // repères au-dessus des objets cliquables et du chat choisi
    for (const k of Object.keys(spots) as OfficeSpot[]) {
      const [sx, sy, , sh] = SPOTS[k], on = spot === k, y = sy - sh - 3 + (rm ? 0 : Math.sin(t * 3 + sx) * 1.2);
      tri(sx - 3, y - 4, sx + 3, y - 4, sx, y, on ? '#ffffff' : 'rgba(255,255,255,.72)');
      line([sx - 3, y - 4, sx + 3, y - 4, sx, y, sx - 3, y - 4], on ? '#e8743b' : 'rgba(42,36,51,.5)', on ? 1 : 0.6);
    }
    if (pc) { const [hx, hy] = head(pc), y = hy - 9 + (rm ? 0 : Math.sin(t * 5) * 1.5); tri(hx - 3.5, y - 5, hx + 3.5, y - 5, hx, y, pc.pal.l); line([hx - 3.5, y - 5, hx + 3.5, y - 5, hx, y, hx - 3.5, y - 5], INK, 0.7); }
    // courrier : enveloppe de la porte au portier, puis avion en papier vers le destinataire
    if (mail && mail.phase === 0) {
      const k = ease(1 - Math.max(0, mail.t) / 0.8), [ax, ay] = P(0.3, 8.7, 16), [bx, by] = head(porter);
      const ex = ax + (bx + 6 - ax) * k, ey = ay + (by + 10 - ay) * k - Math.sin(k * Math.PI) * 10;
      rect(ex - 3.5, ey - 2.4, 7, 4.8, PAPER); tri(ex - 3.5, ey - 2.4, ex + 3.5, ey - 2.4, ex, ey + 0.6, '#e8d9bf'); oval(ex, ey + 0.2, 0.8, 0.8, '#e5534b');
    }
    for (const h of hops) {
      const tc = find(h.to) ?? leadCat(); if (!tc) continue;
      const [tx, ty] = head(tc), k = ease(h.t), arc = h.plane ? 30 : 12;
      const px = h.x + (tx - h.x) * k, py = h.y + (ty - h.y) * k - Math.sin(k * Math.PI) * arc;
      if (h.plane) {
        if (!rm) for (let j = 1; j < 6; j++) { const kk = ease(Math.max(0, h.t - j * 0.04)); oval(h.x + (tx - h.x) * kk, h.y + (ty - h.y) * kk - Math.sin(kk * Math.PI) * arc, 0.6, 0.6, `rgba(255,255,255,${(0.6 - j * 0.1).toFixed(2)})`); }
        const k2 = ease(Math.min(1, h.t + 0.02)), ang = Math.atan2((h.y + (ty - h.y) * k2 - Math.sin(k2 * Math.PI) * arc) - py, (h.x + (tx - h.x) * k2) - px);
        cx.save(); cx.translate(px, py); cx.rotate(ang);
        tri(5, 0, -4, -3.4, -2, 0, '#ffffff'); tri(5, 0, -4, 2.6, -2, 0, '#dcd8e6'); line([5, 0, -2, 0], '#b8b2c8', 0.4);
        cx.restore();
      } else { cx.save(); cx.translate(px, py); cx.rotate(k * Math.PI * 2 * 0.25); rect(-2.8, -3.4, 5.6, 6.8, PAPER); rect(-1.8, -2, 3.6, 0.6, '#e8743b'); rect(-1.8, -0.6, 3, 0.5, '#9a93a8'); cx.restore(); }
    }
    for (const p of fx) { cx.globalAlpha = Math.max(0, p.life / p.max); rect(p.x - p.r, p.y - p.r * 0.6, p.r * 2, p.r * 1.2, p.c); }
    cx.globalAlpha = 1;
    texts(all);
  }

  /** Bulles puis noms, à la résolution de l'écran ; chaque boîte évite celles déjà posées. */
  function texts(all: Cat[]): void {
    g.setTransform(1, 0, 0, 1, 0, 0);
    const u = dpr, css = K / dpr, cap = fill ? 14 : 12.5;
    const fs = Math.round(Math.max(10, Math.min(cap, 4.6 * css)) * dpr), fb = Math.round(Math.max(10, Math.min(cap, 4.8 * css)) * dpr);
    const placed: Box[] = [];
    const hits = (r: Box): boolean => r.x < 2 || r.x + r.w > cv.width - 2 || r.y < 2 || r.y + r.h > cv.height - 2 || placed.some(q => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y);
    const clampX = (x: number, w: number): number => Math.round(Math.max(3, Math.min(cv.width - w - 3, x)));
    // bulles, au-dessus des têtes
    const list = [...all, porter].filter(c => c.bubble && c.bt > 0).sort((a, z) => (z.u + z.v) - (a.u + a.v));
    g.font = `600 ${fb}px ${MONO}`;
    const drawn: (() => void)[] = [];
    for (const c of list) {
      let text = c.bubble; const max = Math.min(cv.width * 0.46, fill ? 460 * u : Infinity);
      if (g.measureText(text).width > max) { while (text.length > 2 && g.measureText(text + '…').width > max) text = text.slice(0, -1); text += '…'; }
      const w = Math.ceil(g.measureText(text).width) + 14 * u, h = fb + 10 * u;
      const [hx, hy] = head(c), ax = hx * K + TX, top = (hy - (c.pose === 'sign' ? 20 : 3) - c.hl * 2.5) * K + TY;
      const bx = clampX(ax - w / 2, w);
      let by = Math.round(top - h - 7 * u);
      for (let guard = 0; guard < 8; guard++) {
        const hit = placed.find(r => bx < r.x + r.w && bx + w > r.x && by < r.y + r.h && by + h > r.y);
        if (!hit) break; by = hit.y - h - 4 * u;
      }
      by = Math.max(3, by);
      placed.push({ x: bx, y: by, w, h: h + 6 * u });
      const pop = reduced() ? 1 : ease(Math.min(1, (c.b0 - c.bt) / 0.2)), a = Math.min(1, c.bt / 0.4) * pop;
      drawn.push(() => {
        g.save(); g.globalAlpha = a;
        g.translate(bx + w / 2, by + h); g.scale(0.9 + 0.1 * pop, 0.9 + 0.1 * pop); g.translate(-(bx + w / 2), -(by + h));
        g.shadowColor = 'rgba(30,20,40,.22)'; g.shadowBlur = 8 * u; g.shadowOffsetY = 2 * u;
        g.beginPath(); g.roundRect(bx, by, w, h, 6 * u); g.fillStyle = PAPER; g.fill();
        g.shadowColor = 'transparent';
        const tx = Math.round(Math.max(bx + 8 * u, Math.min(bx + w - 8 * u, ax)));
        g.beginPath(); g.moveTo(tx - 4 * u, by + h - 0.5); g.lineTo(tx + 4 * u, by + h - 0.5); g.lineTo(Math.max(bx + 4 * u, Math.min(bx + w - 4 * u, ax)), by + h + 5 * u); g.closePath(); g.fill();
        g.fillStyle = INK; g.textBaseline = 'middle'; g.fillText(text, bx + 7 * u, by + h / 2 + 0.5 * u);
        g.restore();
      });
    }
    // noms sous les pattes ; au-dessus de la tête s'il n'y a pas la place ; sinon caché (sauf survol ou focus)
    g.font = `600 ${fs}px ${SANS}`;
    const who = [...all].sort((a, z) => (hot(z) ? 1 : 0) - (hot(a) ? 1 : 0) || (z.u + z.v) - (a.u + a.v));
    who.push(porter);
    for (const c of who) {
      const h = fs + 6 * u, dot = c === porter ? 0 : h * 0.42, w = Math.ceil(g.measureText(c.name).width) + 12 * u + dot;
      const [fx0, fy0] = P(c.u, c.v), [, hy] = head(c), ax = fx0 * K + TX;
      const foot = (fy0 + (c.pose === 'nap' ? 3 : 4)) * K + TY;
      const tries = [foot, foot + h + 3 * u, (hy - 4) * K + TY - h, foot - (c.pose === 'sit' ? SEAT * K : 0)];
      let at: Box | null = null;
      for (const y of tries) { const r = { x: clampX(ax - w / 2, w), y: Math.round(y), w, h }; if (!hits(r)) { at = r; break; } }
      if (!at && hot(c)) at = { x: clampX(ax - w / 2, w), y: Math.round(foot), w, h };
      if (!at) continue;
      placed.push(at);
      const on = hot(c), r = at;
      g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, r.h / 2);
      g.fillStyle = on ? c.pal.l : 'rgba(30,26,40,.78)'; g.fill();
      if (on) { g.strokeStyle = INK; g.lineWidth = 1.5 * u; g.stroke(); }
      if (dot) { g.beginPath(); g.arc(r.x + 6 * u + dot / 2, r.y + r.h / 2, dot / 2.6, 0, Math.PI * 2); g.fillStyle = DOT[c.state]; g.fill(); }
      g.fillStyle = on ? INK : '#ffffff'; g.textBaseline = 'middle'; g.fillText(c.name, r.x + 6 * u + dot, r.y + r.h / 2 + 0.5 * u);
    }
    // étiquette de l'objet survolé
    if (spot && spots[spot]) {
      const [sx, sy, , sh] = SPOTS[spot], name = tr(spots[spot] ?? ''), h = fs + 8 * u, w = Math.ceil(g.measureText(name).width) + 16 * u;
      const x = clampX(sx * K + TX - w / 2, w), y = Math.max(3, Math.round((sy - sh - 9) * K + TY - h));
      g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fillStyle = PAPER; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.5 * u; g.stroke();
      g.fillStyle = INK; g.textBaseline = 'middle'; g.fillText(name, x + 8 * u, y + h / 2 + 0.5 * u);
    }
    for (const f of drawn) f();
  }

  // ---- taille : toute la largeur disponible, à la résolution de l'écran ----
  function fit(): void {
    if (fill) {
      // plein écran : le canvas prend tout l'hôte ; le décor est gardé à une résolution qui tient le zoom
      const cw = Math.max(1, host.clientWidth), ch = Math.max(1, host.clientHeight);
      dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      const dw = Math.round(cw * dpr), dh = Math.round(ch * dpr);
      if (cv.width !== dw || cv.height !== dh) { cv.width = dw; cv.height = dh; }
      cv.style.width = `${cw}px`; cv.style.height = `${ch}px`;
      cam();
      const bs = Math.max(1, Math.min(S0 * 2, 3600 / W));
      if (!painted || Math.abs(bs - S) > 0.01) { S = bs; bg.width = Math.round(W * S); bg.height = Math.round(H * S); paintBg(); painted = true; }
      draw(clock);
      return;
    }
    const cs = getComputedStyle(box);
    const avail = Math.max(1, box.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0'));
    // en grand, la pièce tient dans la hauteur de la fenêtre (le journal suit dessous)
    const css = Math.min(avail, 1200, Math.max(320, window.innerHeight * 0.64) * W / H);
    dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const dw = Math.max(W, Math.round(css * dpr)), dh = Math.round(dw * H / W);
    if (!painted || cv.width !== dw || cv.height !== dh) { cv.width = dw; cv.height = dh; bg.width = dw; bg.height = dh; S = dw / W; K = S; paintBg(); painted = true; }
    cv.style.width = `${css}px`; cv.style.height = `${(css * H) / W}px`;
    draw(clock);
  }

  // ---- pointeur et clavier ----
  function hitAt(ev: MouseEvent): string {
    const r = cv.getBoundingClientRect(); if (!r.width) return '';
    const lx = ((ev.clientX - r.left) * (cv.width / r.width) - TX) / K, ly = ((ev.clientY - r.top) * (cv.height / r.height) - TY) / K;
    let best = '', bk = -1;
    for (const id of order) {
      const c = cats.get(id); if (!c) continue;
      const x = X(c.u, c.v), y = Y(c.u, c.v) - (c.pose === 'sit' ? SEAT : 0);
      const top = c.pose === 'nap' ? y - 12 : c.pose === 'sign' ? y - 42 : y - 27;
      if (lx >= x - 10 && lx <= x + 10 && ly >= top && ly <= y + 5 && c.u + c.v > bk) { best = id; bk = c.u + c.v; }
    }
    if (best) return best;
    for (const k of Object.keys(spots) as OfficeSpot[]) { const [sx, sy, hw, hh] = SPOTS[k]; if (Math.abs(lx - sx) <= hw && Math.abs(ly - sy) <= hh) return `spot:${k}`; }
    return '';
  }
  const asSpot = (h: string): OfficeSpot | '' => h.startsWith('spot:') ? h.slice(5) as OfficeSpot : '';
  const onMove = (ev: MouseEvent): void => {
    const raw = drag?.moved ? '' : hitAt(ev), sp = asSpot(raw), h = sp ? '' : raw;
    if (h !== hover || sp !== spot) { hover = h; spot = sp; cv.classList.toggle('of-on', !!raw); if (reduced()) draw(clock); }
  };
  const onLeave = (): void => { if (hover || spot) { hover = ''; spot = ''; cv.classList.remove('of-on'); if (reduced()) draw(clock); } };
  const onClick = (ev: MouseEvent): void => {
    if (dragged) { dragged = false; return; } // fin d'un glisser de caméra, pas un clic
    const raw = hitAt(ev), sp = asSpot(raw);
    if (sp) opts.onSpot?.(sp); else if (onPick && (raw || fill)) onPick(raw); // en plein écran, un clic dans le vide désélectionne
  };
  // ---- caméra (plein écran) : molette = zoom sous le pointeur, glisser = déplacement, double-clic = recadrer ----
  const zoomAt = (z: number, sx: number, sy: number): void => {
    const [fx, fy, fw, fh] = free(), lx = (sx - TX) / K, ly = (sy - TY) / K;
    zoom = zoomTo = Math.max(1, Math.min(ZMAX, z)); const k = S0 * zoom;
    camX = lx - (sx - fx - fw / 2) / k; camY = ly - (sy - fy - fh / 2) / k; cam(); if (reduced()) draw(clock);
  };
  const onWheel = (ev: WheelEvent): void => {
    ev.preventDefault(); follow = '';
    const r = cv.getBoundingClientRect();
    zoomAt(zoom * Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.012 : 0.0022)), (ev.clientX - r.left) * dpr, (ev.clientY - r.top) * dpr);
  };
  const onDown = (ev: PointerEvent): void => { if (ev.button === 0) { drag = { x: ev.clientX, y: ev.clientY, cx: camX, cy: camY, moved: false }; dragged = false; } };
  const onDrag = (ev: PointerEvent): void => {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) { drag.moved = true; follow = ''; cv.classList.add('of-drag'); try { cv.setPointerCapture(ev.pointerId); } catch { /* pointeur déjà relâché */ } }
    camX = drag.cx - dx * dpr / K; camY = drag.cy - dy * dpr / K; cam(); if (reduced()) draw(clock);
  };
  const onUp = (): void => { if (drag?.moved) dragged = true; drag = null; cv.classList.remove('of-drag'); };
  const onDbl = (ev: MouseEvent): void => { const h = hitAt(ev); if (h && !asSpot(h)) { follow = h; zoomTo = Math.max(zoom, 2); } else if (!h) { follow = ''; zoomTo = 1; } };
  if (fill) {
    cv.addEventListener('wheel', onWheel, { passive: false }); cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onDrag);
    cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp); cv.addEventListener('dblclick', onDbl);
    opts.api?.({
      zoom: by => { follow = ''; zoomTo = Math.max(1, Math.min(ZMAX, zoomTo * by)); if (reduced()) { zoom = zoomTo; draw(clock); } },
      reset: () => { follow = ''; zoomTo = 1; if (reduced()) { zoom = 1; draw(clock); } },
      follow: (id, close) => { follow = id; if (id && close) zoomTo = Math.max(zoomTo, 2); if (reduced()) { zoom = zoomTo; const c = cats.get(id); if (c && zoom > 1) { camX = X(c.u, c.v); camY = Y(c.u, c.v) - 12; } draw(clock); } },
    });
  }
  const announce = (): void => { const c = cats.get(order[focus]); if (c) sr.textContent = `${c.name}${c.role ? ' (' + c.role + ')' : ''} : ${sentence(c)}`; };
  const onKey = (ev: KeyboardEvent): void => {
    if (!order.length) return;
    if (focus >= order.length) focus = order.length - 1;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') focus = (focus + 1) % order.length;
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') focus = (focus - 1 + order.length) % order.length;
    else if ((ev.key === 'Enter' || ev.key === ' ') && order[focus]) { onPick?.(order[focus]); ev.preventDefault(); return; }
    else return;
    ev.preventDefault(); announce(); if (reduced()) draw(clock);
  };
  const onFocus = (): void => { if (focus < 0) { focus = 0; announce(); } };
  const onBlur = (): void => { focus = -1; if (reduced()) draw(clock); };
  cv.addEventListener('mousemove', onMove); cv.addEventListener('mouseleave', onLeave); cv.addEventListener('click', onClick);
  cv.addEventListener('keydown', onKey); cv.addEventListener('focus', onFocus); cv.addEventListener('blur', onBlur);

  // ---- boucle : ~30 images/s, ou une par seconde en mouvement réduit ; arrêtée quand on ne voit pas la scène ----
  function frame(now: number): void {
    raf = 0; timer = 0;
    if (!alive) return;
    if (!visible || document.hidden) { last = 0; return; }
    const rm = reduced();
    const dt = last ? Math.min(rm ? 1.2 : 0.1, (now - last) / 1000) : 0;
    if (!rm && last && now - last < 30) { raf = requestAnimationFrame(frame); return; }
    last = now; clock += dt; readAcc += dt;
    if (rm || readAcc >= 0.2) { readAcc = 0; read(); }
    update(dt);
    if (fill && !rm) {
      // la caméra glisse vers son zoom, et suit le chat choisi dès qu'on est assez près
      if (Math.abs(zoomTo - zoom) > 0.001) zoom += (zoomTo - zoom) * Math.min(1, dt * 7);
      const fc = follow && !drag ? cats.get(follow) : undefined;
      if (fc && zoom > 1.05) { const k = Math.min(1, dt * 4); camX += (X(fc.u, fc.v) - camX) * k; camY += (Y(fc.u, fc.v) - 12 - camY) * k; }
    }
    draw(clock);
    if (pending && pending !== label && now - labelAt >= 2000) { label = pending; labelAt = now; cv.setAttribute('aria-label', label); }
    schedule();
  }
  function schedule(): void {
    if (!alive || raf || timer) return;
    if (reduced()) timer = window.setTimeout(() => frame(performance.now()), 1000);
    else raf = requestAnimationFrame(frame);
  }
  const wake = (): void => { if (!document.hidden && visible) schedule(); };
  document.addEventListener('visibilitychange', wake);
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => { visible = es.some(e => e.isIntersecting); wake(); }) : null;
  io?.observe(host);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fit()) : null;
  ro?.observe(host);
  read(); fit();
  schedule();

  return () => {
    alive = false;
    if (raf) cancelAnimationFrame(raf);
    if (timer) clearTimeout(timer);
    ro?.disconnect(); io?.disconnect();
    document.removeEventListener('visibilitychange', wake);
    cv.removeEventListener('mousemove', onMove); cv.removeEventListener('mouseleave', onLeave); cv.removeEventListener('click', onClick);
    cv.removeEventListener('wheel', onWheel); cv.removeEventListener('pointerdown', onDown); cv.removeEventListener('pointermove', onDrag);
    cv.removeEventListener('pointerup', onUp); cv.removeEventListener('pointercancel', onUp); cv.removeEventListener('dblclick', onDbl);
    cv.removeEventListener('keydown', onKey); cv.removeEventListener('focus', onFocus); cv.removeEventListener('blur', onBlur);
    box.remove();
  };
}
