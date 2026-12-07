// Page « Utilisation » : ce que l'IA branchée dans Studio a consommé, par fournisseur et par jour.
// Source : src/integrations/usage.ts (tokens comptés à chaque réponse par ai.ts ; détail par jour depuis cette version,
// total par mois avant), limites de l'abonnement Claude Code (quota.ts) et budget mensuel des clés API (Réglages → IA).
// Aucun tarif n'est inventé : la mesure est en jetons ou en appels, jamais en argent.
import * as usage from '../integrations/usage.ts';
import * as quota from '../integrations/quota.ts';
import * as ai from '../integrations/ai.ts';
import { esc } from '../lib/markdown.ts';
import { icon, paintIfChanged } from '../ui/kit.ts';
import { stacked, lastDays, bindTips } from '../ui/chart.ts';
import * as i18n from '../ui/i18n.ts';
import type { Counts, Day } from '../integrations/usage.ts';
import type { Meter } from '../integrations/quota.ts';
import type { Series } from '../ui/chart.ts';

export interface UsageApi { tbLeft(): string; crumb(cur: string): string; setView(v: { type: string; [k: string]: unknown }): Promise<void> | void }

type Measure = 'tokens' | 'calls';
type Period = 7 | 30 | 90;
const K_DAYS = 'studio.usage.days', K_MEASURE = 'studio.usage.measure';

function readPeriod(): Period { try { const v = Number(localStorage.getItem(K_DAYS)); return v === 7 ? 7 : v === 90 ? 90 : 30; } catch { return 30; } }
function readMeasure(): Measure { try { return localStorage.getItem(K_MEASURE) === 'calls' ? 'calls' : 'tokens'; } catch { return 'tokens'; } }
const save = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* stockage plein */ } };

let app: UsageApi | null = null, root: HTMLElement | null = null, bar: HTMLElement | null = null;
let period: Period = 30, measure: Measure = 'tokens', pending = false, subscribed = false;
let riseTimer = 0;

// ---------- Fournisseurs ----------
/** Une couleur par fournisseur, toujours la même d'une page à l'autre. */
const HUE: Record<string, string> = { claudecode: 'violet', anthropic: 'orange', openai: 'teal', local: 'blue' };
const hueOf = (id: string): string => HUE[id] ?? 'gray';
const nameOf = (id: string): string => (ai.PROVIDERS as Record<string, string | undefined>)[id] ?? id;
const provOf = (k: string): string => { const i = k.indexOf(':'); return i < 0 ? k : k.slice(0, i); };

interface Prov { id: string; c: Counts; models: string[] }
const zero = (): Counts => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 });
const addTo = (t: Counts, c: Counts): void => { t.input += c.input; t.output += c.output; t.cacheRead += c.cacheRead; t.cacheWrite += c.cacheWrite; t.calls += c.calls; };
function byProvider(rows: [string, Counts][]): Prov[] {
  const m = new Map<string, Prov>();
  for (const [k, c] of rows) {
    const id = provOf(k), model = k.slice(id.length + 1);
    const p = m.get(id) ?? { id, c: zero(), models: [] };
    addTo(p.c, c);
    if (model && !p.models.includes(model)) p.models.push(model);
    m.set(id, p);
  }
  return [...m.values()];
}

// ---------- Chiffres ----------
const value = (c: Counts): number => measure === 'tokens' ? usage.billable(c) : c.calls;
const int = (n: number): string => n.toLocaleString('fr-FR');
const pct = (n: number): string => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
/** Part des entrées servies par le cache : lectures du cache / (entrée hors cache + lectures + créations). */
const cacheRate = (c: Counts): number | null => { const d = c.input + c.cacheRead + c.cacheWrite; return d ? c.cacheRead / d * 100 : null; };
const tokens = (n: number): string => `<span class="up-n">${esc(usage.fmt(n))}</span> <span>${n > 1 ? 'jetons' : 'jeton'}</span>`;
const calls = (n: number): string => `<span class="up-n">${esc(int(n))}</span> <span>${n > 1 ? 'appels' : 'appel'}</span>`;
/** Les dates suivent la langue de l'interface (même usage que social/recos.ts:123) ; les nombres restent au format de usage.fmt. */
const loc = (): string => i18n.lang() === 'fr' ? 'fr-FR' : 'en-GB';
const dayLabel = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString(loc(), { day: 'numeric', month: 'long' });

// ---------- Données ----------
type Mode = 'daily' | 'month' | 'empty-period' | 'none';
interface Data { mode: Mode; days: Day[]; rows: [string, Counts][]; since: string }
function data(): Data {
  const days = usage.days(period), since = usage.since();
  const rows = days.flatMap(d => Object.entries(d.byModel));
  if (rows.length) return { mode: 'daily', days, rows, since };
  // Rien sur la période : soit l'historique quotidien a déjà servi (période creuse), soit il vient de commencer
  // et le total du mois (tenu avant cette version) prend le relais.
  if (usage.days(120).some(d => Object.keys(d.byModel).length)) return { mode: 'empty-period', days, rows, since };
  const month = usage.month().rows;
  return month.length ? { mode: 'month', days, rows: month, since } : { mode: 'none', days, rows: [], since };
}

// ---------- Rendu ----------
function summary(d: Data, provs: Prov[], total: Counts): string {
  const tot = value(total), rate = cacheRate(total);
  const big = measure === 'tokens' ? `<b class="up-big">${esc(usage.fmt(tot))}</b><span class="up-unit">${tot > 1 ? 'jetons' : 'jeton'}</span>`
    : `<b class="up-big">${esc(int(tot))}</b><span class="up-unit">${tot > 1 ? 'appels' : 'appel'}</span>`;
  const other = measure === 'tokens' ? calls(total.calls) : tokens(usage.billable(total));
  const span = d.mode === 'month' ? '<span>Ce mois-ci</span>' : `<span>${period} derniers jours</span>`;
  const list = provs.map(p => {
    const v = value(p.c), share = tot ? Math.round(v / tot * 1000) / 10 : 0;
    const right = measure === 'tokens' ? esc(usage.fmt(v)) : esc(int(v));
    const second = measure === 'tokens' ? calls(p.c.calls) : tokens(usage.billable(p.c));
    return `<li class="up-prov" data-mo-key="up-p:${esc(p.id)}" style="--c:var(--c-${hueOf(p.id)})">
      <span class="up-dot" aria-hidden="true"></span><span class="up-pname"><span>${esc(nameOf(p.id))}</span>${p.id === 'claudecode' ? '<em class="up-tag" title="Inclus dans l’abonnement, pas facturé au jeton">abonnement</em>' : ''}</span>
      <b class="up-pval">${right}</b>
      <span class="up-share" aria-hidden="true"><i style="width:${share}%"></i></span>
      <span class="up-psub"><span>${esc(pct(share))} du total</span><span class="up-sep" aria-hidden="true">·</span>${second}</span>
      ${p.models.length ? `<span class="up-models" data-no-i18n>${esc(p.models.join(', '))}</span>` : ''}</li>`;
  }).join('');
  return `<div class="up-sum" data-mo="in" data-mo-key="up-sum">
    <p class="up-total">${big}</p>
    <p class="up-ctx">${other}<span class="up-sep" aria-hidden="true">·</span>${span}</p>
    ${rate === null ? '' : `<p class="up-ctx"><span class="up-n">${esc(pct(rate))}</span> <span>de succès du cache</span></p>`}
    <ul class="up-provs" data-mo="list" aria-label="Par fournisseur">${list}</ul></div>`;
}

function chart(d: Data, provs: Prov[], total: Counts): string {
  const title = measure === 'tokens' ? 'Jetons par jour' : 'Appels par jour';
  const sinceNote = `<p class="up-since">${icon('history')}<span>Historique quotidien depuis le</span> <time datetime="${esc(d.since)}">${esc(dayLabel(d.since))}</time></p>`;
  if (d.mode === 'month') {
    return `<div class="up-chart" data-mo="in" data-mo-key="up-chart"><header class="up-h"><h2>${title}</h2></header>
      <div class="up-nochart"><p>Pas encore de détail par jour : il se remplit à chaque nouvelle réponse de l’IA.</p><p>Les chiffres ci-contre sont le total du mois en cours.</p>${sinceNote}</div></div>`;
  }
  const series: Series[] = provs.map(p => ({
    label: nameOf(p.id), color: hueOf(p.id),
    points: lastDays(period, Object.fromEntries(d.days.map(x => [x.day, value(usage.sumCounts(Object.entries(x.byModel).filter(([k]) => provOf(k) === p.id)))]))),
  }));
  const tot = value(total);
  const summaryText = `${title}, ${period} derniers jours : ${measure === 'tokens' ? usage.fmt(tot) : int(tot)} au total`;
  // Jours d'avant le début du suivi quotidien : voilés, pour ne pas les lire comme des jours à zéro.
  const before = d.days.filter(x => x.day < d.since).length;
  const veil = before > 0 ? `<span class="up-unk" style="width:${(before / d.days.length * 100).toFixed(2)}%" aria-hidden="true"><span>Pas de détail</span></span>` : '';
  return `<div class="up-chart" data-mo="in" data-mo-key="up-chart"><header class="up-h"><h2>${title}</h2>${before > 0 ? sinceNote : ''}</header>
    <div class="up-plot">${veil}${stacked(series, measure === 'tokens' ? { unit: 'jeton', summary: summaryText } : { unit: 'appel', summary: summaryText })}</div></div>`;
}

function totals(d: Data, total: Counts): string {
  const rate = cacheRate(total);
  const cells: [string, string][] = [
    ['Jetons hors lectures du cache', usage.fmt(usage.billable(total))],
    ['Taux de succès du cache', rate === null ? '—' : pct(rate)],
    ['Jetons avec lectures du cache', usage.fmt(usage.billable(total) + total.cacheRead)],
    ['Entrée lue en cache', usage.fmt(total.cacheRead)],
    ['Entrée hors cache', usage.fmt(total.input)],
    ['Création de cache', usage.fmt(total.cacheWrite)],
    ['Sortie', usage.fmt(total.output)],
    ['Appels', int(total.calls)],
  ];
  return `<section class="up-sec" data-mo="in" data-mo-key="up-totals" aria-labelledby="up-totals-h">
    <header class="up-h"><h2 id="up-totals-h">Totaux</h2><span class="up-sub">${d.mode === 'month' ? 'Ce mois-ci' : `${period} derniers jours`}</span></header>
    <dl class="up-grid">${cells.map(([l, v]) => `<div class="up-cell"><dt>${l}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>`;
}

/** « repart dans 4 h 48 », « repart le jeudi 09:00 », ou rien. */
function resets(ms?: number): string {
  if (!ms || ms <= Date.now()) return '';
  const left = ms - Date.now(), m = Math.ceil(left / 60000);
  if (left < 864e5) return `<span>repart dans</span> <span class="up-n">${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`}</span>`;
  return `<span>repart le</span> <span>${esc(new Date(ms).toLocaleString(loc(), { weekday: 'long', hour: '2-digit', minute: '2-digit' }))}</span>`;
}
const level = (p: number): string => p >= 100 ? ' ub-red' : p >= 80 ? ' ub-amber' : '';
function meterRow(m: Meter): string {
  const v = m.pct === null ? esc(m.value ?? '') : m.pct >= 100 ? 'épuisée' : esc(`${m.pct} %`);
  const gauge = m.pct === null ? '<span></span>' : `<span class="ub-bar${level(m.pct)}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, m.pct)}" aria-label="${esc(m.label)}"><i style="width:${Math.min(100, Math.max(0, m.pct))}%"></i></span>`;
  return `<div class="up-meter"><span class="up-ml">${esc(m.label)}</span>${gauge}<b class="up-mv${m.pct === null ? '' : level(m.pct)}">${v}</b><small>${resets(m.resetsAt)}</small></div>`;
}

function limits(d: Data): string {
  const parts: string[] = [];
  for (const s of quota.sources().filter(x => x.kind === 'subscription')) {
    parts.push(`<div class="up-lsrc"><h3>${esc(s.name)}</h3>${s.meters.map(meterRow).join('')}
      ${s.note === 'limits-off' ? '<p class="up-hint"><span>Les limites de l’abonnement ne sont pas affichées.</span> <button type="button" class="link-btn" data-up="limits">Afficher mes limites</button></p>' : ''}</div>`);
  }
  const budget = (ai.config().budgetM || 0) * 1e6, m = usage.month(), used = usage.billable(m.total);
  if (budget > 0) {
    const p = Math.min(100, Math.round(used / budget * 100));
    parts.push(`<div class="up-lsrc"><h3>Budget mensuel des clés API</h3><div class="up-meter"><span class="up-ml">Ce mois-ci</span>
      <span class="ub-bar${level(p)}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" aria-label="Budget mensuel des clés API"><i style="width:${p}%"></i></span>
      <b class="up-mv${level(p)}"><span>${esc(usage.fmt(used))}</span> <span>sur</span> <span>${esc(usage.fmt(budget))}</span></b><small><span class="up-n">${esc(usage.fmt(Math.max(0, budget - used)))}</span> <span>restants</span></small></div></div>`);
  } else if (m.total.calls) {
    parts.push('<div class="up-lsrc"><h3>Budget mensuel des clés API</h3><p class="up-hint"><span>Aucun budget fixé : Studio peut t’indiquer ce qu’il reste d’un budget que tu t’accordes.</span> <button type="button" class="link-btn" data-up="settings">Fixer un budget</button></p></div>');
  }
  if (!parts.length && pending) parts.push('<div class="up-loading" role="status"><div class="mo-work"><i></i></div><span>Lecture des limites de l’abonnement…</span></div>');
  if (!parts.length) return '';
  const lead = d.mode === 'none' ? '' : '<p class="up-sub">Ce que Claude Code consomme dans tes projets compte ici, même s’il n’apparaît pas plus haut.</p>';
  return `<section class="up-sec" data-mo="in" data-mo-key="up-limits" aria-labelledby="up-limits-h"><header class="up-h"><h2 id="up-limits-h">Limites et budget</h2></header>${lead}<div class="up-limits">${parts.join('')}</div></section>`;
}

function empty(d: Data): string {
  if (d.mode === 'empty-period') {
    const wider = period < 90 ? `<button type="button" class="btn" data-up="days" data-v="90">${icon('history')}<span>Voir 90 jours</span></button>` : '';
    return `<div class="up-empty empty-card" data-mo="in" data-mo-key="up-empty">${icon('activity')}<h3>Rien sur cette période</h3><p><span>Aucune réponse de l’IA ces</span> <span class="up-n">${period}</span> <span>derniers jours.</span></p>${wider}</div>`;
  }
  const ready = ai.ready();
  return `<div class="up-empty empty-card" data-mo="in" data-mo-key="up-empty">${icon(ready ? 'activity' : 'plug')}
    <h3>${ready ? 'Aucune consommation pour l’instant' : 'Aucune IA n’est branchée'}</h3>
    <p>${ready ? 'Studio compte les jetons de chaque réponse de l’IA : ils s’afficheront ici dès la première.' : 'Branche ton abonnement Claude, une clé d’API ou un modèle local : Studio comptera ici chaque réponse.'}</p>
    <button type="button" class="btn" data-up="settings">${icon('sparkle')}<span>${ready ? 'Réglages de l’IA' : 'Brancher une IA'}</span></button></div>`;
}

function body(): string {
  const d = data();
  const foot = '<p class="up-foot">Compté par Studio à chaque réponse de l’IA qu’il appelle lui-même (assistant, automatisations). Les agents lancés dans les projets n’y figurent pas. Aucun montant en argent : les fournisseurs ne l’exposent pas à Studio.</p>';
  if (d.mode === 'none' || d.mode === 'empty-period') return `<div class="up-in">${empty(d)}${limits(d)}${d.mode === 'none' ? '' : foot}</div>`;
  const provs = byProvider(d.rows).sort((a, b) => value(b.c) - value(a.c) || usage.billable(b.c) - usage.billable(a.c));
  const total = usage.sumCounts(d.rows);
  return `<div class="up-in"><div class="up-top">${summary(d, provs, total)}${chart(d, provs, total)}</div>${totals(d, total)}${limits(d)}${foot}</div>`;
}

function paint(): void {
  if (!root?.isConnected) { root = null; return; }
  paintIfChanged(root, body());
}

// ---------- Barre d'outils ----------
const seg = (name: string, label: string, opts: [string, string, string][], cur: string): string =>
  `<div class="ag-seg up-seg" role="radiogroup" aria-label="${label}">${opts.map(([v, l, title]) => `<label title="${title}"><input type="radio" name="${name}" value="${v}"${v === cur ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
const tools = (): string =>
  seg('up-measure', 'Mesure', [['tokens', 'Jetons', 'Compter en jetons'], ['calls', 'Appels', 'Compter en appels']], measure)
  + seg('up-days', 'Période', [['7', '7 j', '7 derniers jours'], ['30', '30 j', '30 derniers jours'], ['90', '90 j', '90 derniers jours']], String(period));

const isPeriod = (v: number): v is Period => v === 7 || v === 30 || v === 90;
function setPeriod(v: number): void {
  if (!isPeriod(v)) return;
  period = v; save(K_DAYS, String(v));
  const r = bar?.querySelector<HTMLInputElement>(`input[name="up-days"][value="${v}"]`);
  if (r) r.checked = true;
  root?.classList.remove('up-rise'); // les barres ne montent qu'à l'arrivée sur la page
  paint();
}

export function mount(main: HTMLElement, api: UsageApi): void {
  app = api; period = readPeriod(); measure = readMeasure();
  main.innerHTML = `<header class="toolbar">${api.tbLeft()}${api.crumb('Utilisation')}<div class="tb-side tb-right up-tb">${tools()}</div></header><div class="up-page up-rise"></div>`;
  root = main.querySelector<HTMLElement>('.up-page'); bar = main.querySelector<HTMLElement>('.toolbar');
  if (!root || !bar) return;
  bar.addEventListener('change', e => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.name === 'up-days') setPeriod(Number(t.value));
    else if (t.name === 'up-measure') { measure = t.value === 'calls' ? 'calls' : 'tokens'; save(K_MEASURE, measure); root?.classList.remove('up-rise'); paint(); }
  });
  root.addEventListener('click', e => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-up]') : null;
    const act = b?.dataset.up;
    if (act === 'settings') void app?.setView({ type: 'settings', tab: 'ia' });
    else if (act === 'limits') void quota.limits('enable');
    else if (act === 'days') setPeriod(Number(b?.dataset.v));
  });
  bindTips(root);
  if (!subscribed) { subscribed = true; usage.onChange(paint); quota.onChange(paint); }
  pending = true;
  paint();
  void quota.refresh().finally(() => { pending = false; paint(); });
  clearTimeout(riseTimer);
  riseTimer = window.setTimeout(() => root?.classList.remove('up-rise'), 1200);
}

export function unmount(): void {
  clearTimeout(riseTimer);
  root = null; bar = null;
}
