// Tableau de bord : ce que les agents et les modèles ont fait, en une page bento.
// Uniquement des données réelles de cet appareil :
//   - sessions Claude Code par jour : pont `agent daily` (app Mac, Mac lié, ou serveur) pour chaque projet de code ;
//   - automatisations : journal local des exécutions (hub.runLog) ;
//   - tokens du mois : compteurs locaux (usage.month) et budget fixé dans Réglages → IA (ai.config().budgetM) ;
//   - limites de l'abonnement Claude Code : quota.sources() ;
//   - tâches : tasks.agenda().
// Chaque tuile a son état vide (une phrase, une action) : jamais de graphique vide ni de zéro géant.
// Les tuiles sont des nœuds stables : un rafraîchissement ne réécrit que leur contenu (paintIfChanged), sans rejouer l'entrée.
import { esc } from '../lib/markdown.ts';
import { icon, paintIfChanged } from '../ui/kit.ts';
import { lang } from '../ui/i18n.ts';
import * as chart from '../ui/chart.ts';
import * as store from '../core/store.ts';
import * as usage from '../integrations/usage.ts';
import * as ai from '../integrations/ai.ts';
import * as quota from '../integrations/quota.ts';
import * as bridge from '../integrations/remote.ts';
import * as hub from './hub.ts';
import * as tasks from './tasks.ts';
import { projects, type Project } from './projects/model.ts';

type View = { type: string; [k: string]: unknown };
interface Api { tbLeft(): string; crumb(cur: string): string; setView(v: View): Promise<void> | void }

const WEEKS = 8, DAYS = WEEKS * 7, FRESH = 120000, MAX_PROJECTS = 12, TOP_PROJECTS = 5, TOP_MODELS = 4;
/** Couleurs des séries, dans l'ordre où on les distribue (gris réservé aux automatisations et au reste). */
const PALETTE = ['blue', 'green', 'amber', 'violet', 'pink', 'teal', 'orange', 'indigo', 'red'];
const PROVIDER_COLOR: Record<string, string> = { claudecode: 'orange', anthropic: 'amber', openai: 'teal', local: 'violet' };
const MODEL_COLORS = ['blue', 'violet', 'teal', 'amber'];
const TILES: [string, number, string][] = [
  ['runs', 4, 'db:runs'], ['tokens', 4, 'db:tokens'], ['today', 4, 'db:today'],
  ['weeks', 8, 'db:weeks'], ['budget', 4, 'db:budget'],
  ['providers', 6, 'db:providers'], ['models', 6, 'db:models'],
];

// ---------- Sessions Claude Code (pont) ----------
interface ProjectDays { p: Project; sessions: Record<string, number> }
interface Agents { state: 'idle' | 'loading' | 'none' | 'error' | 'ready'; rows: ProjectDays[]; at: number; message: string }
let agents: Agents = { state: 'idle', rows: [], at: 0, message: '' };

/** Garde les seules entrées « AAAA-MM-JJ → nombre » d'une réponse du pont. */
function days(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object') for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof n === 'number' && n > 0) out[k] = n;
  return out;
}

async function load(force = false): Promise<void> {
  if (agents.state === 'loading') return;
  if (!force && agents.state === 'ready' && Date.now() - agents.at < FRESH) return;
  // `at` n'est posé que pour une lecture réussie : il dit qu'on peut montrer les lignes précédentes pendant un rechargement.
  if (!bridge.where()) { agents = { state: 'none', rows: [], at: 0, message: '' }; paint(); return; }
  const list = projects().filter(p => p.kind === 'code').slice(0, MAX_PROJECTS);
  agents = { ...agents, state: 'loading' }; paint();
  const got = await Promise.allSettled(list.map(p => bridge.call('agent', 'daily', { project: p.id, days: DAYS }, 30000)));
  const rows: ProjectDays[] = [], errors: string[] = [];
  got.forEach((g, i) => {
    const p = list[i]; if (!p) return;
    if (g.status === 'fulfilled' && g.value.ok) rows.push({ p, sessions: days(g.value.sessions) });
    else errors.push(g.status === 'fulfilled' ? g.value.message ?? '' : String(g.reason));
  });
  agents = rows.length || !errors.length
    ? { state: 'ready', rows, at: Date.now(), message: '' }
    : { state: 'error', rows: [], at: 0, message: errors.find(Boolean) ?? '' };
  paint();
}

// ---------- Outils ----------
const loc = (): string => (lang() === 'fr' ? 'fr-FR' : 'en-GB');
const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const short = (key: string): string => new Date(`${key}T12:00:00`).toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
const total = (pts: chart.Point[]): number => pts.reduce((a, p) => a + p.value, 0);
const plural = (n: number, one: string, many: string): string => (n > 1 ? many : one);

function merge(recs: Record<string, number>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of recs) for (const [k, n] of Object.entries(r)) out[k] = (out[k] ?? 0) + n;
  return out;
}
/** Exécutions d'automatisations par jour (heure locale), d'après le journal. */
function autos(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of hub.runLog()) if (Number.isFinite(e.ts)) { const k = dayKey(new Date(e.ts)); out[k] = (out[k] ?? 0) + 1; }
  return out;
}
/** Regroupe `DAYS` jours en `WEEKS` semaines glissantes, la dernière finissant aujourd'hui. */
function weekly(rec: Record<string, number>): chart.Point[] {
  const pts = chart.lastDays(DAYS, rec);
  return Array.from({ length: WEEKS }, (_, w) => {
    const slice = pts.slice(w * 7, w * 7 + 7), first = slice[0]?.key ?? '';
    return { key: first, label: `Semaine du ${short(first)}`, value: total(slice) };
  });
}
/** Budget mensuel en tokens (0 = pas de budget) et tokens API du mois. */
function budget(): { used: number; max: number; pct: number; color: string } {
  const max = Math.max(0, (ai.config().budgetM || 0) * 1e6), used = usage.billable(usage.month().total);
  const pct = max ? Math.round(used / max * 100) : 0;
  return { used, max, pct, color: pct >= 90 ? 'red' : pct >= 70 ? 'amber' : 'green' };
}
/** Compteurs de l'abonnement Claude Code dont on connaît la part utilisée. */
const meters = (): quota.Meter[] => quota.sources().find(s => s.id === 'claudecode' && s.active)?.meters.filter(m => m.pct !== null) ?? [];

// ---------- Morceaux de tuile ----------
const head = (ic: string, title: string, meta = ''): string =>
  `<header class="db-hd"><span class="db-ico">${icon(ic)}</span><h2>${title}</h2>${meta ? `<span class="db-meta">${meta}</span>` : ''}</header>`;
const empty = (text: string, go: string, action: string, cls = ''): string =>
  `<div class="db-empty${cls ? ' ' + cls : ''}"><p>${text}</p><button type="button" class="btn" data-db-go="${go}">${action}</button></div>`;
const loading = (text: string, tall = false): string =>
  `<div class="db-loading" role="status"><span class="db-skel${tall ? ' tall' : ''}" aria-hidden="true"></span><p><span class="spin" aria-hidden="true"></span>${text}</p></div>`;
const link = (go: string, text: string): string => `<button type="button" class="db-link" data-db-go="${go}">${text}${icon('chevronRight')}</button>`;

// ---------- Tuiles ----------
function runsTile(): string {
  const h = head('activity', 'Exécutions', '7 derniers jours');
  const a = chart.lastVsPrev(chart.lastDays(14, autos()));
  const sessions = agents.state === 'ready' || (agents.state === 'loading' && agents.at) ? chart.lastVsPrev(chart.lastDays(14, merge(agents.rows.map(r => r.sessions)))) : null;
  if (!sessions && (agents.state === 'idle' || agents.state === 'loading')) return h + loading('Lecture des sessions…');
  const now = a[0] + (sessions?.[0] ?? 0), prev = a[1] + (sessions?.[1] ?? 0);
  if (!now) return h + empty(agents.state === 'none' ? 'Aucune automatisation ces 7 derniers jours. Les sessions Claude Code se lisent depuis l’app Mac.' : 'Aucune exécution ces 7 derniers jours.', 'agents', 'Voir les automatisations');
  const parts = [
    sessions ? `<span><b>${sessions[0]}</b> ${plural(sessions[0], 'session Claude Code', 'sessions Claude Code')}</span>` : '',
    `<span><b>${a[0]}</b> ${plural(a[0], 'automatisation', 'automatisations')}</span>`,
  ].filter(Boolean).join('<i aria-hidden="true">·</i>');
  return `${h}<p class="db-fig"><b>${now}</b><span>${plural(now, 'exécution', 'exécutions')}</span>${chart.trend(now, prev)}</p><p class="db-sub">${parts}</p>`;
}

function tokensTile(): string {
  const h = head('cpu', 'Tokens du mois');
  const m = usage.month(), b = budget(), subs = usage.billable(m.subscription);
  if (!m.total.calls && !m.subscription.calls) return h + empty('Aucun appel à l’IA ce mois-ci.', 'ia', 'Brancher un modèle');
  if (!m.total.calls) {
    return `${h}<p class="db-fig"><b>${esc(usage.fmt(subs))}</b><span>tokens via Claude Code</span></p><p class="db-sub"><span>Abonnement, hors budget API</span></p>`;
  }
  const line = b.max
    ? `<span class="db-pill ${b.pct >= 90 ? 'err' : b.pct >= 70 ? 'warn' : 'ok'}">${b.pct} %</span><span>du budget de <b>${esc(usage.fmt(b.max))}</b></span>`
    : `<span>Pas de budget fixé</span><button type="button" class="db-link" data-db-go="ia">Fixer un budget${icon('chevronRight')}</button>`;
  return `${h}<p class="db-fig"><b>${esc(usage.fmt(b.used))}</b><span>tokens API</span></p><p class="db-sub">${line}</p>${subs ? `<p class="db-sub"><span><b>${esc(usage.fmt(subs))}</b> via Claude Code (abonnement)</span></p>` : ''}`;
}

function todayTile(): string {
  const h = head('check', 'Aujourd’hui'), ag = tasks.agenda(3);
  if (!ag.total) return h + empty('Aucune tâche ouverte.', 'tasks', 'Ouvrir les tâches');
  const fig = ag.today
    ? `<b>${ag.today}</b><span>${plural(ag.today, 'tâche pour aujourd’hui', 'tâches pour aujourd’hui')}</span>`
    : `<b>${ag.total}</b><span>${plural(ag.total, 'tâche ouverte', 'tâches ouvertes')}</span>`;
  const late = ag.late ? `<span class="db-pill warn">${ag.late} en retard</span>` : '';
  const items = ag.items.map(t => `<li>${t.due ? `<span class="db-due${ag.isLate(t) ? ' late' : ''}">${esc(tasks.dueLabel(t.due))}</span>` : ''}<span class="db-task" data-no-i18n>${esc(t.text)}</span></li>`).join('');
  return `${h}<p class="db-fig">${fig}${late}</p><ul class="db-tasks">${items}</ul>${link('tasks', 'Ouvrir les tâches')}`;
}

function weeksTile(): string {
  const h = head('history', 'Exécutions par semaine', `${WEEKS} dernières semaines`);
  if (agents.state === 'idle' || (agents.state === 'loading' && !agents.at)) return h + loading('Lecture des sessions…', true);
  const used = new Set<string>(['gray']);
  const colorFor = (hue: string): string => { const c = !used.has(hue) && PALETTE.includes(hue) ? hue : PALETTE.find(x => !used.has(x)) ?? 'gray'; used.add(c); return c; };
  const per = agents.rows.map(r => ({ p: r.p, pts: weekly(r.sessions) })).map(o => ({ ...o, n: total(o.pts) })).filter(o => o.n > 0).sort((x, y) => y.n - x.n);
  const series: chart.Series[] = per.slice(0, TOP_PROJECTS).map(o => ({ label: o.p.name, color: colorFor(o.p.hue), points: o.pts }));
  const rest = per.slice(TOP_PROJECTS);
  if (rest.length) {
    const sums = rest.reduce<number[]>((acc, o) => acc.map((v, i) => v + (o.pts[i]?.value ?? 0)), Array<number>(WEEKS).fill(0));
    series.push({ label: 'Autres projets', color: colorFor(''), points: (per[0]?.pts ?? []).map((p, i) => ({ ...p, value: sums[i] ?? 0 })) });
  }
  const au = weekly(autos());
  if (total(au)) series.push({ label: 'Automatisations', color: 'gray', dash: true, points: au });
  const note = agents.state === 'none' ? 'Les sessions Claude Code se lisent depuis l’app Mac, ou depuis un appareil lié au Mac.'
    : agents.state === 'error' ? 'Les sessions Claude Code n’ont pas pu être lues.' : '';
  if (!series.length) {
    if (agents.state === 'error') return h + errorBox();
    if (agents.state === 'none') return h + empty(note, 'agents', 'Voir les automatisations');
    if (bridge.served()) return h + empty('Le serveur ne tient pas encore le compte des sessions par jour.', 'agents', 'Créer une automatisation');
    return h + empty('Aucune session ni automatisation ces 8 dernières semaines.', 'agents', 'Créer une automatisation');
  }
  const ticks = au.map((p, i) => (i === WEEKS - 1 ? 'cette semaine' : short(p.key)));
  const summary = `Exécutions par semaine sur ${WEEKS} semaines : ${series.map(s => `${s.label} ${total(s.points)}`).join(', ')}`;
  return h + chart.lines(series, { unit: 'exécution', summary, ticks })
    + (agents.state === 'error' ? errorBox(true) : note ? `<p class="db-note">${note}</p>` : '');
}
function errorBox(inline = false): string {
  return `<div class="db-empty db-err${inline ? ' inline' : ''}" role="alert"><p>Les sessions Claude Code n’ont pas pu être lues.${agents.message ? ` <span class="db-why">${esc(agents.message)}</span>` : ''}</p><button type="button" class="btn" data-db-go="refresh">Réessayer</button></div>`;
}

function budgetTile(): string {
  const b = budget(), ms = meters();
  if (b.max) {
    const left = Math.max(0, b.max - b.used);
    const g = chart.arc(b.used, b.max, { color: b.color, center: `${b.pct} %`, sub: 'du budget', summary: `Budget du mois : ${usage.fmt(b.used)} tokens utilisés sur ${usage.fmt(b.max)}, soit ${b.pct} %` });
    return `${head('layers', 'Budget du mois')}<div class="db-gauge">${g}</div>
      <dl class="db-kv"><div><dt>Utilisés</dt><dd>${esc(usage.fmt(b.used))}</dd></div><div><dt>Restants</dt><dd>${esc(usage.fmt(left))}</dd></div></dl>${quotaRows(ms)}`;
  }
  const first = ms[0];
  if (first && first.pct !== null) {
    const pct = Math.round(first.pct), color = pct >= 90 ? 'red' : pct >= 70 ? 'amber' : 'green';
    const g = chart.arc(pct, 100, { color, center: `${pct} %`, sub: first.label, summary: `Abonnement Claude Code, ${first.label} : ${pct} % utilisés` });
    return `${head('layers', 'Abonnement Claude Code')}<div class="db-gauge">${g}</div>${quotaRows(ms.slice(1))}${link('ia', 'Fixer un budget API')}`;
  }
  return head('layers', 'Budget du mois') + empty('Aucun budget mensuel fixé.', 'ia', 'Fixer un budget');
}
function quotaRows(ms: quota.Meter[]): string {
  if (!ms.length) return '';
  return `<ul class="db-quota">${ms.map(m => { const pct = Math.round(m.pct ?? 0); return `<li><span>${esc(m.label)}</span><span class="db-bar" aria-hidden="true"><i style="--c:var(--c-${pct >= 90 ? 'red' : pct >= 70 ? 'amber' : 'green'});width:${pct}%"></i></span><b>${pct} %</b></li>`; }).join('')}</ul>`;
}

function providersTile(): string {
  const h = head('cpu', 'Tokens par fournisseur', 'ce mois-ci'), by = new Map<string, number>();
  for (const [k, c] of usage.month().rows) { const i = k.indexOf(':'), p = i < 0 ? k : k.slice(0, i); by.set(p, (by.get(p) ?? 0) + usage.billable(c)); }
  const parts: chart.Part[] = [...by].filter(([, v]) => v > 0).map(([p, v]) => ({ label: ai.PROVIDERS[p as ai.Provider] ?? p, value: v, color: PROVIDER_COLOR[p] ?? 'gray' }));
  if (!parts.length) return h + empty('Aucun token consommé ce mois-ci.', 'ia', 'Brancher un modèle');
  const summary = `Tokens par fournisseur ce mois-ci : ${parts.map(p => `${p.label} ${usage.fmt(p.value)}`).join(', ')}`;
  return h + chart.hbars(parts, { unit: 'token', summary }) + link('usage', 'Voir l’utilisation');
}

function modelsTile(): string {
  const h = head('sparkle', 'Part des tokens', 'par modèle');
  const rows = usage.month().rows.map(([k, c]) => ({ k, model: k.includes(':') ? k.slice(k.indexOf(':') + 1) : k, v: usage.billable(c) })).filter(r => r.v > 0).sort((a, b) => b.v - a.v);
  if (!rows.length) return h + empty('La répartition par modèle apparaîtra après le premier appel.', 'ia', 'Ouvrir les réglages IA');
  const sum = rows.reduce((a, r) => a + r.v, 0), rest = rows.slice(TOP_MODELS).reduce((a, r) => a + r.v, 0);
  const parts: chart.Part[] = rows.slice(0, TOP_MODELS).map((r, i) => ({ label: r.model || r.k, value: r.v, color: MODEL_COLORS[i] ?? 'gray' }));
  if (rest) parts.push({ label: 'Autres modèles', value: rest, color: 'gray' });
  const summary = `Part des tokens par modèle ce mois-ci : ${parts.map(p => `${p.label} ${Math.round(p.value / sum * 100)} %`).join(', ')}`;
  const ring = chart.ring(parts, { unit: 'token', summary, center: usage.fmt(sum), sub: 'tokens' });
  const legend = parts.map(p => { const pct = Math.round(p.value / sum * 100); return `<li><i class="db-key" style="--c:var(--c-${p.color})"></i><span class="db-name">${esc(p.label)}</span><b>${pct} %</b><span class="db-bar" aria-hidden="true"><i style="--c:var(--c-${p.color});width:${Math.max(2, pct)}%"></i></span></li>`; }).join('');
  return `${h}<div class="db-share"><div class="db-ring">${ring}</div><ul class="db-legend">${legend}</ul></div>`;
}

const RENDER: Record<string, () => string> = { runs: runsTile, tokens: tokensTile, today: todayTile, weeks: weeksTile, budget: budgetTile, providers: providersTile, models: modelsTile };

// ---------- Page ----------
let cur: { main: HTMLElement; page: HTMLElement; api: Api } | null = null;
const alive = (): boolean => !!cur && cur.main.isConnected && cur.page.isConnected && cur.main.contains(cur.page);

function paint(only?: string[]): void {
  if (!alive() || !cur) return;
  const { page } = cur;
  for (const [name] of TILES) {
    if (only && !only.includes(name)) continue;
    const el = page.querySelector<HTMLElement>(`[data-db="${name}"]`), render = RENDER[name];
    if (!el || !render) continue;
    let html: string;
    try { html = render(); } catch { html = empty('Cette tuile n’a pas pu être affichée.', 'refresh', 'Réessayer'); }
    paintIfChanged(el, html);
    el.toggleAttribute('aria-busy', !!el.querySelector('.db-loading'));
  }
  cur.main.querySelector('.toolbar [data-db-go="refresh"]')?.toggleAttribute('aria-busy', agents.state === 'loading');
}

function go(what: string): void {
  if (!cur) return;
  if (what === 'refresh') { void quota.refresh(true); void load(true); return; }
  if (what === 'ia') { hub.openConnections('ia'); return; }
  void cur.api.setView({ type: what });
}

// Écouteurs posés une seule fois (ces modules n'en retirent pas) : ils ne font rien tant que la page n'est pas affichée.
let hooked = false;
const bound = new WeakSet<HTMLElement>();
function hook(): void {
  if (hooked) return;
  hooked = true;
  usage.onChange(() => paint(['tokens', 'budget', 'providers', 'models']));
  quota.onChange(() => paint(['budget']));
  hub.onRunsChange(() => paint(['runs', 'weeks']));
  store.onChange(() => paint(['today']));
}

export function mount(main: HTMLElement, api: Api): void {
  hook();
  main.innerHTML = `<header class="toolbar">${api.tbLeft()}${api.crumb('Tableau de bord')}<div class="tb-side tb-right"><button type="button" class="icon-btn" data-db-go="refresh" title="Actualiser" aria-label="Actualiser les données">${icon('refresh')}</button></div></header>
    <div class="db-page"><div class="db-wrap">
      <div class="db-head"><h1>Tableau de bord</h1><p>Ce que tes agents et tes modèles ont fait, d’après les données de cet appareil.</p></div>
      <div class="db-grid" data-mo="list">${TILES.map(([name, w, key]) => `<section class="db-tile${w >= 8 ? ' wide' : ''}" style="--w:${w}" data-db="${name}" data-mo-key="${key}"></section>`).join('')}</div>
    </div></div>`;
  const page = main.querySelector<HTMLElement>('.db-page');
  if (!page) return;
  cur = { main, page, api };
  // #main sert à toutes les vues : un seul écouteur par élément, actif seulement quand la page est la nôtre.
  if (!bound.has(main)) {
    bound.add(main);
    main.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-db-go]');
      if (b && alive() && cur?.main === main && main.contains(b)) go(b.dataset.dbGo ?? '');
    });
  }
  chart.bindTips(page);
  paint();
  void quota.refresh();
  void load();
}

export function unmount(): void { cur = null; }
