// Petite boîte à outils d'interface : icônes, menus, fenêtres modales, toasts, formats.
import { esc } from '../lib/markdown.ts';

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** Premier élément correspondant, ou null. */
export const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document): T | null => r.querySelector<T>(s);
/** Élément qui doit exister : une absence est une erreur de programmation, signalée clairement. */
export function need<T extends Element = HTMLElement>(s: string, r: ParentNode = document): T {
  const x = r.querySelector<T>(s);
  if (!x) throw new Error(`Élément introuvable : ${s}`);
  return x;
}
export const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document): T[] => [...r.querySelectorAll<T>(s)];
export function el<T extends HTMLElement = HTMLElement>(html: string): T {
  const t = document.createElement('template'); t.innerHTML = html.trim();
  const x = t.content.firstElementChild;
  if (!x) throw new Error('Gabarit HTML vide');
  return x as T;
}
/** Cible d'un événement, en tant qu'élément HTML (pour les clics délégués). */
/** Dernier HTML écrit par `paintIfChanged`, par élément (oublié avec l'élément), avec le premier nœud et le nombre
 *  d'enfants obtenus : une écriture faite à côté (innerHTML direct) remplace ces nœuds et force le prochain rendu. */
const painted = new WeakMap<Element, { html: string; first: ChildNode | null; count: number }>();
/** Le HTML tel qu'on le compare d'un rendu à l'autre : les chats (`catface.face`) portent des identifiants SVG neufs à
 *  chaque rendu (dégradé, masque), qui ne changent rien à l'image. Sans ça, tout bloc qui montre un chat serait redessiné
 *  à chaque relecture : pli « Lire la suite » refermé, sélection perdue. */
export const drawKey = (html: string): string => html.includes('cf') ? html.replace(/(id="|url\(#)cf[0-9a-z]+(?=[glhm]["\)])/g, '$1cf') : html;
/** Écrit `html` dans `node` seulement s'il diffère de la dernière écriture : un rendu périodique identique ne coûte
 *  ni analyse HTML, ni mise en page, et garde survol, focus et sélection. Vrai si le contenu a été remplacé. */
export function paintIfChanged(node: Element, html: string): boolean {
  const p = painted.get(node), key = drawKey(html);
  if (p && p.html === key && p.first === node.firstChild && p.count === node.childNodes.length) return false;
  node.innerHTML = html; painted.set(node, { html: key, first: node.firstChild, count: node.childNodes.length });
  return true;
}
/** Aligne les enfants de `a` sur ceux de `b` en gardant les nœuds existants (clé : `data-who`, `data-k`) : un élément
 *  inchangé n'est pas recréé, donc ses animations (pastille qui clignote, visage) ne repartent pas de zéro. */
function morph(a: Element, b: Element): void {
  const keyOf = (n: Node): string => n instanceof Element ? n.getAttribute('data-who') ?? n.getAttribute('data-k') ?? '' : '';
  const same = (x: Node, y: Node): boolean => x.nodeType === y.nodeType && (x instanceof Element ? y instanceof Element && x.localName === y.localName && x.namespaceURI === y.namespaceURI && keyOf(x) === keyOf(y) : true);
  const want = Array.from(b.childNodes);
  let cur: ChildNode | null = a.firstChild;
  for (const w of want) {
    let hit: ChildNode | null = cur;
    const k = keyOf(w);
    if (k && !(hit && same(hit, w))) { hit = null; for (let n = cur; n; n = n.nextSibling) if (same(n, w)) { hit = n; break; } }
    if (!hit || !same(hit, w)) { a.insertBefore(w.cloneNode(true), cur); continue; }
    if (hit !== cur) a.insertBefore(hit, cur);
    cur = hit.nextSibling;
    if (w instanceof Element && hit instanceof Element) {
      // Un pli ouvert par l'utilisateur (« Lire la suite », compte rendu) le reste : `open` est son état, pas celui du rendu.
      for (const at of Array.from(hit.attributes)) if (!w.hasAttribute(at.name) && !(at.name === 'open' && hit.localName === 'details')) hit.removeAttribute(at.name);
      for (const at of Array.from(w.attributes)) if (hit.getAttribute(at.name) !== at.value) hit.setAttribute(at.name, at.value);
      morph(hit, w);
    } else if (hit.nodeValue !== w.nodeValue) hit.nodeValue = w.nodeValue;
  }
  while (cur) { const n = cur.nextSibling; cur.remove(); cur = n; }
}
/** Met l'élément `el` à l'image de `next` sur place (attributs, puis enfants) au lieu de le remplacer : ses animations
 *  CSS (chat, pastille, visage) continuent sans repartir de zéro. Les classes que `keep` retient (posées après le rendu,
 *  comme une entrée en cours) restent. */
export function morphInto(el: Element, next: Element, keep: (cls: string) => boolean = () => false): void {
  const kept = Array.from(el.classList).filter(keep);
  for (const at of Array.from(el.attributes)) if (!next.hasAttribute(at.name) && !(at.name === 'open' && el.localName === 'details')) el.removeAttribute(at.name);
  for (const at of Array.from(next.attributes)) if (el.getAttribute(at.name) !== at.value) el.setAttribute(at.name, at.value);
  for (const c of kept) el.classList.add(c);
  morph(el, next);
}
/** Comme `paintIfChanged`, mais met le DOM à jour sur place au lieu de le remplacer : pour les zones qui changent
 *  souvent et portent des animations ou un défilement (colonne Équipe du Salon). */
export function morphIfChanged(node: Element, html: string): boolean {
  const p = painted.get(node), key = drawKey(html);
  if (p && p.html === key && p.first === node.firstChild && p.count === node.childNodes.length) return false;
  const t = document.createElement('template'); t.innerHTML = html;
  const box = document.createElement(node.localName);
  box.append(t.content);
  morph(node, box);
  painted.set(node, { html: key, first: node.firstChild, count: node.childNodes.length });
  return true;
}
export const target = (e: Event): HTMLElement => (e.target instanceof Element ? e.target : document.body) as HTMLElement;

const I: Record<string, string> = {
  'bold': '<path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/>',
  'italic': '<line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/>',
  'underline': '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" y1="20" x2="20" y2="20"/>',
  'strike': '<path d="M16 4H9a3 3 0 0 0-2.8 4"/><path d="M8 20h7a3 3 0 0 0 2.8-4"/><line x1="4" y1="12" x2="20" y2="12"/>',
  'highlight': '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  'heading': '<path d="M6 12h12"/><path d="M6 20V4"/><path d="M18 20V4"/>',
  'ul': '<line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  'ol': '<line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  'task': '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4"/><line x1="13" y1="6" x2="21" y2="6"/><line x1="13" y1="12" x2="21" y2="12"/><line x1="13" y1="18" x2="21" y2="18"/>',
  'quote': '<path d="M4 21v-6a4 4 0 0 1 4-4h1"/><path d="M4 11V6h5v5"/><path d="M14 21v-6a4 4 0 0 1 4-4h1"/><path d="M14 11V6h5v5"/>',
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M2.5 12h2M19.5 12h2M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  notes: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8.5h5M9.5 13h5.5M9.5 16.5h5.5"/>',
  inbox: '<path d="M3.5 13.5l3-8.5h11l3 8.5v5.5h-17z"/><path d="M3.5 13.5h5l1 2.5h5l1-2.5h5"/>',
  hourglass: '<path d="M7 3.5h10M7 20.5h10M8.5 3.5v3.5L12 12l3.5-5V3.5M8.5 20.5V17L12 12l3.5 5v3.5"/>',
  trash: '<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 13h9l1-13M9.5 7V4.5h5V7"/>',
  dash: '<rect x="3.5" y="3.5" width="7" height="9" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.8"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.8"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.8"/>',
  chart: '<path d="M4 4v14a2 2 0 002 2h14"/><path d="M8 15.5v-4M12 15.5V8M16 15.5v-6"/>',
  activity: '<path d="M3.5 12.5h3.8l2.4-6.5 4.4 12 2.6-5.5h3.8"/>',
  chat: '<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-9l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z"/>',
  graph: '<circle cx="6" cy="7" r="2.3"/><circle cx="18" cy="9" r="2.3"/><circle cx="11" cy="18" r="2.3"/><path d="M8.3 7.4l7.4 1.2M7 9.1l3 6.8M16.5 10.8l-4 5.4"/>',
  hash: '<path d="M5 9h14M5 15h14M10 4.5L8 19.5M16 4.5l-2 15"/>',
  compose: '<path d="M11.5 5H5v14h14v-6.5"/><path d="M18.3 3.7a1.9 1.9 0 012.7 2.7l-9 9-3.6.9.9-3.6z"/>',
  search: '<circle cx="11" cy="11" r="6.3"/><path d="M15.8 15.8l4.7 4.7"/>',
  lock: '<rect x="5" y="11" width="14" height="9.5" rx="2.2"/><path d="M8.2 11V8a3.8 3.8 0 017.6 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="9.5" rx="2.2"/><path d="M8.2 11V8a3.8 3.8 0 017.3-1.5"/>',
  history: '<path d="M4 12a8 8 0 102.5-5.8L4 8.5"/><path d="M4 4.5v4h4M12 8v4.3l2.8 1.8"/>',
  pin: '<path d="M9 4h6l-.8 5.5L17 12.5v2H7v-2l2.8-3z"/><path d="M12 14.5v6"/>',
  more: '<circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  sidebar: '<rect x="3" y="5" width="18" height="14" rx="2.8"/><path d="M9 5v14"/>',
  focus: '<path d="M4.5 9V4.5H9M19.5 9V4.5H15M4.5 15v4.5H9M19.5 15v4.5H15"/>',
  bolt: '<path d="M13 2.5L5.5 13.5h5.5l-1 8 7.5-11H12z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  pencil: '<path d="M4.5 19.5l1-4L16.6 4.4a2 2 0 012.9 2.9L8.5 18.5z"/>',
  split: '<rect x="3" y="5" width="18" height="14" rx="2.8"/><path d="M12 5v14"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  upload: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19.5h14"/>',
  back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  camera: '<path d="M4 9a2 2 0 012-2h2.1l1.5-2.2h4.8L15.9 7H18a2 2 0 012 2v8.5a2 2 0 01-2 2H6a2 2 0 01-2-2z"/><circle cx="12" cy="13" r="3.4"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.6"/><circle cx="9" cy="10" r="1.7"/><path d="M20.5 15.5l-4.8-4.6-8.7 8.6"/>',
  crop: '<path d="M7 3.5V17h13.5M3.5 7H17v13.5"/>',
  film: '<rect x="4.5" y="3.5" width="15" height="17" rx="2.4"/><path d="M8.5 3.5v17M15.5 3.5v17M4.5 8h4M4.5 12h4M4.5 16h4M15.5 8h4M15.5 12h4M15.5 16h4"/>',
  frame: '<rect x="7" y="3" width="10" height="18" rx="2.4"/><path d="M10.5 18h3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  type: '<path d="M5.5 7V5h13v2M12 5v14M9.5 19h5"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  layers: '<path d="M12 4 3.5 8.5 12 13l8.5-4.5z"/><path d="M3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5"/>',
  github: '<path d="M9.5 20.5v-3c-3.5 1-4.5-1.5-5.5-2M14.5 20.5v-3.2c0-1 .1-1.6-.5-2.3 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 00-1.3-3.2 4.2 4.2 0 00-.1-3.2s-1-.3-3.4 1.3a11.8 11.8 0 00-6 0C6.3 2.3 5.3 2.6 5.3 2.6a4.2 4.2 0 00-.1 3.2A4.6 4.6 0 004 9c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2.3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3"/>',
  list: '<path d="M8.5 7h11M8.5 12h11M8.5 17h11"/><circle cx="4.5" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="17" r="1" fill="currentColor" stroke="none"/>',
  board: '<rect x="3.5" y="4.5" width="5" height="15" rx="1.5"/><rect x="9.5" y="4.5" width="5" height="10" rx="1.5"/><rect x="15.5" y="4.5" width="5" height="12.5" rx="1.5"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 014.9.7c0 1.7-2.5 2.2-2.5 3.6M12 16.8h.01"/>',
  folder: '<path d="M3.5 7.5a2 2 0 012-2h4l2 2h7a2 2 0 012 2v7.5a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/>',
  code: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5l-3 14"/>',
  terminal: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7 9.5l3 2.5-3 2.5M12.5 15h4.5"/>',
  pr: '<circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="18.5" r="2"/><path d="M6.5 7.5v9M17.5 16.5V10a3 3 0 00-3-3H11M13 5l-2 2 2 2"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
  moon: '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  restore: '<path d="M4 12a8 8 0 102.5-5.8L4 8.5"/><path d="M4 4.5v4h4"/>',
  gamepad: '<path d="M7.5 7h9a5 5 0 0 1 4.9 4l.9 4.6a2.6 2.6 0 0 1-4.6 2.1L16 15.5H8l-1.7 2.2a2.6 2.6 0 0 1-4.6-2.1l.9-4.6a5 5 0 0 1 4.9-4z"/><path d="M8 10v3M6.5 11.5h3M15.5 10.5h.01M17.5 12.5h.01"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7.5 14h9"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.5a2 2 0 00-2-2h-7a2 2 0 00-2 2v7a2 2 0 002 2h2"/>',
  home: '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-5.5h-5V20H4z"/>',
  bot: '<circle cx="6" cy="6.5" r="2.5"/><circle cx="18" cy="17.5" r="2.5"/><path d="M8.5 6.5H14a4 4 0 014 4V15"/><path d="M15.6 12.6L18 15l2.4-2.4"/>',
  star: '<path d="M12 3.8l2.5 5.1 5.6.8-4.05 3.95.95 5.6L12 16.6l-5 2.65.95-5.6L3.9 9.7l5.6-.8z"/>',
  sparkle: '<path d="M4.5 6.5a2 2 0 012-2h11a2 2 0 012 2v8a2 2 0 01-2 2H11l-4.5 3.5V16.5a2 2 0 01-2-2z"/><path d="M9 10.5h.01M12 10.5h.01M15 10.5h.01"/>',
  db: '<ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8"/>',
  shield: '<path d="M12 3.5l7 2.8v5.4c0 4.4-3 7.6-7 8.8-4-1.2-7-4.4-7-8.8V6.3z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
  key: '<circle cx="8" cy="15" r="3.8"/><path d="M10.7 12.3L19 4M16 7l2.5 2.5M14 9l2 2"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
  desktop: '<rect x="2.5" y="4" width="19" height="12.5" rx="1.8"/><path d="M9 20.5h6M12 16.5v4"/>',
  devices: '<rect x="2.5" y="5" width="13" height="9.5" rx="1.5"/><path d="M1.5 18h15"/><rect x="17" y="8" width="5.5" height="11" rx="1.3"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  next: '<path d="M6 5.5v13l9.5-6.5zM18 5.5v13"/>',
  prev: '<path d="M18 5.5v13L8.5 12zM6 5.5v13"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  music: '<path d="M9 17.5V5.5l10-2v12"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
  container: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  kube: '<path d="M12 3 19.8 7.5v9L12 21l-7.8-4.5v-9z"/><circle cx="12" cy="12" r="2.2"/><path d="M12 6.5v3.3M12 14.2v3.3M7.2 9.2l2.9 1.7M13.9 13.1l2.9 1.7M7.2 14.8l2.9-1.7M13.9 10.9l2.9-1.7"/>',
  shop: '<path d="M5 8.5h14l-1 11.5H6z"/><path d="M9 8.5V7a3 3 0 016 0v1.5"/>',
  cpu: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><rect x="10" y="10" width="4" height="4" rx=".5"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
  server: '<rect x="4" y="4.5" width="16" height="6" rx="1.5"/><rect x="4" y="13.5" width="16" height="6" rx="1.5"/><path d="M7.5 7.5h.01M7.5 16.5h.01"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 11-2.2-5.3L19.5 9"/><path d="M19.5 4.5V9H15"/>',
  linear: '<path d="M4.2 13.6l6.2 6.2M3.6 10.2l10.2 10.2M4.8 6.9l12.3 12.3M7.5 4.5l12 12M11 3.6l9.4 9.4"/>',
  figma: '<path d="M9 3h3v6H9a3 3 0 010-6zM12 3h3a3 3 0 010 6h-3zM9 9h3v6H9a3 3 0 010-6zM9 15h3v3a3 3 0 11-3-3z"/><circle cx="15" cy="12" r="3"/>',
  plug: '<path d="M9 3.5v4M15 3.5v4M6.5 7.5h11v3.5a5.5 5.5 0 01-11 0zM12 16.5v4"/>',
  share: '<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8M5.5 12v7.5h13V12"/>',
  chevron: '<path d="M8 10l4 4 4-4"/>',
  chevronRight: '<path d="M10 8l4 4-4 4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  palette: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M12 3.5a8.5 8.5 0 010 17"/>',
  journal: '<path d="M5 6.5h14M5 12h9M5 17.5h6"/><circle cx="17.5" cy="16" r="3"/><path d="M17.5 14.6V16l.9.7"/>',
  database: '<ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6"/>',
};
// Marque : un cercle vermillon, un signet incliné découpé en creux (reprend l'icône de l'application).
export const logo = () => `<svg class="logo" viewBox="0 0 20 20" aria-hidden="true"><circle cx="4.2" cy="10" r="2.7" fill="currentColor"/><rect x="10" y="1" width="2.4" height="18" rx="1.2" fill="#F04A23"/></svg>`;
export const icon = (name: string): string => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[name] || ''}</svg>`;
/** Icône « Agents » (rail, barre d'onglets du téléphone) : une tête de chat, puisque les agents sont des chats (10 déc. 2026,
 *  « enlève le robot et mets un chat »). Même silhouette que la cheffe d'équipe du Salon (oreilles pointues, `ui/catface.ts`),
 *  en volume : dessous plus sombre, dégradé court tiré d'une seule teinte (`--ag-c`, couleur courante par défaut ; tons et
 *  survol : css/rail.css, préfixe agi-), intérieur des oreilles, yeux à reflet, truffe. `key` rend l'identifiant du dégradé
 *  unique par emplacement ET stable d'un rendu à l'autre (`paintIfChanged` ne redessine pas un rail identique). */
const CAT_HEAD = 'M50 37C56 37 61 38 65 40L73.6 27.4C75.6 24.8 79 25.8 79.2 29L80 46.6C81.6 50.2 82 53.6 82 57C82 69.6 68 78 50 78S18 69.6 18 57C18 53.6 18.4 50.2 20 46.6L20.8 29C21 25.8 24.4 24.8 26.4 27.4L35 40C39 38 44 37 50 37Z';
export const agentIcon = (key: string): string => {
  const id = `agi-${key.replace(/[^\w-]/g, '')}`;
  return `<svg class="ic agi" viewBox="0 0 24 24" aria-hidden="true"><defs>`
    + `<linearGradient id="${id}-f" x1="0" y1="0" x2="0" y2="1"><stop class="agi-s1" offset="0"/><stop class="agi-s2" offset=".72"/></linearGradient></defs>`
    + '<ellipse class="agi-floor" cx="12" cy="21.9" rx="6.6" ry="1.1"/><g class="agi-body" transform="translate(12 11.1) scale(.33) translate(-50 -51.5)">'
    + `<path class="agi-lo" transform="translate(0 4.6)" d="${CAT_HEAD}"/><path fill="url(#${id}-f)" d="${CAT_HEAD}"/>`
    + '<path class="agi-ear" d="M25 33.6L31.4 41.4L24.2 44.8ZM75 33.6L68.6 41.4L75.8 44.8Z"/>'
    + '<path class="agi-shine" d="M31.5 45.4C37 42 43.5 40.8 49 41"/>'
    + '<ellipse class="agi-eye" cx="39" cy="58" rx="4.9" ry="6"/><ellipse class="agi-eye" cx="61" cy="58" rx="4.9" ry="6"/>'
    + '<circle class="agi-gloss" cx="40.9" cy="55.6" r="1.7"/><circle class="agi-gloss" cx="62.9" cy="55.6" r="1.7"/>'
    + '<path class="agi-nose" d="M47.4 65.6H52.6L50 68.6Z"/><path class="agi-mouth" d="M45.6 71Q47.8 73.2 50 71Q52.2 73.2 54.4 71"/></g></svg>';
};

// Raccourcis : 'mod+shift+k' -> ⇧⌘K sur Mac, Ctrl+Shift+K ailleurs.
export function keys(combo?: string): string {
  if (!combo) return '';
  const p = combo.split('+'), key = p.pop() ?? '';
  const k = key === 'enter' ? (isMac ? '↵' : 'Entrée') : key === 'esc' ? (isMac ? 'esc' : 'Échap') : key.toUpperCase();
  if (isMac) return ['ctrl', 'alt', 'shift', 'mod'].filter(m => p.includes(m)).map(m => (({ ctrl: '⌃', alt: '⌥', shift: '⇧', mod: '⌘' } as Record<string, string>)[m])).join('') + k;
  return [...['mod', 'ctrl', 'alt', 'shift'].filter(m => p.includes(m)).map(m => (({ mod: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Maj' } as Record<string, string>)[m])), k].join('+');
}
export const kbd = (combo?: string): string => combo ? `<kbd>${esc(keys(combo))}</kbd>` : '';

export function matches(e: KeyboardEvent, combo: string): boolean {
  const p = combo.split('+'), key = p.pop();
  const mod = isMac ? e.metaKey : e.ctrlKey, ctrl = isMac ? e.ctrlKey : false;
  if (p.includes('mod') !== mod || p.includes('shift') !== e.shiftKey || p.includes('alt') !== e.altKey || (isMac && p.includes('ctrl') !== ctrl)) return false;
  const code = e.code || '';
  const k = e.altKey && code.startsWith('Key') ? code.slice(3).toLowerCase() : (e.key || '').toLowerCase();
  return k === key;
}

// ---------- Dates ----------
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export function rel(ts: number): string {
  const d = new Date(ts), now = new Date(), diff = now.getTime() - d.getTime();
  if (diff < 60e3) return 'à l’instant';
  if (diff < 3600e3) return `il y a ${Math.floor(diff / 60e3)} min`;
  if (sameDay(d, now)) return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (sameDay(d, new Date(now.getTime() - 864e5))) return 'hier';
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}
export function until(ts: number): string {
  const s = (ts - Date.now()) / 1000;
  if (s <= 0) return 'expirée';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} j`;
}
export const full = (ts: number): string => new Date(ts).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

// ---------- Calques (menus, modales) : Échap ferme toujours celui du dessus ----------
export interface Layer { node: HTMLElement; close(fromStack?: boolean): void }
const stack: Layer[] = [];
export const topLayer = (): Layer | undefined => stack[stack.length - 1];
export function closeTop(): boolean { const l = stack.pop(); if (l) l.close(true); return !!l; }
function pushLayer(node: HTMLElement, onClose?: () => void): Layer {
  const prev = document.activeElement as HTMLElement | null;
  const layer: Layer = { node, close(fromStack) {
    if (!fromStack) { const i = stack.indexOf(layer); if (i < 0) return; stack.splice(i, 1); }
    node.remove(); onClose?.(); if (prev && prev.isConnected) prev.focus({ preventScroll: true });
  } };
  stack.push(layer); need('#layer').append(node);
  return layer;
}

export type MenuItem = '-' | { label: string; run?: () => unknown; icon?: string; hint?: string; keys?: string; danger?: boolean; checked?: boolean };
export function menu(anchor: Element | { x: number; y: number }, items: MenuItem[]): Layer {
  if (topLayer()?.node.classList.contains('menu-backdrop')) closeTop();
  const node = el(`<div class="menu-backdrop"><div class="menu" role="menu">${items.map((it, i) => it === '-' ? '<div class="menu-sep"></div>'
    : it.label && !it.run ? `<div class="menu-label">${esc(it.label)}</div>`
    : `<button role="menuitem" class="menu-item${it.danger ? ' danger' : ''}" data-i="${i}">${it.checked !== undefined ? `<span class="menu-check">${it.checked ? icon('check') : ''}</span>` : it.icon ? icon(it.icon) : ''}<span class="menu-text">${esc(it.label)}</span>${it.hint ? `<span class="menu-hint">${esc(it.hint)}</span>` : ''}${kbd(it.keys)}</button>`).join('')}</div></div>`);
  const layer = pushLayer(node);
  const m = node.firstElementChild as HTMLElement;
  const isEl = anchor instanceof Element;
  const r = isEl ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const w = m.offsetWidth, h = m.offsetHeight;
  let x = isEl ? r.right - w : r.left; if (x < 8) x = Math.min(r.left, innerWidth - w - 8);
  let y = r.bottom + 6; if (y + h > innerHeight - 8) y = Math.max(8, r.top - h - 6);
  m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px'; m.style.top = y + 'px';
  node.addEventListener('mousedown', e => { if (e.target === node) { e.preventDefault(); layer.close(); } });
  node.addEventListener('contextmenu', e => { e.preventDefault(); if (e.target === node) layer.close(); });
  const btns = $$('.menu-item', m);
  m.addEventListener('click', e => { const b = target(e).closest<HTMLElement>('.menu-item'); if (!b) return; layer.close(); const it = items[Number(b.dataset.i)]; if (it && it !== '-') void it.run?.(); });
  m.addEventListener('mousemove', e => target(e).closest<HTMLElement>('.menu-item')?.focus({ preventScroll: true }));
  m.addEventListener('keydown', e => {
    const i = btns.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
    if (e.key === 'Tab') e.preventDefault();
  });
  m.tabIndex = -1; m.focus({ preventScroll: true });
  return layer;
}

/** Petit calque libre ancré sous un élément (sélecteur d'icône…) : même entrée et même fermeture qu'un menu
 *  (clic dehors, Échap). `panel` est le contenu, déjà rendu ; l'appelant y branche ses écouteurs. */
export function popover(anchor: Element, html: string, cls = ''): Layer & { panel: HTMLElement } {
  if (topLayer()?.node.classList.contains('menu-backdrop')) closeTop();
  const node = el(`<div class="menu-backdrop"><div class="menu ${cls}" role="dialog">${html}</div></div>`);
  const layer = pushLayer(node), m = node.firstElementChild as HTMLElement;
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  let y = r.bottom + 6; if (y + h > innerHeight - 8) y = Math.max(8, r.top - h - 6);
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px'; m.style.top = y + 'px';
  m.style.setProperty('--mo-ox', `${Math.round(r.left + r.width / 2 - Math.max(8, Math.min(r.left, innerWidth - w - 8)))}px`); m.style.setProperty('--mo-oy', y > r.top ? '0' : '100%');
  node.addEventListener('mousedown', e => { if (e.target === node) { e.preventDefault(); layer.close(); } });
  m.tabIndex = -1; m.focus({ preventScroll: true });
  return Object.assign(layer, { panel: m });
}

export interface Modal { node: HTMLElement; body: HTMLElement; close: () => void }
export function modal({ title, html, cls = '', onClose }: { title?: string; html: string; cls?: string; onClose?: () => void }): Modal {
  const node = el(`<div class="backdrop"><div class="modal ${cls}" role="dialog" aria-modal="true">${title ? `<h3 class="modal-title">${esc(title)}</h3>` : ''}<div class="modal-body">${html}</div></div></div>`);
  const layer = pushLayer(node, onClose);
  node.addEventListener('mousedown', e => { if (e.target === node) layer.close(); });
  node.addEventListener('keydown', e => { // garde le focus dans la fenêtre
    if (e.key !== 'Tab') return;
    const f = $$('button, input, textarea, select, [tabindex]:not([tabindex="-1"])', node).filter(x => !(x as HTMLButtonElement).disabled && x.offsetParent);
    if (!f.length) return;
    const i = f.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1]?.focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0]?.focus(); }
  });
  ($('[autofocus]', node) || $('input, textarea, button', node))?.focus();
  return { node, body: need('.modal-body', node), close: () => layer.close() };
}

export function confirmBox({ title, text, ok = 'OK', danger = false }: { title: string; text: string; ok?: string; danger?: boolean }): Promise<boolean> {
  return new Promise<boolean>(res => {
    let done = false;
    const m = modal({ title, cls: 'small', html: `<p class="modal-text">${esc(text)}</p><div class="modal-actions"><button class="btn" data-x>Annuler</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok autofocus>${esc(ok)}</button></div>`, onClose: () => { if (!done) res(false); } });
    need('[data-x]', m.node).onclick = () => m.close();
    need('[data-ok]', m.node).onclick = () => { done = true; m.close(); res(true); };
  });
}

export function toast(text: string, action?: { label: string; run: () => unknown }): void {
  const t = el(`<div class="toast"><span>${esc(text)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}</div>`);
  if (action) need('button', t).onclick = () => { t.remove(); void action.run(); };
  need('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 250); }, action ? 6000 : 3200);
}

export function download(name: string, blob: Blob | string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob instanceof Blob ? blob : new Blob([blob], { type: 'text/plain;charset=utf-8' }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Message lisible d'une erreur attrapée (une exception peut être n'importe quelle valeur). */
export const errMsg = (e: unknown): string => e instanceof Error ? e.message : String(e);
/** Attribut data-* numérique (numéro de ligne, index) : NaN s'il manque. */
export const num = (el: HTMLElement | null | undefined, key: string): number => Number(el?.dataset[key] ?? NaN);

// ---------- Petites touches de couleur ----------
/** Palette discrète (les teintes sont définies en CSS, pour les thèmes clair et sombre). */
export const HUES = ['blue', 'green', 'amber', 'violet', 'pink', 'teal', 'orange', 'indigo'] as const;
/** Teinte stable pour un nom (tag, personne, dépôt) : toujours la même couleur pour le même nom. */
export function hue(name: string): string {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length] ?? 'blue';
}
/** Pastille avec l'initiale d'une personne, colorée selon son nom. */
export const avatar = (name: string): string => {
  const n = name.trim();
  return n ? `<span class="av" style="--c:var(--c-${hue(n)})" title="${esc(n)}" aria-hidden="true">${esc(n.charAt(0).toUpperCase())}</span>` : '';
};
