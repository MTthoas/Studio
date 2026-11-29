// Le Bureau : un open-space 2D vu de dessus, en pixel art, où les agents d'un fil (des chats) travaillent.
// Monde à part : couleurs fixes, indépendantes du thème ; seul le cadre (.of-*, css/office.css) suit l'app.
// La scène logique fait 384×224 : elle est dessinée à 1:1 dans un tampon puis agrandie d'un facteur entier
// (pixels nets) ; noms et bulles sont écrits par-dessus, à la résolution de l'écran.
// mount(host, get, onPick) lit get() toutes les ~300 ms et anime les transitions : chaque état a sa place
// (type/read → bureau, test → labo, handoff → feuille portée au bureau de `to`, wait → panneau « ? »,
// idle → café ou plante, done → canapé). Mouvement réduit (préférence système ou data-motion="off") :
// téléportation, pas de nuages, une image par seconde. Pause quand la scène est cachée.
import { t as tr } from '../../ui/i18n.ts';

export interface OfficeAgent { id: string; name: string; role: string; color: string; state: 'type' | 'read' | 'test' | 'handoff' | 'wait' | 'idle' | 'done'; file?: string; to?: string; text?: string }
export interface OfficeState { lead: OfficeAgent; subs: OfficeAgent[]; plan: { done: number; total: number }; waitingYou: boolean; porter: { text: string; to?: string } | null }

const W = 384, H = 224;
const CORR = 166; // allée verticale entre les bureaux (à gauche) et la pièce commune (à droite)
const SPEED = 44; // px logiques par seconde
type St = OfficeAgent['state'];
type Pt = { x: number; y: number };
type Face = 'up' | 'down' | 'left' | 'right';
type Pose = 'walk' | 'sit' | 'stand' | 'nap' | 'sign' | 'yarn' | 'lab' | 'coffee' | 'plant' | 'board';
interface Goal { key: string; x: number; y: number; pose: Pose; face: Face }
interface Pal { c: string; d: string; l: string }
interface Desk { x: number; y: number; w: number; seat: Pt }
interface Errand { kind: 'handoff' | 'board' | 'lab'; phase: 0 | 1; t: number; to: string }
interface Cat {
  id: string; name: string; role: string; color: string; pal: Pal; seed: number;
  x: number; y: number; path: Pt[]; face: Face; pose: Pose; goal: Goal | null; step: number;
  state: St; file: string; text: string; to: string; desk: number;
  bubble: string; bt: number; mark: '' | 'ok' | 'ko'; mt: number; got: number; carry: boolean; errand: Errand | null;
}
interface Mail { phase: 0 | 1 | 2; t: number; text: string; to: string }

const BOARD: Pt = { x: 205, y: 58 };
const COFFEE: Pt[] = [{ x: 256, y: 68 }, { x: 274, y: 70 }];
const LAB: Pt[] = [{ x: 310, y: 94 }, { x: 328, y: 94 }, { x: 346, y: 94 }];
const SOFA: Pt[] = [{ x: 312, y: 186 }, { x: 327, y: 186 }, { x: 341, y: 186 }];
const PLANT: Pt = { x: 352, y: 130 };
const YARN: Pt = { x: 184, y: 194 };
const DOOR: Pt = { x: 207, y: 228 };
const PORTER: Pt = { x: 238, y: 199 };
const PLANTS: Pt[] = [{ x: 366, y: 112 }, { x: 282, y: 194 }, { x: 150, y: 198 }];
const WINDOWS = [14, 60, 106];
const SPARE = ['#f0a15e', '#7fd0a8', '#ef8fc0', '#6fd3d0', '#b9a3f0', '#f0d36f', '#8fb8f0', '#e88a7a'];
const INK = '#231d2c', PAPER = '#fffdf8', PINK = '#f2a7b5';

const GLYPH: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001111',
  '/': '001001010100100', '?': '111001011000010', '!': '010010010000010', 'z': '000111010100111',
};

const hashStr = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const rnd = (n: number): number => ((Math.imul(n + 0x9e37, 2654435761) >>> 0) % 1000) / 1000;
const near = (a: Pt, b: Pt): boolean => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
const slot = (list: Pt[], i: number): Pt => { const p = list[i % list.length]; return { x: p.x, y: p.y + 12 * Math.floor(i / list.length) }; };
const tpl = (key: string, ...v: string[]): string => tr(key).replace(/\{(\d)\}/g, (_, i: string) => v[Number(i)] ?? '');
const short = (f: string): string => f.split('/').filter(Boolean).slice(-2).join('/') || f;

/** Bureaux en rangées : 2×2 jusqu'à 4 chats, 3×2 jusqu'à 6, 3×3 jusqu'à 9. */
function layout(n: number): Desk[] {
  const cols = n <= 4 ? 2 : 3, rows = n <= 6 ? 2 : 3, w = cols === 2 ? 46 : 40;
  const xs = cols === 2 ? [14, 90] : [8, 58, 108], ys = rows === 2 ? [72, 140] : [60, 106, 152], sy = rows === 2 ? 27 : 25;
  const out: Desk[] = [];
  for (const y of ys) for (const x of xs) out.push({ x, y, w, seat: { x: x + (w >> 1), y: y + sy } });
  return out;
}

/** Chemin en L par l'allée : les bureaux ne se traversent pas, la paillasse du labo non plus. */
function route(from: Pt, to: Pt): Pt[] {
  if (near(from, to)) return [];
  const pts: Pt[] = [];
  if (Math.abs(from.y - to.y) < 2) pts.push({ x: to.x, y: from.y });
  else if (from.x < CORR || to.x < CORR) pts.push({ x: CORR, y: from.y }, { x: CORR, y: to.y });
  else pts.push(from.y > to.y ? { x: to.x, y: from.y } : { x: from.x, y: to.y });
  pts.push({ x: to.x, y: to.y });
  return pts.filter((p, i) => !near(p, i ? pts[i - 1] : from));
}

export function mount(host: HTMLElement, get: () => OfficeState, onPick?: (id: string) => void): () => void {
  const box = document.createElement('div'); box.className = 'of-box';
  const cv = document.createElement('canvas'); cv.className = 'of-cv';
  cv.width = W; cv.height = H; cv.tabIndex = 0; cv.setAttribute('role', 'img');
  cv.setAttribute('data-no-i18n', ''); // libellé déjà traduit ici, phrase par phrase
  cv.setAttribute('aria-label', tr('Bureau des agents'));
  const sr = document.createElement('span'); sr.className = 'of-sr'; sr.setAttribute('aria-live', 'polite');
  box.append(cv, sr); host.append(box);
  const g = cv.getContext('2d');
  const buf = document.createElement('canvas'); buf.width = W; buf.height = H;
  const b = buf.getContext('2d');
  const bg = document.createElement('canvas'); bg.width = W; bg.height = H;
  if (!g || !b) { box.remove(); return () => {}; }

  const R = (x: number, y: number, w: number, h: number, c: string): void => { b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
  const glyphs = (s: string, x: number, y: number, c: string): void => {
    let cx = Math.round(x);
    for (const ch of s) {
      const gl = GLYPH[ch];
      if (gl) for (let i = 0; i < 15; i++) if (gl[i] === '1') R(cx + (i % 3), y + Math.floor(i / 3), 1, 1, c);
      cx += 4;
    }
  };
  const tick = (x: number, y: number, c: string): void => { R(x, y + 2, 1, 1, c); R(x + 1, y + 3, 1, 1, c); R(x + 2, y + 2, 1, 1, c); R(x + 3, y + 1, 1, 1, c); R(x + 4, y, 1, 1, c); };
  const cross = (x: number, y: number, c: string): void => { for (let i = 0; i < 4; i++) { R(x + i, y + i, 1, 1, c); R(x + 3 - i, y + i, 1, 1, c); } };

  // ---- couleurs des chats (n'importe quelle couleur CSS ; var(--x) lue sur l'hôte ; sinon une teinte stable) ----
  const pals = new Map<string, Pal>();
  function rgbOf(color: string, seed: number): [number, number, number] {
    let s = color.trim();
    const v = s.match(/^var\((--[\w-]+)/);
    if (v) s = getComputedStyle(host).getPropertyValue(v[1]).trim();
    b!.fillStyle = '#010203'; b!.fillStyle = s || '#010203';
    let hex = String(b!.fillStyle);
    if (hex === '#010203' || !/^#[0-9a-f]{6}$/i.test(hex)) hex = SPARE[seed % SPARE.length];
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  const mix = (c: [number, number, number], to: [number, number, number], k: number): string =>
    `rgb(${c.map((v, i) => Math.round(v + (to[i] - v) * k)).join(',')})`;
  function palOf(color: string, seed: number): Pal {
    const key = color + '|' + seed;
    let p = pals.get(key);
    if (!p) { const c = rgbOf(color, seed); p = { c: mix(c, c, 0), d: mix(c, [40, 22, 48], 0.42), l: mix(c, [255, 255, 255], 0.38) }; pals.set(key, p); }
    return p;
  }
  const porter: Cat = {
    id: '', name: tr('Portier'), role: '', color: '#c9b48a', pal: { c: '#c9b48a', d: '#8a744a', l: '#e6d8b8' }, seed: 7,
    x: PORTER.x, y: PORTER.y, path: [], face: 'down', pose: 'stand', goal: null, step: 0, state: 'idle', file: '', text: '', to: '',
    desk: -1, bubble: '', bt: 0, mark: '', mt: 0, got: 0, carry: false, errand: null,
  };

  // ---- état de la scène ----
  const cats = new Map<string, Cat>();
  let order: string[] = [];
  let desks = layout(4);
  let solo = true, waitingYou = false, plan = { done: 0, total: 0 }, shown = 0, flash = 0;
  let mail: Mail | null = null, mailKey: string | null = null, planes: { from: Pt; to: string; t: number }[] = [];
  let first = true, clock = 0, soloT = 9, soloLab = false, hover = '', focus = -1;
  let label = '', labelAt = -1e9, pending = '';
  let kpx = 1, raf = 0, timer = 0, last = 0, readAcc = 1, visible = true, alive = true;
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = (): boolean => !!mq?.matches || document.documentElement.dataset.motion === 'off';

  function newCat(a: OfficeAgent, at: Pt): Cat {
    const seed = hashStr(a.id);
    return {
      id: a.id, name: a.name, role: a.role, color: a.color, pal: palOf(a.color, seed), seed, x: at.x, y: at.y, path: [], face: 'down', pose: 'stand',
      goal: null, step: 0, state: a.state, file: a.file ?? '', text: a.text ?? '', to: a.to ?? '', desk: -1,
      bubble: '', bt: 0, mark: '', mt: 0, got: 0, carry: false, errand: null,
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
  const say = (c: Cat, text: string, sec = 4): void => { c.bubble = text; c.bt = sec; };

  /** Où doit être ce chat, et dans quelle pose. Les compteurs répartissent les places partagées. */
  function goalFor(c: Cat, n: { lab: number; nap: number; cafe: number; plant: boolean }): Goal {
    const d = desks[Math.max(0, c.desk)] ?? desks[0];
    const mk = (p: Pt, pose: Pose, face: Face): Goal => ({ key: `${pose}:${p.x},${p.y}`, x: p.x, y: p.y, pose, face });
    const e = c.errand;
    if (e) {
      if (e.kind === 'board') return mk(BOARD, 'board', 'up');
      if (e.kind === 'lab') return mk(LAB[1], 'lab', 'up');
      const t = find(e.to);
      if (t && t !== c) {
        const tg = t.goal ?? { x: t.x, y: t.y };
        return mk({ x: Math.round(tg.x + 12), y: Math.round(tg.y + 1) }, 'stand', 'left');
      }
      return mk(BOARD, 'board', 'up');
    }
    const isLead = c.id === order[0];
    if (isLead && c.state !== 'done' && (waitingYou || c.state === 'wait') && solo) return mk(YARN, 'yarn', 'left');
    switch (c.state) {
      case 'test': return mk(slot(LAB, n.lab++), 'lab', 'up');
      case 'done': return mk(n.nap < SOFA.length ? SOFA[n.nap++] : { x: 196 + 14 * (n.nap++ - SOFA.length), y: 150 }, 'nap', 'down');
      case 'idle':
        if (c.seed % 2 && !n.plant) { n.plant = true; return mk(PLANT, 'plant', 'right'); }
        return mk(n.cafe < COFFEE.length ? COFFEE[n.cafe++] : { x: 240 + 14 * (n.cafe++), y: 74 }, 'coffee', 'up');
      case 'wait': return mk(d.seat, 'sign', 'down');
      default:
        if (isLead && waitingYou) return mk(d.seat, 'sign', 'down');
        return mk(d.seat, 'sit', 'up');
    }
  }
  function regoal(): void {
    const n = { lab: 0, nap: 0, cafe: 0, plant: false };
    for (const id of order) {
      const c = cats.get(id); if (!c) continue;
      const goal = goalFor(c, n);
      if (c.goal && c.goal.key === goal.key) { c.goal = goal; continue; }
      c.goal = goal;
      if (first || reduced()) { c.x = goal.x; c.y = goal.y; c.path = []; }
      else c.path = route({ x: c.x, y: c.y }, goal);
    }
  }

  /** Lit get() et repère ce qui a changé. */
  function read(): void {
    let st: OfficeState;
    try { st = get(); } catch { return; }
    if (!st || !st.lead) return;
    const list = [st.lead, ...(st.subs ?? []).slice(0, 8)];
    solo = !st.subs || st.subs.length === 0;
    waitingYou = !!st.waitingYou;
    const want = list.length <= 4 ? 4 : list.length <= 6 ? 6 : 9;
    if (desks.length !== want) desks = layout(want);
    const ids = new Set(list.map(a => a.id));
    for (const id of [...cats.keys()]) if (!ids.has(id)) cats.delete(id);
    order = list.map(a => a.id);
    // bureaux : le chef au premier, chacun garde le sien tant qu'il existe
    const used = new Set<number>([0]);
    list.forEach((a, i) => {
      let c = cats.get(a.id);
      if (!c) { c = newCat(a, first ? { x: 0, y: 0 } : DOOR); cats.set(a.id, c); if (!first && a.state === 'handoff') c.state = 'idle'; }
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
        if (a.state === 'test') { c.mark = /✗|échec|echou|fail|rouge|cass/i.test(text) ? 'ko' : /✓|pass|réussi|vert|\bok\b/i.test(text) ? 'ok' : ''; c.mt = 5; }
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
      else if (lead) lead.errand = { kind: 'board', phase: 0, t: 0, to: '' };
    }
    plan = p;
    // portier : une nouvelle lettre déclenche l'enveloppe, la lecture puis l'avion en papier
    const key = st.porter ? st.porter.text + '|' + (st.porter.to ?? '') : '';
    // Première lecture : la lettre déjà là n'est pas rejouée (retour sur l'onglet, changement de fil).
    if (key && mailKey !== null && key !== mailKey && st.porter) mail = { phase: 0, t: reduced() ? 0 : 1.3, text: st.porter.text, to: st.porter.to ?? '' };
    mailKey = key;
    regoal();
    first = false;
    // libellé accessible, au plus toutes les 2 s
    pending = summary();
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
  function update(dt: number): void {
    const rm = reduced();
    for (const id of order) {
      const c = cats.get(id); if (!c) continue;
      if (c.bt > 0) c.bt -= dt;
      if (c.mt > 0) c.mt -= dt;
      if (c.path.length) {
        let left = SPEED * dt;
        while (left > 0 && c.path.length) {
          const p = c.path[0], dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy);
          if (d > 0.01) c.face = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
          if (d <= left) { c.x = p.x; c.y = p.y; c.path.shift(); left -= d; c.step += d; }
          else { c.x += dx / d * left; c.y += dy / d * left; c.step += left; left = 0; }
        }
        c.pose = 'walk';
      } else if (c.goal) { c.pose = c.goal.pose; c.face = c.goal.face; c.x = c.goal.x; c.y = c.goal.y; }
      const e = c.errand;
      if (e && !c.path.length && c.goal) {
        if (e.phase === 0) {
          e.phase = 1;
          if (e.kind === 'handoff') { const t = find(e.to); c.carry = false; e.t = 1.6; if (t && t !== c) { say(c, '→ ' + t.name, 2.6); t.got = clock; } else { shown = plan.done; flash = clock; e.t = 2; } }
          else if (e.kind === 'board') { shown = plan.done; flash = clock; e.t = 2.4; if (plan.total) say(c, `${plan.done}/${plan.total} ✓`, 2.4); }
          else e.t = 2.2;
        } else if ((e.t -= dt) <= 0) { c.errand = null; regoal(); }
      }
    }
    // seul : le chef fait le tour de la pièce entre deux fichiers
    const lead = leadCat();
    if (solo && lead && !lead.errand && !lead.path.length && (lead.state === 'type' || lead.state === 'read') && !waitingYou) {
      soloT -= dt;
      if (soloT <= 0) { lead.errand = { kind: soloLab ? 'lab' : 'board', phase: 0, t: 0, to: '' }; soloLab = !soloLab; soloT = 11 + rnd(Math.floor(clock)) * 6; regoal(); }
    }
    if (porter.bt > 0) porter.bt -= dt;
    if (mail) {
      mail.t -= dt;
      if (mail.t <= 0) {
        if (mail.phase === 0) { mail.phase = 1; mail.t = rm ? 0.01 : 1.8; porter.bubble = mail.text; porter.bt = 4.5; }
        else if (mail.phase === 1) { mail.phase = 2; mail.t = rm ? 0 : 1.4; if (!rm) planes.push({ from: { x: PORTER.x, y: PORTER.y - 22 }, to: mail.to, t: 0 }); }
        else { const t = find(mail.to) ?? leadCat(); if (t) { say(t, '✉', 2.4); t.got = clock; } mail = null; }
      }
    }
    planes = planes.filter(p => (p.t += dt / 1.4) < 1);
  }

  // ---- décor fixe (sol, mur, tapis, lumière des fenêtres), dessiné une fois ----
  (function paintBg(): void {
    const s = bg.getContext('2d'); if (!s) return;
    const P = (x: number, y: number, w: number, h: number, c: string): void => { s.fillStyle = c; s.fillRect(x, y, w, h); };
    const woods = ['#8a6a4a', '#94734f', '#86664a', '#8f6f4c'];
    for (let y = 40, r = 0; y < H; y += 8, r++) for (let x = -(r % 2) * 16; x < W; x += 32) {
      P(x, y, 31, 7, woods[(hashStr(`${x},${y}`) >> 3) % woods.length]);
      P(x, y + 7, 32, 1, '#6e5236'); P(x + 31, y, 1, 7, '#6e5236');
      if (rnd(x * 7 + y) > 0.55) P(x + 4 + Math.floor(rnd(x + y) * 20), y + 3, 5, 1, '#7d5f41');
    }
    P(0, 0, W, 34, '#3b3350'); P(0, 34, W, 6, '#332c46'); P(0, 34, W, 1, '#4a4062'); P(0, 40, W, 2, '#2a2438');
    for (let x = 6; x < W; x += 24) P(x, 2, 1, 30, '#41385a');
    // tapis
    P(180, 112, 112, 50, '#6d5c90'); P(182, 114, 108, 46, '#5b4b7a');
    for (let x = 188; x < 286; x += 10) for (let y = 120; y < 156; y += 10) P(x + ((y / 10) % 2 ? 5 : 0), y, 2, 2, '#6d5c90');
    // mur du bas et porte
    P(0, 219, 196, 5, '#3b3350'); P(218, 219, W - 218, 5, '#3b3350'); P(0, 218, 196, 1, '#2a2438'); P(218, 218, W - 218, 1, '#2a2438');
    P(198, 210, 18, 8, '#7a4a3a'); P(200, 212, 14, 4, '#8f5a46');
    // lumière des fenêtres sur le parquet
    s.fillStyle = 'rgba(255,246,216,.07)';
    for (const wx of WINDOWS) { s.beginPath(); s.moveTo(wx, 42); s.lineTo(wx + 34, 42); s.lineTo(wx + 62, 104); s.lineTo(wx + 28, 104); s.closePath(); s.fill(); }
  })();

  // ---- dessin ----
  function windows(t: number, rm: boolean): void {
    for (const wx of WINDOWS) { R(wx - 1, 5, 36, 27, '#6a5f80'); R(wx, 6, 34, 24, '#9fd3f0'); R(wx, 6, 34, 9, '#b8e0f6'); }
    if (!rm) {
      b!.save(); b!.beginPath(); for (const wx of WINDOWS) b!.rect(wx, 6, 34, 24); b!.clip();
      for (let k = 0; k < 4; k++) {
        const cx = ((t * (2.5 + k * 0.6) + k * 61) % (W * 0.45)) - 20 + 6, cy = 11 + (k % 3) * 5;
        R(cx, cy, 14, 3, '#ffffff'); R(cx + 3, cy - 2, 7, 2, '#ffffff'); R(cx + 1, cy + 3, 12, 1, '#e3f2fb');
      }
      const bx = ((t * 18) % 700) - 40; // un oiseau passe de temps en temps
      if (bx < 150) { const by = 15 + Math.round(Math.sin(t * 2) * 2), up = Math.floor(t * 6) % 2; R(bx, by - up, 1, 1, INK); R(bx + 1, by + 1 - up * 0, 1, 1, INK); R(bx + 2, by - up, 1, 1, INK); }
      b!.restore();
    }
    for (const wx of WINDOWS) { R(wx + 16, 6, 2, 24, '#6a5f80'); R(wx, 17, 34, 1, '#6a5f80'); R(wx - 2, 30, 38, 2, '#8b80a3'); R(wx, 6, 34, 1, '#d7eefa'); }
  }
  function clockFace(): void {
    const cx = 150, cy = 18;
    R(cx - 6, cy - 7, 13, 15, '#2a2438'); R(cx - 5, cy - 6, 11, 13, '#f5f3ee'); R(cx - 6, cy - 7, 1, 1, '#3b3350'); R(cx + 6, cy - 7, 1, 1, '#3b3350');
    const now = new Date(), m = now.getMinutes(), h = (now.getHours() % 12) + m / 60;
    const hand = (ang: number, len: number, c: string): void => { for (let i = 0; i <= len; i++) R(cx + Math.round(Math.sin(ang) * i), cy - Math.round(Math.cos(ang) * i), 1, 1, c); };
    hand((m / 60) * Math.PI * 2, 4, '#5a5266'); hand((h / 12) * Math.PI * 2, 3, INK); R(cx, cy, 1, 1, '#e8743b');
  }
  function boardDraw(t: number): void {
    R(176, 5, 58, 31, '#cfcac0'); R(177, 6, 56, 28, '#f5f3ee'); R(178, 35, 54, 2, '#9a93a8'); R(182, 34, 4, 1, '#d9534f'); R(188, 34, 4, 1, '#3d6d9a');
    R(180, 8, 18, 2, '#3d6d9a');
    const T = plan.total, D = Math.min(shown, T);
    if (!T) { // tableau vide : un croquis de chat et des flèches
      R(196, 16, 1, 6, '#9a93a8'); R(204, 16, 1, 6, '#9a93a8'); R(196, 22, 9, 1, '#9a93a8'); R(196, 15, 2, 1, '#9a93a8'); R(203, 15, 2, 1, '#9a93a8');
      R(208, 19, 10, 1, '#c98a12'); R(216, 18, 1, 3, '#c98a12'); return;
    }
    glyphs(`${D}/${T}`, 230 - `${D}/${T}`.length * 4, 8, D === T ? '#2f9e6e' : '#7a7486');
    const rows = Math.min(T, 5), start = T <= 5 ? 0 : Math.max(0, Math.min(T - 5, D - 2));
    for (let i = 0; i < rows; i++) {
      const k = start + i, on = k < D, y = 12 + i * 4, len = 14 + Math.floor(rnd(k + 3) * 18);
      const fresh = on && k === D - 1 && clock - flash < 1.2 && Math.floor((clock - flash) * 8) % 2 === 0;
      R(180, y, 3, 3, on ? '#2f9e6e' : '#cfcac0'); if (!on) R(181, y + 1, 1, 1, '#f5f3ee');
      R(185, y + 1, len, 1, fresh ? '#f0d36f' : on ? '#9ac4b0' : '#7a7486');
    }
    if (T > 5) { R(180, 32, 40, 1, '#cfcac0'); R(180, 32, Math.round(40 * D / T), 1, '#2f9e6e'); }
    void t;
  }
  function coffeeDraw(t: number, busy: boolean, rm: boolean): void {
    R(246, 44, 36, 10, '#c9a26e'); R(246, 44, 36, 1, '#ddb985'); R(246, 54, 36, 3, '#8a6a42'); R(248, 57, 32, 2, 'rgba(20,12,24,.22)');
    R(252, 22, 20, 28, '#5a5266'); R(252, 20, 20, 3, '#6c6480'); R(254, 25, 9, 4, '#2a2438');
    R(255, 26, 7, 2, busy && Math.floor(t * 2) % 2 ? '#7fd0a8' : '#3f8f69');
    R(266, 25, 3, 3, '#d9534f'); R(260, 34, 4, 3, '#2a2438'); R(256, 38, 12, 10, '#2a2438'); R(259, 43, 6, 5, PAPER); R(265, 44, 1, 2, PAPER);
    if (busy && !rm) R(261, 38 + Math.floor((t * 14) % 5), 1, 1, '#6b4a2e');
    if (!rm && Math.floor(t * 1.5) % 3 !== 2) { const s = Math.floor(t * 3) % 3; R(261 + (s === 1 ? 1 : 0), 40 - s, 1, 1, 'rgba(255,255,255,.55)'); }
    R(274, 41, 4, 4, PAPER); R(274, 37, 4, 4, '#e6e1ec'); R(278, 45, 2, 1, '#6e5434');
    // affiche : un poisson
    R(284, 10, 12, 14, '#2a2438'); R(285, 11, 10, 12, '#7fc6d8'); R(287, 15, 5, 3, '#f0a15e'); R(292, 14, 2, 5, '#f0a15e'); R(288, 16, 1, 1, INK);
  }
  function labDraw(t: number, busy: number, rm: boolean): void {
    R(298, 14, 62, 2, '#8a6a42'); R(300, 8, 5, 6, '#7fd0a8'); R(307, 10, 4, 4, '#f0d36f'); R(314, 7, 6, 7, '#b9a3f0'); R(340, 9, 4, 5, '#ef8fc0'); R(346, 10, 8, 4, '#e6e1ec');
    R(296, 62, 64, 14, '#e6e1ec'); R(296, 62, 64, 1, '#f5f3ee'); R(296, 76, 64, 4, '#9a93a8'); R(298, 80, 2, 4, '#7a7486'); R(356, 80, 2, 4, '#7a7486');
    R(298, 84, 60, 2, 'rgba(20,12,24,.2)');
    const cols = ['#7fd0a8', '#ef8fc0', '#f0d36f'];
    cols.forEach((c, i) => {
      const x = 304 + i * 14;
      R(x + 2, 52, 2, 5, '#d8d4e0'); R(x + 1, 51, 4, 1, '#d8d4e0'); R(x, 57, 6, 5, '#d8d4e0'); R(x + 1, 58, 4, 4, c); R(x + 1, 58, 1, 1, '#ffffff');
      const n = busy ? 3 : 1, sp = busy ? 9 : 3;
      if (!rm) for (let k = 0; k < n; k++) { const ph = (t * sp + i * 2.3 + k * 2) % 8; if (ph < 6) R(x + 2 + ((k + i) % 2), 50 - ph, 1, 1, c); }
    });
    R(348, 50, 4, 12, '#5a5266'); R(346, 49, 8, 2, '#5a5266'); R(347, 60, 7, 2, '#3d3749'); R(350, 54, 3, 1, '#9fd3f0');
    if (busy) { R(298, 63, 4, 2, busy && Math.floor(t * 3) % 2 ? '#d9534f' : '#7a7486'); }
  }
  function plantDraw(p: Pt, i: number, t: number, rm: boolean): void {
    const s = rm ? 0 : Math.round(Math.sin(t * 1.1 + i * 2) * 0.8);
    R(p.x + 1, p.y + 16, 10, 2, 'rgba(20,12,24,.25)');
    R(p.x, p.y + 8, 10, 8, '#a8673f'); R(p.x - 1, p.y + 7, 12, 2, '#c07a4c'); R(p.x + 1, p.y + 10, 2, 5, '#bd7a4e');
    R(p.x - 2 + s, p.y + 1, 14, 7, '#4f9a5a'); R(p.x - 4 + s, p.y + 3, 4, 3, '#4f9a5a'); R(p.x + 10 + s, p.y + 2, 4, 3, '#4f9a5a');
    R(p.x + 1 + s, p.y - 4, 8, 6, '#5fb26a'); R(p.x + 4 + s, p.y - 7, 3, 4, '#6fc27a'); R(p.x + 2 + s, p.y + 2, 2, 1, '#6fc27a');
  }
  function sofaDraw(): void {
    R(296, 191, 56, 3, 'rgba(20,12,24,.25)');
    R(298, 168, 50, 9, '#7d70bd'); R(298, 168, 50, 1, '#9488cf'); R(298, 177, 50, 12, '#6b5ea8'); R(314, 178, 1, 10, '#5a4e94'); R(331, 178, 1, 10, '#5a4e94');
    R(294, 170, 5, 20, '#5a4e94'); R(347, 170, 5, 20, '#5a4e94'); R(294, 170, 5, 1, '#7d70bd'); R(347, 170, 5, 1, '#7d70bd');
    R(300, 171, 7, 5, '#f0d36f'); R(301, 172, 5, 1, '#f6e39a');
    R(362, 150, 2, 38, '#5a5266'); R(358, 186, 10, 2, '#5a5266'); R(357, 144, 12, 7, '#f0d36f'); R(358, 151, 10, 1, '#c9a84f');
    b!.fillStyle = 'rgba(240,211,111,.08)'; b!.fillRect(348, 151, 30, 34);
  }
  function deskDraw(d: Desk, i: number, t: number, rm: boolean): void {
    const c = [...cats.values()].find(k => k.desk === i);
    const here = !!c && c.pose === 'sit' && !c.path.length;
    const mx = d.x + (d.w >> 1) - 9;
    R(d.x + 2, d.y + 23, d.w - 4, 2, 'rgba(20,12,24,.22)');
    R(d.x, d.y, d.w, 16, '#c9a26e'); R(d.x, d.y, d.w, 1, '#ddb985'); R(d.x, d.y + 16, d.w, 3, '#8a6a42');
    R(d.x + 1, d.y + 19, 2, 4, '#6e5434'); R(d.x + d.w - 3, d.y + 19, 2, 4, '#6e5434');
    // écran
    R(mx, d.y - 11, 18, 12, '#2a2438'); R(mx + 7, d.y + 1, 4, 2, '#2a2438');
    let scr = '#1c1a24';
    if (c) scr = here ? (c.state === 'read' ? '#e8e4dc' : c.state === 'type' ? '#2f5f8f' : '#33415a') : '#1f2433';
    R(mx + 1, d.y - 10, 16, 9, scr);
    if (here && c && c.state === 'type') {
      const o = rm ? 0 : Math.floor(t * 5);
      const tints = ['#bfe3ff', '#f0d36f', '#9ae6b4', '#ef8fc0'];
      for (let l = 0; l < 4; l++) {
        const k = l + o + i * 17, ind = Math.floor(rnd(k) * 3) * 2;
        const w1 = 2 + Math.floor(rnd(k + 1) * 5), w2 = 1 + Math.floor(rnd(k + 2) * 5);
        const typing = l === 3 ? Math.floor(((t * 5) % 1) * (w1 + w2 + 1)) : w1 + w2 + 1;
        const a = Math.min(w1, typing), bw = Math.max(0, Math.min(w2, typing - w1 - 1));
        R(mx + 2 + ind, d.y - 9 + l * 2, a, 1, tints[k % 4]); if (bw) R(mx + 3 + ind + w1, d.y - 9 + l * 2, bw, 1, tints[(k + 1) % 4]);
      }
      if (Math.floor(t * 3) % 2) R(mx + 15, d.y - 3, 1, 1, '#ffffff');
    } else if (here && c && c.state === 'read') {
      const o = rm ? 0 : Math.floor(t * 1.5);
      for (let l = 0; l < 4; l++) R(mx + 3, d.y - 9 + l * 2, 6 + Math.floor(rnd(l + o + i) * 7), 1, '#9a93a8');
      R(mx + 2, d.y - 9 + ((rm ? 0 : Math.floor(t * 0.75)) % 4) * 2, 1, 1, '#e8743b');
    } else if (c && !here && !rm) { // économiseur d'écran : un petit poisson qui nage
      const fx = mx + 2 + Math.floor((t * 4 + i * 3) % 12), fy = d.y - 7 + Math.round(Math.sin(t * 2 + i));
      R(fx, fy, 2, 1, '#6fd3d0'); R(fx - 1, fy, 1, 1, '#2f8f8c');
    } else if (!c) R(mx + 16, d.y - 1, 1, 1, '#7a3a3a');
    R(mx + 1, d.y - 10, 16, 1, 'rgba(255,255,255,.12)');
    // clavier, lampe, papiers ou plante
    const kx = d.x + (d.w >> 1) - 6;
    R(kx, d.y + 5, 12, 3, '#5a5266'); R(kx + 1, d.y + 5, 10, 1, '#7a7486');
    if (here && c && c.state === 'type' && !rm) R(kx + 1 + Math.floor(rnd(Math.floor(t * 9) + i) * 10), d.y + 6, 1, 1, '#bfe3ff');
    const lit = !!c;
    R(d.x + 3, d.y - 6, 2, 9, '#7a7486'); R(d.x + 1, d.y - 8, 7, 3, lit ? '#f0d36f' : '#5a5266'); R(d.x + 2, d.y + 3, 5, 1, '#5a5266');
    if (lit) { b!.fillStyle = 'rgba(240,211,111,.16)'; b!.fillRect(d.x, d.y - 5, 10, 12); }
    if (c) {
      R(d.x + d.w - 10, d.y + 4, 7, 8, '#f5f3ee'); R(d.x + d.w - 9, d.y + 6, 5, 1, '#9a93a8'); R(d.x + d.w - 9, d.y + 8, 4, 1, '#9a93a8');
      if (i === 0) { R(d.x + d.w - 15, d.y + 3, 3, 4, '#e8743b'); R(d.x + d.w - 12, d.y + 4, 1, 2, '#e8743b'); if (!rm && Math.floor(t * 2) % 2) R(d.x + d.w - 14, d.y + 1 - (Math.floor(t * 4) % 2), 1, 1, 'rgba(255,255,255,.5)'); }
      if (clock - c.got < 6 && c.got > 0) { R(d.x + 9, d.y + 9, 7, 6, PAPER); R(d.x + 10, d.y + 10, 5, 1, '#e8743b'); R(d.x + 10, d.y + 12, 4, 1, '#9a93a8'); }
    } else {
      R(d.x + d.w - 9, d.y - 1, 6, 5, '#a8673f'); R(d.x + d.w - 10, d.y - 6, 8, 5, '#4f9a5a'); R(d.x + d.w - 8, d.y - 9, 4, 3, '#5fb26a');
    }
    if (here && c && (c.state === 'type' || c.state === 'read')) { // lumière de l'écran sur le bureau
      b!.fillStyle = c.state === 'read' ? 'rgba(255,250,235,.14)' : 'rgba(150,205,255,.16)';
      b!.fillRect(mx - 3, d.y + 1, 24, 12); b!.fillRect(mx - 1, d.y + 13, 20, 4);
    }
    // chaise vide, rentrée sous le bureau
    if (!here) { R(d.seat.x - 5, d.y + 19, 10, 4, '#4a4458'); R(d.seat.x - 4, d.y + 23, 8, 1, '#3d3749'); }
  }

  function catDraw(c: Cat, t: number, rm: boolean): void {
    const x = Math.round(c.x), y0 = Math.round(c.y), p = c.pal;
    const moving = c.pose === 'walk';
    const f = moving ? Math.floor(c.step / 3) % 4 : 0;
    const bob = moving && (f === 1 || f === 3) ? -1 : 0, y = y0 + bob;
    const sw = rm ? 0 : Math.round(Math.sin(t * 3 + c.seed % 7) * 1.4);
    const blink = !rm && (t * 0.7 + (c.seed % 100) / 37) % 4 < 0.12;
    const hot = c.id && (c.id === hover || (focus >= 0 && order[focus] === c.id));
    if (hot) { R(x - 8, y0 - 1, 16, 3, 'rgba(255,255,255,.35)'); R(x - 6, y0 + 2, 12, 1, 'rgba(255,255,255,.2)'); }
    if (c.pose === 'nap') {
      const br = rm ? 0 : Math.floor(t * 0.8) % 2;
      R(x - 8, y0 - 1, 18, 2, 'rgba(20,12,24,.2)');
      R(x - 7, y0 - 7, 14, 6, p.c); R(x - 6, y0 - 8 - br, 12, 1 + br, p.c); R(x - 6, y0 - 1, 12, 1, p.d); R(x - 5, y0 - 6, 6, 1, p.l);
      R(x + 3, y0 - 10, 7, 6, p.c); R(x + 3, y0 - 12, 2, 2, p.c); R(x + 8, y0 - 12, 2, 2, p.c); R(x + 4, y0 - 7, 2, 1, INK); R(x + 7, y0 - 7, 2, 1, INK);
      R(x + 6, y0 - 5, 1, 1, PINK); R(x - 7, y0 - 3, 11, 2, p.d); R(x - 8, y0 - 4, 2, 2, p.d);
      if (!rm) for (let k = 0; k < 3; k++) { const ph = (t * 0.6 + k / 3) % 1; if (ph < 0.85) glyphs('z', x + 9 + Math.round(ph * 6) + k, y0 - 15 - Math.round(ph * 12), `rgba(255,255,255,${(0.9 - ph).toFixed(2)})`); }
      else glyphs('z', x + 10, y0 - 18, '#ffffff');
      return;
    }
    R(x - 5, y0 - 1, 10, 2, 'rgba(20,12,24,.28)'); R(x - 4, y0 + 1, 8, 1, 'rgba(20,12,24,.14)');
    const sit = c.pose === 'sit';
    if (sit) { // de dos, sur sa chaise, face à l'écran
      const typing = c.state === 'type' && !rm, pw = typing ? Math.floor(t * 9 + c.seed) % 2 : 0;
      const tilt = c.state === 'read' && !rm ? (Math.floor(t * 0.5 + c.seed) % 2 ? 1 : 0) : 0;
      R(x - 5, y - 9, 10, 7, p.c); R(x - 6, y - 5, 12, 3, p.c); R(x - 1, y - 9, 2, 6, p.d);
      R(x - 6 + tilt, y - 17, 12, 8, p.c); R(x - 6 + tilt, y - 10, 12, 1, p.d); R(x - 2 + tilt, y - 16, 1, 3, p.d); R(x + 1 + tilt, y - 16, 1, 3, p.d);
      R(x - 6 + tilt, y - 20, 3, 3, p.c); R(x + 3 + tilt, y - 20, 3, 3, p.c); R(x - 5 + tilt, y - 19, 1, 2, p.d); R(x + 4 + tilt, y - 19, 1, 2, p.d);
      R(x - 5 + tilt, y - 17, 10, 1, p.l);
      R(x - 8, y - 17 - pw, 2, 4, p.c); R(x + 6, y - 17 - (typing ? 1 - pw : 0), 2, 4, p.c);
      R(x - 6, y - 3, 12, 4, '#4a4458'); R(x - 6, y - 3, 12, 1, '#5a5266'); R(x - 7, y + 1, 2, 1, '#2a2438'); R(x + 5, y + 1, 2, 1, '#2a2438');
      R(x + 5, y + 1 + (sw > 0 ? 1 : 0), 2, 3, p.d);
      return;
    }
    const face: Face = c.pose === 'sign' ? 'down' : c.face;
    if (face === 'left' || face === 'right') {
      const fl = face === 'left';
      const s = (dx: number, dy: number, w: number, h: number, col: string): void => R(fl ? x - dx - w : x + dx, y + dy, w, h, col);
      s(-8, -13 + sw, 2, 6, p.c); s(-7, -8, 2, 2, p.c); s(-8, -14 + sw, 2, 1, p.d);
      const legs: [number, number][][] = [[[-5, 0], [-3, 0], [1, 0], [3, 0]], [[-6, 0], [-4, 1], [2, 1], [4, 0]], [[-5, 0], [-3, 0], [1, 0], [3, 0]], [[-4, 1], [-2, 0], [0, 0], [2, 1]]];
      const pose = c.pose === 'yarn' ? (Math.floor(t * 4) % 2 ? [[-5, 0], [-3, 0], [3, 2], [1, 0]] as [number, number][] : legs[0]) : legs[f];
      pose.forEach(([dx, lift], k) => s(dx, -3 - lift, 2, 3, k % 2 ? p.d : p.c));
      s(-6, -10, 11, 7, p.c); s(-6, -10, 11, 1, p.l); s(-4, -5, 8, 2, p.l);
      s(2, -17, 8, 8, p.c); s(2, -17, 8, 1, p.l); s(3, -20, 2, 3, p.c); s(7, -20, 2, 3, p.c); s(4, -19, 1, 1, PINK);
      s(7, -14, 1, blink ? 1 : 2, INK); s(9, -12, 1, 1, PINK); s(10, -12, 2, 1, 'rgba(255,255,255,.55)'); s(2, -10, 7, 1, p.d);
      if (c.carry) { s(6, -10, 6, 7, PAPER); s(7, -8, 4, 1, '#9a93a8'); s(7, -6, 3, 1, '#9a93a8'); }
      if (c.pose === 'plant') { s(8, -11, 5, 4, '#5a8fd8'); s(12, -12, 2, 1, '#5a8fd8'); if (!rm) { const ph = Math.floor(t * 6) % 3; s(14, -11 + ph * 2, 1, 1, '#9fd3f0'); } }
      if (c.pose === 'yarn') { const yx = Math.round((rm ? 0 : Math.sin(t * 2) * 3)); R(fl ? x - 14 + yx : x + 10 + yx, y0 - 5, 6, 5, '#e86a6a'); R(fl ? x - 13 + yx : x + 11 + yx, y0 - 4, 4, 1, '#f3a0a0'); R(fl ? x - 12 + yx : x + 12 + yx, y0 - 2, 3, 1, '#c24f4f'); R(fl ? x - 18 + yx : x + 15 + yx, y0 - 1, 4, 1, '#e86a6a'); }
      return;
    }
    const back = face === 'up';
    const lift = (k: number): number => (moving && ((k === 0 && f === 1) || (k === 1 && f === 3)) ? 1 : 0);
    if (!back) { R(x + 4, y - 6 + sw, 2, 2, p.d); R(x + 5, y - 10 + sw, 2, 4, p.c); R(x + 5, y - 11 + sw, 2, 1, p.d); }
    R(x - 4, y - 2 - lift(0), 3, 2, back ? p.d : p.c); R(x + 1, y - 2 - lift(1), 3, 2, back ? p.d : p.c);
    R(x - 4, y - 10, 8, 8, p.c); R(x + 3, y - 10, 1, 8, p.d);
    if (!back) R(x - 2, y - 8, 4, 5, p.l); else R(x - 1, y - 10, 2, 7, p.d);
    R(x - 6, y - 18, 12, 8, p.c); R(x - 5, y - 18, 10, 1, p.l); R(x - 5, y - 11, 10, 1, p.d);
    R(x - 6, y - 21, 3, 3, p.c); R(x + 3, y - 21, 3, 3, p.c); R(x - 5, y - 20, 1, 2, back ? p.d : PINK); R(x + 4, y - 20, 1, 2, back ? p.d : PINK);
    if (back) {
      R(x - 2, y - 17, 1, 3, p.d); R(x + 1, y - 17, 1, 3, p.d);
      R(x + 2, y - 5, 2, 2, p.d); R(x + 4, y - 8 + sw, 2, 4, p.c); R(x + 4, y - 9 + sw, 2, 1, p.d);
      if (c.pose === 'lab' || c.pose === 'board') { const up = rm ? 0 : Math.floor(t * (c.pose === 'lab' ? 3 : 5)) % 2; R(x + 5, y - 17 - up, 2, 5, p.c); }
      if (c.pose === 'coffee') R(x - 7, y - 15, 2, 4, p.c);
    } else {
      R(x - 4, y - 15, 2, blink ? 1 : 2, INK); R(x + 2, y - 15, 2, blink ? 1 : 2, INK);
      if (!blink) { R(x - 4, y - 15, 1, 1, '#ffffff'); R(x + 2, y - 15, 1, 1, '#ffffff'); }
      R(x - 1, y - 13, 2, 1, PINK); R(x - 8, y - 13, 2, 1, 'rgba(255,255,255,.55)'); R(x + 6, y - 13, 2, 1, 'rgba(255,255,255,.55)');
      if (c.seed % 3 === 0) R(x - 1, y - 18, 2, 2, p.d);
      if (c.carry) { R(x + 2, y - 10, 7, 7, PAPER); R(x + 3, y - 8, 5, 1, '#9a93a8'); R(x + 3, y - 6, 4, 1, '#9a93a8'); R(x + 1, y - 9, 2, 2, p.c); }
      if (c.pose === 'sign') {
        const sb = rm ? 0 : Math.floor(t * 1.6 + c.seed) % 2;
        R(x + 6, y - 27 - sb, 1, 16, '#8a6a42'); R(x + 5, y - 12, 3, 2, p.c);
        R(x + 1, y - 36 - sb, 11, 10, INK); R(x + 2, y - 35 - sb, 9, 8, PAPER); glyphs('?', x + 5, y - 34 - sb, '#e8743b');
      }
    }
    if (c.mark && c.mt > 0 && c.pose === 'lab') {
      const ok = c.mark === 'ok', my = y - 31 - (rm ? 0 : Math.round(Math.sin(t * 3)));
      R(x - 3, my, 8, 7, INK); R(x - 2, my + 1, 6, 5, ok ? '#2f9e6e' : '#d9534f');
      if (ok) tick(x - 2, my + 2, '#ffffff'); else cross(x - 1, my + 1, '#ffffff');
    }
  }

  function porterDraw(t: number, rm: boolean): void {
    const m = mail;
    porter.face = m && m.phase === 0 ? 'left' : 'down';
    porter.carry = !!m && m.phase === 1;
    porter.pose = 'stand';
    catDraw(porter, t, rm);
    if (m && m.phase === 2) R(PORTER.x + 5, PORTER.y - 19, 2, 5, porter.pal.c);
    R(222, 198, 32, 4, '#d8bf94'); R(222, 198, 32, 1, '#e6d2ad'); R(222, 202, 32, 8, '#c4a57a'); R(222, 210, 32, 2, '#8a6f4a');
    R(226, 204, 24, 1, '#b39468'); R(246, 195, 4, 3, '#f0d36f'); R(247, 194, 2, 1, '#c9a84f'); R(224, 196, 5, 2, '#e6e1ec');
  }

  function draw(t: number): void {
    const rm = reduced();
    b!.drawImage(bg, 0, 0);
    windows(t, rm); clockFace(); boardDraw(t);
    const all = order.map(id => cats.get(id)).filter((c): c is Cat => !!c);
    const at = (pose: Pose): number => all.filter(c => c.pose === pose).length;
    coffeeDraw(t, at('coffee') > 0, rm); labDraw(t, at('lab'), rm);
    // par profondeur : ce qui est plus bas passe devant
    const items: { y: number; f: () => void }[] = [];
    desks.forEach((d, i) => items.push({ y: d.y + 19, f: () => deskDraw(d, i, t, rm) }));
    PLANTS.forEach((p, i) => items.push({ y: p.y + 16, f: () => plantDraw(p, i, t, rm) }));
    items.push({ y: 172, f: sofaDraw });
    items.push({ y: 199.5, f: () => porterDraw(t, rm) });
    for (const c of all) items.push({ y: c.y + (c.pose === 'nap' ? 0.5 : 0), f: () => catDraw(c, t, rm) });
    items.sort((a, z) => a.y - z.y).forEach(it => it.f());
    // porte : ouverte quand une lettre ou un nouveau venu passe
    const open = (mail && mail.phase === 0) || all.some(c => c.y > 205 && c.x > 190 && c.x < 224);
    if (open) { R(196, 211, 3, 12, '#6e5434'); R(197, 212, 1, 10, '#8a6a42'); } else { R(196, 219, 22, 5, '#6e5434'); R(197, 219, 20, 1, '#8a6a42'); R(213, 221, 2, 1, '#f0d36f'); }
    if (mail && mail.phase === 0) {
      const k = 1 - Math.max(0, mail.t) / 1.3, ex = 207 + (234 - 207) * k, ey = 226 + (196 - 226) * k - Math.sin(k * Math.PI) * 6;
      R(ex - 4, ey - 3, 9, 6, PAPER); R(ex - 4, ey - 3, 9, 1, '#e8743b'); R(ex - 1, ey - 1, 3, 1, '#d9b06a');
    } else if (mail && mail.phase === 1) { R(229, 195, 9, 4, PAPER); R(230, 196, 7, 1, '#9a93a8'); }
    for (const pl of planes) {
      const tc = find(pl.to) ?? leadCat(); if (!tc) continue;
      const k = pl.t, tx = tc.x, ty = tc.y - 22;
      const px = pl.from.x + (tx - pl.from.x) * k, py = pl.from.y + (ty - pl.from.y) * k - Math.sin(k * Math.PI) * 26;
      for (let j = 1; j < 4; j++) { const kk = Math.max(0, k - j * 0.05); R(pl.from.x + (tx - pl.from.x) * kk, pl.from.y + (ty - pl.from.y) * kk - Math.sin(kk * Math.PI) * 26, 1, 1, 'rgba(255,255,255,.35)'); }
      const dir = tx >= pl.from.x ? 1 : -1;
      R(px - 3, py - 1, 7, 2, '#ffffff'); R(dir > 0 ? px - 3 : px + 1, py - 3, 3, 2, '#e6e1ec'); R(px - 1, py + 1, 3, 1, '#c9c3d6');
    }
    // agrandi d'un facteur entier, puis le texte à la résolution de l'écran
    g!.imageSmoothingEnabled = false;
    g!.setTransform(1, 0, 0, 1, 0, 0);
    g!.drawImage(buf, 0, 0, W * kpx, H * kpx);
    texts(all);
  }

  function texts(all: Cat[]): void {
    const k = kpx, u = Math.max(1, Math.round(k / 2));
    const fs = Math.max(9, Math.round(5 * k)), fb = Math.max(9, Math.round(5.4 * k));
    const lab = (c: Cat, name: string): void => {
      const hot = c.id && (c.id === hover || (focus >= 0 && order[focus] === c.id));
      g!.font = `600 ${fs}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
      const w = Math.ceil(g!.measureText(name).width) + 4 * u * 2, h = fs + 3 * u;
      const lx = Math.round(Math.max(2, Math.min(W * k - w - 2, c.x * k - w / 2))), ly = Math.round((c.y + 3) * k);
      g!.fillStyle = hot ? c.pal.l : 'rgba(20,16,28,.72)'; g!.fillRect(lx, ly, w, h);
      if (hot) { g!.fillStyle = INK; g!.fillRect(lx, ly + h, w, u); }
      g!.fillStyle = hot ? INK : '#ffffff'; g!.textBaseline = 'middle'; g!.fillText(name, lx + 4 * u, ly + h / 2 + u * 0.5);
    };
    for (const c of all) lab(c, c.name);
    lab(porter, porter.name);
    // bulles, écartées si elles se chevauchent
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const list = [...all, porter].filter(c => c.bubble && c.bt > 0).sort((a, z) => z.y - a.y);
    g!.font = `600 ${fb}px ui-monospace, "SF Mono", Menlo, monospace`;
    for (const c of list) {
      let text = c.bubble; const max = W * k * 0.46;
      if (g!.measureText(text).width > max) { while (text.length > 2 && g!.measureText(text + '…').width > max) text = text.slice(0, -1); text += '…'; }
      const w = Math.ceil(g!.measureText(text).width) + 6 * u * 2, h = fb + 6 * u;
      const top = c.pose === 'nap' ? c.y - 14 : c.pose === 'sign' ? c.y - 38 : c.pose === 'sit' ? c.y - 22 : c.y - 24;
      const bx = Math.round(Math.max(2, Math.min(W * k - w - 2, c.x * k - w / 2)));
      let by = Math.round(top * k - h - 3 * u);
      for (let guard = 0; guard < 6; guard++) {
        const hit = placed.find(r => bx < r.x + r.w && bx + w > r.x && by < r.y + r.h && by + h > r.y);
        if (!hit) break; by = hit.y - h - u * 2;
      }
      by = Math.max(2, by);
      placed.push({ x: bx, y: by, w, h });
      const a = Math.min(1, c.bt / 0.4);
      g!.globalAlpha = a;
      g!.fillStyle = INK; g!.fillRect(bx + u, by - u, w - 2 * u, h + 2 * u); g!.fillRect(bx - u, by + u, w + 2 * u, h - 2 * u); g!.fillRect(bx, by, w, h);
      g!.fillStyle = PAPER; g!.fillRect(bx + u, by, w - 2 * u, h); g!.fillRect(bx, by + u, w, h - 2 * u);
      const tx = Math.round(Math.max(bx + 3 * u, Math.min(bx + w - 6 * u, c.x * k - u * 2)));
      g!.fillStyle = INK; g!.fillRect(tx - u, by + h, 5 * u, 2 * u); g!.fillRect(tx, by + h + 2 * u, 3 * u, u);
      g!.fillStyle = PAPER; g!.fillRect(tx, by + h - u, 3 * u, 2 * u); g!.fillRect(tx + u, by + h + u, u, u);
      g!.fillStyle = INK; g!.textBaseline = 'middle'; g!.fillText(text, bx + 6 * u, by + h / 2 + u * 0.5);
      g!.globalAlpha = 1;
    }
  }

  // ---- taille : facteur entier dès que la place le permet ----
  function fit(): void {
    const cs = getComputedStyle(box);
    const avail = Math.max(1, box.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0'));
    const dpr = window.devicePixelRatio || 1, dev = avail * dpr;
    const k = Math.max(1, Math.floor(dev / W));
    if (k !== kpx || cv.width !== W * k) { kpx = k; cv.width = W * k; cv.height = H * k; }
    const css = dev >= W ? (W * k) / dpr : avail;
    cv.style.width = `${css}px`; cv.style.height = `${(css * H) / W}px`;
    draw(clock);
  }

  // ---- pointeur et clavier ----
  function hitAt(ev: MouseEvent): string {
    const r = cv.getBoundingClientRect(); if (!r.width) return '';
    const lx = ((ev.clientX - r.left) / r.width) * W, ly = ((ev.clientY - r.top) / r.height) * H;
    let best = '', by = -1;
    for (const id of order) {
      const c = cats.get(id); if (!c) continue;
      const top = c.pose === 'nap' ? c.y - 13 : c.pose === 'sign' ? c.y - 36 : c.y - 22;
      if (lx >= c.x - 8 && lx <= c.x + 10 && ly >= top && ly <= c.y + 8 && c.y > by) { best = id; by = c.y; }
    }
    return best;
  }
  const onMove = (ev: MouseEvent): void => { const h = hitAt(ev); if (h !== hover) { hover = h; cv.classList.toggle('of-on', !!h); if (reduced()) draw(clock); } };
  const onLeave = (): void => { if (hover) { hover = ''; cv.classList.remove('of-on'); if (reduced()) draw(clock); } };
  const onClick = (ev: MouseEvent): void => { const h = hitAt(ev); if (h && onPick) onPick(h); };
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
    if (rm || readAcc >= 0.3) { readAcc = 0; read(); }
    update(dt);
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
    cv.removeEventListener('keydown', onKey); cv.removeEventListener('focus', onFocus); cv.removeEventListener('blur', onBlur);
    box.remove();
  };
}
