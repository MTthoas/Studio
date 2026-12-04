// Chats des profils du Salon : une tête de chat en silhouette, sans fond, en dégradé (styles css/catface.css, préfixe cf-).
// Contrat (voir le tableau d'équipe) : face(seed, mood, o) rend un <svg class="cf cf-<humeur> …"> qui remplit son parent et prend la couleur --c héritée.
// salon.ts change l'humeur à chaud en remplaçant la classe `cf cf-idle` : chaque humeur est donc rendue par le CSS, tout est dans le balisage.
//
//   face(seed, mood, {look})  le balisage. Même seed = même chat : le prénom choisit, par hachage stable, la forme des oreilles
//                             (pointues, douces, courtes), une marque (aucune, pointe d'oreille, point frontal) et la teinte (cf-t0…2).
//                             Humeurs : yeux (pastilles, trait concentré, grands yeux, sourire, yeux clos) et liseré qui suit la tête
//                             (travail : un trait qui tourne ; attente : ambré qui pulse ; terminé : pastille verte ; veille : gris éteint).
//   init()                    une écoute du pointeur (une seule fois) : les svg rendus avec `look` suivent le regard.
//
// Boucles : seulement sous un ancêtre `.cf-live` ou au survol du parent direct ; un ancêtre `.cf-hop` joue un saut, une fois.
import * as motion from './motion.ts';

export type Mood = 'idle' | 'work' | 'ask' | 'done' | 'sleep';

const hash = (s: string): number => {
  let h = 2166136261;
  for (const ch of s) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return h >>> 0;
};

const EARS = ['pointy', 'soft', 'short'] as const;
const MARKS = ['none', 'tip', 'dot'] as const;

// La cheffe d'équipe garde une allure fixe : oreilles pointues, sans marque, teinte de base.
const FIXED: Record<string, number[]> = { moka: [0, 0, 0] };

/** Les trois choix (oreilles, marque, teinte) tirés du prénom. */
function traits(seed: string): number[] {
  const k = seed.trim().toLowerCase();
  if (FIXED[k]) return FIXED[k];
  const h = hash(k);
  return [h % 3, (h >>> 7) % 3, (h >>> 14) % 3];
}

// Tête d'une seule forme, oreilles comprises, sur une grille de 100 ; HEAD la cadre pour qu'elle remplisse la case.
const HEADS: Record<string, string> = {
  pointy: 'M50 37C56 37 61 38 65 40L73.6 27.4C75.6 24.8 79 25.8 79.2 29L80 46.6C81.6 50.2 82 53.6 82 57C82 69.6 68 78 50 78S18 69.6 18 57C18 53.6 18.4 50.2 20 46.6L20.8 29C21 25.8 24.4 24.8 26.4 27.4L35 40C39 38 44 37 50 37Z',
  soft: 'M50 37C56 37 61 38 65 40C68 33 72 28.4 76 28.4C79 28.4 80 31.6 80 36L80.4 46.6C81.8 50.2 82 53.6 82 57C82 69.6 68 78 50 78S18 69.6 18 57C18 53.6 18.2 50.2 19.6 46.6L20 36C20 31.6 21 28.4 24 28.4C28 28.4 32 33 35 40C39 38 44 37 50 37Z',
  short: 'M50 37C56 37 61 38 65 40L72.4 33C74.6 31 77.8 32 78.2 35L80 46.6C81.6 50.2 82 53.6 82 57C82 69.6 68 78 50 78S18 69.6 18 57C18 53.6 18.4 50.2 20 46.6L21.8 35C22.2 32 25.4 31 27.6 33L35 40C39 38 44 37 50 37Z',
};
const HEAD = 'translate(50 52) scale(1.42) translate(-50 -53)';

// Un œil : pastille (repos, attente avec reflet), trait (travail), arc (terminé), trait clos (veille) ; le CSS montre le bon.
const eye = (x: number): string =>
  `<g class="cf-eye" transform="translate(${x} 58)"><g class="cf-lid"><g class="cf-eo"><ellipse rx="3.6" ry="4.6"/><circle class="cf-hl" cx="1.4" cy="-1.7" r="1.2"/></g></g>` +
  '<rect class="cf-pill" x="-4.6" y="-1.9" width="9.2" height="3.8" rx="1.9"/>' +
  '<path class="cf-ec cf-ec-up" d="M-4.4 1.6C-2-3.2 2-3.2 4.4 1.6"/><path class="cf-ec cf-ec-dn" d="M-4.4 0H4.4"/></g>';

// Identifiants de dégradés, masques et découpes : uniques par rendu, sinon deux chats de couleurs différentes partageraient le premier.
let uid = 0;

export function face(seed: string, mood: Mood = 'idle', o: { look?: boolean } = {}): string {
  const [e, k, t] = traits(seed);
  const ear = EARS[e], mark = MARKS[k], d = HEADS[ear], id = `cf${(uid++).toString(36)}`;
  const cls = `cf cf-${mood} cf-e-${ear} cf-m-${mark} cf-t${t}`;
  const marks = mark === 'tip' ? `<path class="cf-mk" clip-path="url(#${id}h)" d="M66 25H86V44Z"/>` : mark === 'dot' ? '<circle class="cf-mk" cx="50" cy="44" r="2.2"/>' : '';
  return `<svg class="${cls}"${o.look ? ' data-look' : ''} viewBox="0 0 100 100" aria-hidden="true"><defs>` +
    `<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop class="cf-s1" offset="0"/><stop class="cf-s2" offset="1"/></linearGradient>` +
    `<radialGradient id="${id}l" cx=".3" cy=".15" r=".85"><stop offset="0" stop-color="#fff" stop-opacity=".32"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="${id}h"><path d="${d}"/></clipPath>` +
    `<mask id="${id}m" maskUnits="userSpaceOnUse" x="-30" y="-30" width="160" height="160"><rect x="-30" y="-30" width="160" height="160" fill="#fff"/><path d="${d}" fill="#000" stroke="#000" stroke-width="3" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></mask></defs>` +
    `<g class="cf-all"><g class="cf-look"><g transform="${HEAD}">` +
    `<g class="cf-rim" mask="url(#${id}m)"><path class="cf-track" d="${d}" vector-effect="non-scaling-stroke"/><path class="cf-trail" d="${d}" pathLength="100" vector-effect="non-scaling-stroke"/></g>` +
    `<g class="cf-head"><path class="cf-shade" d="${d}" transform="translate(0 3.5)"/><path d="${d}" fill="url(#${id}g)"/><path d="${d}" fill="url(#${id}l)"/>` +
    `${marks}<g class="cf-blush" clip-path="url(#${id}h)"><circle cx="75" cy="33" r="5.5"/><circle cx="25" cy="33" r="5.5"/></g>` +
    '<g class="cf-cheek"><ellipse cx="29.5" cy="66" rx="4.5" ry="2.6"/><ellipse cx="70.5" cy="66" rx="4.5" ry="2.6"/></g>' +
    `<g class="cf-face">${eye(39.5)}${eye(60.5)}<path class="cf-nose" d="M48.3 66.2h3.4L50 68Z"/></g></g></g></g>` +
    '<g class="cf-ok"><circle cx="84" cy="84" r="12"/><path d="M79.2 84.2 82.6 87.6 89 81"/></g></g></svg>';
}

let started = false, frame = 0;

export function init(): void {
  if (started) return; started = true;
  addEventListener('pointermove', e => {
    if (frame || motion.level() !== 'full' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      for (const s of document.querySelectorAll<SVGElement>('svg.cf[data-look]')) {
        const r = s.getBoundingClientRect(); if (!r.width) continue;
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        // Saturation douce comme le chat du fil d'Ariane : le regard tourne vite près du chat, presque plus au loin.
        s.style.setProperty('--cf-x', (Math.round(Math.tanh(dx / 260) * 20) / 20).toFixed(2));
        s.style.setProperty('--cf-y', (Math.round(Math.tanh(dy / 200) * 20) / 20).toFixed(2));
      }
    });
  }, { passive: true });
}
