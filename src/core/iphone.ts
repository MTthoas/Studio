// App iPhone installée depuis le Mac (onglet Mises à jour) : l'app Mac fait `git pull` dans le clone du dépôt
// choisi une fois, puis lance native/iphone.sh (voir native/Shared/IPhoneBuild.swift). Avec un compte Apple gratuit,
// l'app installée expire au bout de 7 jours : on garde la date de la dernière installation et on rappelle la veille.
import * as native from './native.ts';

export interface Info { ok: boolean; message?: string; source?: string | null; valid?: boolean; state?: 'idle' | 'running' | 'ok' | 'error'; log?: string; lastInstall?: number | null }

const DAY = 86400000, LIFE = 7 * DAY, REMIND_KEY = 'studio.iphoneReminded';
let info: Info | null = null, timer = 0;
const subs = new Set<() => void>();

export const current = (): Info | null => info;
export const running = (): boolean => info?.state === 'running';
/** Le Mac connaît ces actions (une coquille plus ancienne répond « Action inconnue »). */
export const supported = (): boolean => info?.ok === true || info?.source !== undefined;
export function onChange(f: () => void): void { subs.add(f); }
/** Jours restants avant l'expiration de l'app installée (null : jamais installée d'ici). */
export function daysLeft(): number | null {
  const last = info?.lastInstall; if (!last) return null;
  return Math.ceil((last + LIFE - Date.now()) / DAY);
}

function set(r: Info): void {
  info = r;
  subs.forEach(f => f());
  // Pendant la compilation, on suit le journal toutes les 2 s.
  if (running() && !timer) timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 2000);
  if (!running() && timer) { clearInterval(timer); timer = 0; }
}

export async function refresh(): Promise<Info> { const r = await native.call('update', 'iphone-info', {}, 5000) as Info; set(r); return r; }
export async function pick(): Promise<Info> { const r = await native.call('update', 'iphone-pick', {}, 600000) as Info; set(r); return r; }
export async function start(): Promise<Info> { const r = await native.call('update', 'iphone-start', {}, 10000) as Info; if (r.ok) set(r); return r; }
export async function stop(): Promise<void> { set(await native.call('update', 'iphone-stop', {}, 10000) as Info); }

/** Au lancement de l'app Mac : rappel (une fois par jour) quand l'app iPhone expire demain ou est expirée. */
export async function remind(say: (msg: string) => void): Promise<void> {
  if (!native.available() || document.documentElement.dataset.native !== 'mac') return;
  const r = await refresh(); if (!r.ok) return;
  const d = daysLeft(), today = new Date().toDateString();
  if (d === null || d > 1 || localStorage.getItem(REMIND_KEY) === today) return;
  try { localStorage.setItem(REMIND_KEY, today); } catch { /* rappel répété : sans gravité */ }
  say(d <= 0 ? 'L’app iPhone a expiré : branche l’iPhone et réinstalle-la.' : 'L’app iPhone expire demain : branche l’iPhone et mets-la à jour.');
}
