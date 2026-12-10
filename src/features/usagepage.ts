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
const K_DAYS = 'studio.usage.days', K_MEASURE = 'studio.usage.measure', K_WIN = 'studio.usage.window';

function readPeriod(): Period { try { const v = Number(localStorage.getItem(K_DAYS)); return v === 7 ? 7 : v === 90 ? 90 : 30; } catch { return 30; } }
function readMeasure(): Measure { try { return localStorage.getItem(K_MEASURE) === 'calls' ? 'calls' : 'tokens'; } catch { return 'tokens'; } }
const save = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* stockage plein */ } };

let app: UsageApi | null = null, root: HTMLElement | null = null, bar: HTMLElement | null = null;
let period: Period = 30, measure: Measure = 'tokens', pending = false, subscribed = false;
let riseTimer = 0, win = '', localState: 'idle' | 'loading' | 'done' = 'idle';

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

// ---------- Origines (abonnement Claude) ----------
// Studio : l'assistant, compté par usage.ts (ses appels ne vont pas dans les journaux de Claude Code).
// Les autres : les journaux de Claude Code sur ce Mac, triés par `entrypoint` (ClaudeUsage.swift).
type Src = 'studio' | ai.CcSrc;
const SRC: Record<Src, { label: string; color: string }> = {
  studio: { label: 'Studio · assistant', color: 'violet' },
  agents: { label: 'Agents · claude -p', color: 'blue' },
  terminal: { label: 'Claude Code · terminal', color: 'orange' },
  other: { label: 'Autres outils (IDE…)', color: 'teal' },
};
const SRCS = Object.keys(SRC) as Src[];
interface Row { src: Src | string; model: string; c: Counts }
const countsOf = (r: ai.CcCounts): Counts => ({ input: r.input, output: r.output, cacheRead: r.cacheRead, cacheWrite: r.cacheWrite, calls: r.calls });
const evCounts = (e: usage.Ev): Counts => ({ input: e.i, output: e.o, cacheRead: e.r, cacheWrite: e.w, calls: e.n });
/** Regroupe par origine et modèle. */
function group(rows: Row[]): Row[] {
  const m = new Map<string, Row>();
  for (const r of rows) { const k = `${r.src}|${r.model}`, cur = m.get(k) ?? { src: r.src, model: r.model, c: zero() }; addTo(cur.c, r.c); m.set(k, cur); }
  return [...m.values()].sort((a, b) => value(b.c) - value(a.c) || usage.billable(b.c) - usage.billable(a.c));
}
const srcLabel = (s: string): string => (SRC as Record<string, { label: string } | undefined>)[s]?.label ?? nameOf(s);
const srcColor = (s: string): string => (SRC as Record<string, { color: string } | undefined>)[s]?.color ?? hueOf(s);

/** Tableau détaillé : une ligne par origine et modèle, tous les compteurs, part du total dans la mesure choisie. */
function detail(rows: Row[], caption: string): string {
  if (!rows.length) return '';
  const tot = rows.reduce((n, r) => n + value(r.c), 0), sum = usage.sumCounts(rows.map(r => ['', r.c]));
  const n = (v: number) => `<td class="up-num">${esc(usage.fmt(v))}</td>`;
  const tr = (r: Row) => {
    const share = tot ? value(r.c) / tot * 100 : 0;
    return `<tr style="--c:var(--c-${srcColor(String(r.src))})"><th scope="row"><span class="up-dot" aria-hidden="true"></span><span>${esc(srcLabel(String(r.src)))}</span></th>
      <td class="up-model" data-no-i18n>${esc(r.model)}</td>${n(r.c.input)}${n(r.c.cacheRead)}${n(r.c.cacheWrite)}${n(r.c.output)}<td class="up-num">${esc(int(r.c.calls))}</td>
      <td class="up-num up-pc"><span class="up-share" aria-hidden="true"><i style="width:${share.toFixed(1)}%"></i></span>${esc(pct(Math.round(share * 10) / 10))}</td></tr>`;
  };
  return `<div class="up-tbl"><table><caption class="sr-only">${esc(caption)}</caption>
    <thead><tr><th scope="col">Origine</th><th scope="col">Modèle</th><th scope="col" class="up-num">Jetons d’entrée</th><th scope="col" class="up-num">Cache lu</th><th scope="col" class="up-num">Cache créé</th><th scope="col" class="up-num">Sortie</th><th scope="col" class="up-num">Réponses</th><th scope="col" class="up-num">Part</th></tr></thead>
    <tbody>${rows.map(tr).join('')}</tbody>
    <tfoot><tr><th scope="row">Total</th><td></td>${n(sum.input)}${n(sum.cacheRead)}${n(sum.cacheWrite)}${n(sum.output)}<td class="up-num">${esc(int(sum.calls))}</td><td></td></tr></tfoot></table></div>`;
}

// ---------- Fenêtre de l'abonnement ----------
const H = 36e5, WIN_LEN: Record<string, number> = { five_hour: 5 * H, seven_day: 168 * H, seven_day_opus: 168 * H, seven_day_sonnet: 168 * H, seven_day_fable: 168 * H };
const WIN_LABEL: Record<string, string> = { five_hour: 'Session · 5 h', seven_day: 'Semaine', seven_day_opus: 'Semaine · Opus', seven_day_sonnet: 'Semaine · Sonnet', seven_day_fable: 'Semaine · Fable' };
/** Fenêtres réservées à une famille de modèles : seuls ses modèles y comptent. */
const FAMILY: Record<string, string> = { seven_day_opus: 'opus', seven_day_sonnet: 'sonnet', seven_day_fable: 'fable' };
interface Win { key: string; label: string; start: number; end: number; slot: number; family?: string; pct?: number; official: boolean }
function windows(): Win[] {
  const now = Date.now(), meters = quota.sources().find(x => x.id === 'claudecode')?.meters ?? [];
  const out: Win[] = meters.filter(m => m.pct !== null && WIN_LEN[m.key]).map(m => {
    const len = WIN_LEN[m.key] ?? 5 * H, end = m.resetsAt && m.resetsAt > now ? m.resetsAt : now;
    // Début calé sur 10 minutes, comme les tranches lues par l'app Mac.
    return { key: m.key, label: WIN_LABEL[m.key] ?? m.label, start: Math.floor((end - len) / 6e5) * 6e5, end, slot: len > 5 * H ? 4 * H : H / 6, family: FAMILY[m.key], pct: m.pct ?? undefined, official: true };
  });
  // Limites non lues : fenêtres glissantes, qui finissent maintenant.
  if (!out.some(w => w.key === 'five_hour')) out.unshift({ key: 'five_hour', label: '5 dernières heures', start: now - 5 * H, end: now, slot: H / 6, official: false });
  if (!out.some(w => w.key === 'seven_day')) out.push({ key: 'seven_day', label: '7 derniers jours', start: now - 168 * H, end: now, slot: 4 * H, official: false });
  return out;
}

/** Réponses de la fenêtre, par origine et modèle, avec leur heure (ms). */
function windowRows(w: Win): (Row & { t: number })[] {
  const fam = (m: string) => !w.family || m.toLowerCase().includes(w.family);
  const studio = usage.events(w.start).filter(e => e.k.startsWith('claudecode:') && e.t < w.end).map(e => ({ src: 'studio' as Src, model: e.k.slice(11), c: evCounts(e), t: e.t }));
  // Une tranche de 10 minutes compte si elle commence dans la fenêtre (au plus 10 minutes d'écart au bord).
  const local = (ai.cc.local?.slots ?? []).map(r => ({ src: r.src ?? 'other', model: r.model, c: countsOf(r), t: (r.t ?? 0) * 1000 })).filter(r => r.t >= w.start && r.t < w.end);
  return [...studio, ...local].filter(r => fam(r.model));
}

/** Part officielle de la fenêtre (relevés des limites), en escalier, sous les barres. */
function gauge(w: Win, n: number): string {
  if (!w.official) return '';
  const pts = quota.samples(w.key).filter(x => x.t >= w.start && x.t <= w.end);
  const now = Math.min(n, (Date.now() - w.start) / w.slot), y = (p: number) => (100 - Math.max(0, Math.min(100, p))).toFixed(1);
  let d = '';
  pts.forEach((x, i) => { const px = ((x.t - w.start) / w.slot).toFixed(2); d += i ? ` H${px} V${y(x.pct)}` : `M${px} ${y(x.pct)}`; });
  if (pts.length && w.pct !== undefined) d += ` H${now.toFixed(2)} V${y(w.pct)}`;
  const last = w.pct ?? pts[pts.length - 1]?.pct;
  return `<div class="up-gauge" role="img" aria-label="${esc(`Part utilisée selon Anthropic : ${last ?? 0} %`)}">
    <span class="up-gl">Part utilisée, tous appareils<b>${last === undefined ? '—' : esc(`${Math.round(last)} %`)}</b></span>
    <svg viewBox="0 0 ${n} 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${n}" y1="0" y2="0"/><line x1="0" x2="${n}" y1="50" y2="50"/>${d ? `<path d="${d}"/>` : ''}<line class="up-now" x1="${now.toFixed(2)}" x2="${now.toFixed(2)}" y1="0" y2="100"/></svg>
    ${pts.length < 2 ? '<span class="up-gnote">La courbe se remplit à chaque lecture des limites (à l’ouverture de cette page, des réglages…).</span>' : ''}</div>`;
}

function windowSec(): string {
  const ws = windows(), w = ws.find(x => x.key === win) ?? ws[0];
  if (!w) return '';
  const n = Math.max(1, Math.ceil((w.end - w.start) / w.slot)), rows = windowRows(w);
  const series: Series[] = SRCS.map(src => {
    const v = new Array<number>(n).fill(0);
    for (const r of rows) if (r.src === src) { const i = Math.floor((r.t - w.start) / w.slot); if (i >= 0 && i < n) v[i] = (v[i] ?? 0) + value(r.c); }
    return { src, v };
  }).filter(x => x.v.some(Boolean)).map(({ src, v }) => ({
    label: SRC[src].label, color: SRC[src].color,
    points: v.map((val, i) => { const a = new Date(w.start + i * w.slot), b = new Date(w.start + (i + 1) * w.slot);
      const hm = (d: Date) => d.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
      return { key: String(i), label: w.slot < H ? `${hm(a)}–${hm(b)}` : `${a.toLocaleDateString(loc(), { weekday: 'short', day: 'numeric' })} ${hm(a)}–${hm(b)}`, value: val }; }),
  }));
  // Repères : chaque heure pleine (fenêtre de 5 h), chaque minuit (semaine).
  const marks: { at: number; label: string }[] = [];
  for (let i = 0; i < n; i++) {
    const a = new Date(w.start + i * w.slot), prev = new Date(w.start + (i - 1) * w.slot);
    if (w.slot < H ? a.getHours() !== prev.getHours() && i > 0 : a.getDate() !== prev.getDate() && i > 0) marks.push({ at: i - .5, label: w.slot < H ? `${a.getHours()} h` : a.toLocaleDateString(loc(), { weekday: 'short', day: 'numeric' }) });
  }
  const tot = usage.sumCounts(rows.map(r => ['', r.c])), unitWord = measure === 'tokens' ? 'jeton' : 'appel';
  const summaryText = `${w.label} : ${measure === 'tokens' ? usage.fmt(usage.billable(tot)) : int(tot.calls)} ${unitWord}s comptés sur ce Mac`;
  const chips = ws.length > 1 ? `<div class="ag-seg up-seg up-wins" role="radiogroup" aria-label="Fenêtre">${ws.map(x => `<label><input type="radio" name="up-win" value="${esc(x.key)}"${x.key === w.key ? ' checked' : ''}><span>${esc(x.label)}</span></label>`).join('')}</div>` : '';
  const span = `<span class="up-sub">${esc(new Date(w.start).toLocaleString(loc(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }))} → ${esc(new Date(w.end).toLocaleString(loc(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}${w.official ? '' : ' · fenêtre glissante'}</span>`;
  const legend = `<ul class="up-legend">${SRCS.map(sv => { const c = usage.sumCounts(rows.filter(r => r.src === sv).map(r => ['', r.c])); return c.calls || usage.billable(c) ? `<li style="--c:var(--c-${SRC[sv].color})"><span class="up-dot" aria-hidden="true"></span>${esc(SRC[sv].label)}<b>${esc(measure === 'tokens' ? usage.fmt(usage.billable(c)) : int(c.calls))}</b></li>` : ''; }).join('')}</ul>`;
  const wait = localState === 'loading' && !ai.cc.local ? '<p class="up-loading" role="status"><span class="spin"></span><span>Lecture des journaux de Claude Code…</span></p>' : '';
  const off = !ai.cc.onMac() ? '<p class="up-hint">Les journaux de Claude Code ne se lisent que dans l’app Studio pour Mac : seul l’assistant de Studio est compté ici.</p>' : '';
  const plot = series.length ? `<div class="up-plot">${stacked(series, { unit: unitWord, summary: summaryText, marks })}</div>` : `<div class="up-nochart"><p>Rien de consommé sur ce Mac dans cette fenêtre.</p></div>`;
  return `<section class="up-sec" data-mo="in" data-mo-key="up-win" aria-labelledby="up-win-h">
    <header class="up-h"><h2 id="up-win-h">Fenêtre de l’abonnement Claude</h2>${span}</header>${chips}
    <div class="up-chart up-wchart">${legend}${wait}${plot}${gauge(w, n)}</div>
    <p class="up-sub up-wnote">Barres : ce que Claude Code a consommé sur ce Mac, par origine${w.family ? `, modèles ${esc(w.family)} seulement` : ''}. Courbe : la part officielle de la fenêtre, qui compte aussi claude.ai, l’appli mobile et les autres machines du compte ; si elle monte sans barre en dessous, la consommation vient d’ailleurs.</p>${off}
    ${detail(group(rows), `Détail de la fenêtre ${w.label}`)}</section>`;
}

/** Période choisie (7, 30, 90 jours) : Studio (tous fournisseurs) et Claude Code sur ce Mac, par modèle. */
function modelsSec(d: Data): string {
  const first = d.days[0]?.day ?? '', studio: Row[] = d.mode === 'month' ? [] : d.rows.map(([k, c]) => ({ src: provOf(k) === 'claudecode' ? 'studio' : provOf(k), model: k.slice(provOf(k).length + 1), c }));
  const local: Row[] = (ai.cc.local?.days ?? []).filter(r => (r.day ?? '') >= first).map(r => ({ src: r.src ?? 'other', model: r.model, c: countsOf(r) }));
  const rows = group([...studio, ...local]);
  if (!rows.length) return '';
  return `<section class="up-sec" data-mo="in" data-mo-key="up-models" aria-labelledby="up-models-h">
    <header class="up-h"><h2 id="up-models-h">Par origine et par modèle</h2><span class="up-sub">${period} derniers jours · Studio et Claude Code sur ce Mac</span></header>
    ${detail(rows, `Consommation par origine et par modèle, ${period} derniers jours`)}</section>`;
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
  const foot = '<p class="up-foot">Compté par Studio à chaque réponse de l’IA qu’il appelle lui-même (assistant, automatisations). Les agents et Claude Code au terminal n’y figurent pas : ils sont lus dans les journaux de ce Mac (fenêtre et tableau par origine). Aucun montant en argent : les fournisseurs ne l’exposent pas à Studio.</p>';
  if (d.mode === 'none' || d.mode === 'empty-period') return `<div class="up-in">${empty(d)}${windowSec()}${modelsSec(d)}${limits(d)}${d.mode === 'none' ? '' : foot}</div>`;
  const provs = byProvider(d.rows).sort((a, b) => value(b.c) - value(a.c) || usage.billable(b.c) - usage.billable(a.c));
  const total = usage.sumCounts(d.rows);
  return `<div class="up-in"><div class="up-top">${summary(d, provs, total)}${chart(d, provs, total)}</div>${windowSec()}${modelsSec(d)}${totals(d, total)}${limits(d)}${foot}</div>`;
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
  try { win = localStorage.getItem(K_WIN) ?? ''; } catch { win = ''; }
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
  root.addEventListener('change', e => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.name === 'up-win') { win = t.value; save(K_WIN, win); root?.classList.remove('up-rise'); paint(); }
  });
  bindTips(root);
  if (!subscribed) { subscribed = true; usage.onChange(paint); quota.onChange(paint); }
  pending = true;
  paint();
  void quota.refresh().finally(() => { pending = false; paint(); });
  if (ai.cc.onMac() && localState !== 'loading') {
    localState = 'loading';
    void ai.cc.usage().catch(() => null).finally(() => { localState = 'done'; paint(); });
  }
  clearTimeout(riseTimer);
  riseTimer = window.setTimeout(() => root?.classList.remove('up-rise'), 1200);
}

export function unmount(): void {
  clearTimeout(riseTimer);
  root = null; bar = null;
}
