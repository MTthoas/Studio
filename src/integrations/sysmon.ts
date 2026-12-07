// Charge de la machine qui exécute les agents (ce Mac, un Mac lié ou le serveur qui sert la page) : processeur et carte
// graphique, en pourcentage. Lue par le pont (`system.stats` : native/Shared/SystemStats.swift, server/studio-server.ts),
// affichée dans la barre du haut (features/projbar.ts). Rien n'est gardé ni envoyé ailleurs ; sans machine, rien ne s'affiche.
import * as remote from './remote.ts';

export interface Stats { cpu: number; gpu: number | null }

let cur: Stats | null = null, timer = 0, fails = 0, busy = false;
const subs = new Set<() => void>();
const pct = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? Math.min(100, Math.max(0, Math.round(x))) : null);

/** Dernière mesure, ou null tant qu'aucune machine n'a répondu. */
export const current = (): Stats | null => cur;

function set(next: Stats | null): void {
  if (cur?.cpu === next?.cpu && cur?.gpu === next?.gpu && !cur === !next) return;
  cur = next;
  subs.forEach(fn => { try { fn(); } catch (err) { console.error(err); } });
}

async function tick(): Promise<void> {
  if (busy) return;
  const w = remote.where();
  if (document.hidden || !w) { if (!w) set(null); plan(w ? 3000 : 15000); return; }
  busy = true;
  try {
    const r = await remote.call('system', 'stats', {}, 8000) as { ok: boolean; cpu?: unknown; gpu?: unknown };
    const cpu = r.ok ? pct(r.cpu) : null;
    if (cpu === null) { fails++; if (fails >= 3) set(null); } else { fails = 0; set({ cpu, gpu: pct(r.gpu) }); }
  } catch { fails++; if (fails >= 3) set(null); }
  busy = false;
  // Sur ce Mac : toutes les 3 s. À distance, la demande compte dans le quota du pilotage : toutes les 10 s.
  // Une machine qui ne connaît pas la commande (app plus ancienne) n'est redemandée qu'une fois par minute.
  plan(fails >= 3 ? 60000 : w.kind === 'mac' ? 3000 : 10000);
}
function plan(ms: number): void { clearTimeout(timer); timer = window.setTimeout(() => { void tick(); }, ms); }

/** Suit la charge : `fn` est appelée quand la mesure change (ou disparaît). La lecture démarre au premier abonné. */
export function watch(fn: () => void): void {
  const first = subs.size === 0;
  subs.add(fn);
  if (!first) return;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) plan(200); });
  plan(600);
}
