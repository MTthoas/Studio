// Consommation de l'IA branchée dans Studio : tokens par mois, par fournisseur et par modèle.
// Les fournisseurs n'exposent pas le crédit restant à une simple clé d'API : « ce qu'il en reste »
// est calculé à partir du budget mensuel que tu fixes dans les réglages.
export interface Counts { input: number; output: number; cacheRead: number; cacheWrite: number; calls: number }
interface Month { month: string; byModel: Record<string, Counts> }

const KEY = 'carnet.ai.usage';
const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const zero = (): Counts => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 });

function read(): Month[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]') as Month[]; return Array.isArray(v) ? v : []; } catch { return []; }
}
const listeners = new Set<() => void>();
export const onChange = (f: () => void): void => { listeners.add(f); };

// ---------- Historique par jour ----------
// Mêmes compteurs que par mois, un jour à la fois (AAAA-MM-JJ, heure locale), les plus récents d'abord, 120 jours au plus.
// Il n'existe que depuis cette version : `since()` dit à partir de quand il est complet (rien n'est reconstitué avant).
/** Consommation d'un jour, par `fournisseur:modèle`. */
export interface Day { day: string; byModel: Record<string, Counts> }
const DAY_KEY = 'carnet.ai.usage.days', SINCE_KEY = 'carnet.ai.usage.since', MAX_DAYS = 120;
const dayKey = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function readDays(): Day[] {
  try { const v = JSON.parse(localStorage.getItem(DAY_KEY) || '[]') as Day[]; return Array.isArray(v) ? v.filter(x => x && typeof x.day === 'string' && x.byModel && typeof x.byModel === 'object') : []; } catch { return []; }
}
// Premier lancement de cette version : le compte quotidien commence aujourd'hui.
try { if (!localStorage.getItem(SINCE_KEY)) localStorage.setItem(SINCE_KEY, dayKey()); } catch { /* stockage indisponible */ }

/** Premier jour (AAAA-MM-JJ) depuis lequel l'historique quotidien est tenu ; avant, seul le total du mois est connu. */
export function since(): string {
  let s = '';
  try { s = localStorage.getItem(SINCE_KEY) ?? ''; } catch { /* stockage indisponible */ }
  const first = readDays().reduce((a, d) => (!a || d.day < a ? d.day : a), '');
  return [s, first].filter(Boolean).sort()[0] ?? dayKey();
}
/** Les `n` derniers jours, du plus ancien à aujourd'hui, jours vides compris (`byModel` vide). */
export function days(n: number): Day[] {
  const by = new Map(readDays().map(d => [d.day, d.byModel])), out: Day[] = [], d = new Date();
  d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - Math.max(1, Math.floor(n)) + 1);
  for (let i = 0; i < Math.max(1, Math.floor(n)); i++) { const k = dayKey(d); out.push({ day: k, byModel: by.get(k) ?? {} }); d.setDate(d.getDate() + 1); }
  return out;
}

// ---------- Réponses horodatées (abonnement) ----------
// Les appels de Studio à Claude Code (`claude -p --no-session-persistence`) ne laissent aucune trace dans ses journaux :
// on garde ici chaque réponse avec son heure, 8 jours, pour les tracer dans une fenêtre de 5 heures ou d'une semaine.
/** Une réponse : `t` en ms, `k` = `fournisseur:modèle`, compteurs abrégés (i entrée, o sortie, r cache lu, w cache créé, n appels). */
export interface Ev { t: number; k: string; i: number; o: number; r: number; w: number; n: number }
const EV_KEY = 'carnet.ai.usage.events', EV_KEEP = 8 * 864e5, EV_MAX = 5000;
function readEvents(): Ev[] {
  try { const v = JSON.parse(localStorage.getItem(EV_KEY) || '[]') as Ev[]; return Array.isArray(v) ? v.filter(e => e && typeof e.t === 'number' && typeof e.k === 'string') : []; } catch { return []; }
}
/** Réponses de l'abonnement enregistrées depuis `from` (ms), les plus anciennes d'abord. */
export const events = (from = 0): Ev[] => readEvents().filter(e => e.t >= from);

const add = (row: Counts, c: Partial<Counts>): void => {
  row.input += c.input ?? 0; row.output += c.output ?? 0; row.cacheRead += c.cacheRead ?? 0; row.cacheWrite += c.cacheWrite ?? 0; row.calls += c.calls ?? 1;
};

/** Enregistre la consommation d'une réponse (un appel, sauf `calls` donné : 0 pour la part d'un modèle annexe). */
export function record(provider: string, model: string, c: Partial<Counts>): void {
  const all = read(), m = monthKey();
  let cur = all.find(x => x.month === m);
  if (!cur) { cur = { month: m, byModel: {} }; all.unshift(cur); }
  const k = `${provider}:${model}`;
  add(cur.byModel[k] ??= zero(), c);
  try { localStorage.setItem(KEY, JSON.stringify(all.slice(0, 12))); } catch { /* stockage plein */ }
  const ds = readDays(), today = dayKey();
  let day = ds.find(x => x.day === today);
  if (!day) { day = { day: today, byModel: {} }; ds.unshift(day); }
  add(day.byModel[k] ??= zero(), c);
  ds.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  try { localStorage.setItem(DAY_KEY, JSON.stringify(ds.slice(0, MAX_DAYS))); } catch { /* stockage plein */ }
  if (SUBSCRIPTION.test(k)) {
    const now = Date.now(), evs = readEvents().filter(e => e.t >= now - EV_KEEP);
    evs.push({ t: now, k, i: c.input ?? 0, o: c.output ?? 0, r: c.cacheRead ?? 0, w: c.cacheWrite ?? 0, n: c.calls ?? 1 });
    try { localStorage.setItem(EV_KEY, JSON.stringify(evs.slice(-EV_MAX))); } catch { /* stockage plein */ }
  }
  listeners.forEach(f => f());
}

const sum = (rows: [string, Counts][]): Counts => rows.reduce((t, [, c]) => ({ input: t.input + c.input, output: t.output + c.output, cacheRead: t.cacheRead + c.cacheRead, cacheWrite: t.cacheWrite + c.cacheWrite, calls: t.calls + c.calls }), zero());
/** Somme de compteurs (lignes `[clé, compteurs]`, comme `month().rows` ou `Object.entries(day.byModel)`). */
export const sumCounts = (rows: [string, Counts][]): Counts => sum(rows);
/** Fournisseurs inclus dans un abonnement (pas de facturation au token) : comptés à part du budget. */
const SUBSCRIPTION = /^claudecode:/;

/** Consommation du mois : par modèle, totale facturée au token (clés API) et via l'abonnement (Claude Code). */
export function month(m = monthKey()): { rows: [string, Counts][]; total: Counts; subscription: Counts } {
  const cur = read().find(x => x.month === m), rows = Object.entries(cur?.byModel ?? {}).sort((a, b) => (b[1].input + b[1].output) - (a[1].input + a[1].output));
  return { rows, total: sum(rows.filter(([k]) => !SUBSCRIPTION.test(k))), subscription: sum(rows.filter(([k]) => SUBSCRIPTION.test(k))) };
}
/** Tous les tokens du mois, abonnement compris. */
export const all = (): number => { const { total, subscription } = month(); return billable(total) + billable(subscription); };
/** Tokens comptés dans le budget : entrée, sortie et écriture en cache (les relectures du cache sont comptées à part). */
export const billable = (c: Counts): number => c.input + c.output + c.cacheWrite;

/** Formate un nombre de tokens : 12,3 k, 4,5 M. */
export function fmt(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`;
  if (n >= 1e3) return `${(n / 1e3).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k`;
  return String(n);
}
