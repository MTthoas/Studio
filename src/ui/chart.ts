// Petits graphiques de Studio, en HTML et SVG (pas de bibliothèque) : histogramme d'une série, jauge, bande d'états,
// courbes multi-séries, anneau, jauge en arc, barres horizontales.
// Règles : une seule couleur par série, barres fines à bout arrondi posées sur une ligne de base discrète,
// étiquettes sélectives (total en titre, maximum), infobulle au survol, et un tableau lisible par les lecteurs d'écran.
import { esc } from '../lib/markdown.ts';
import { lang } from './i18n.ts';

/** Les dates suivent la langue de l'interface ; les nombres gardent le format de `fmt`. */
const loc = (): string => lang() === 'fr' ? 'fr-FR' : 'en-GB';

export interface Point { key: string; label: string; value: number }

export const fmt = (n: number): string => n >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : n >= 1e4 ? `${Math.round(n / 1e3)} k` : n >= 1e3 ? `${(n / 1e3).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k` : String(n);

/** Les `days` derniers jours (du plus ancien à aujourd'hui), au format AAAA-MM-JJ. */
export function lastDays(days: number, values: Record<string, number>): Point[] {
  const out: Point[] = [], d = new Date();
  d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - days + 1);
  for (let i = 0; i < days; i++) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.push({ key, label: d.toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short' }), value: values[key] ?? 0 });
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/** Histogramme d'une série : `unit` nomme ce qui est compté (« commit », « token »). */
export function bars(points: Point[], { color, unit, units = unit + 's', summary }: { color: string; unit: string; units?: string; summary: string }): string {
  const max = Math.max(1, ...points.map(p => p.value)), peak = points.reduce((a, b) => (b.value > a.value ? b : a), points[0] ?? { key: '', label: '', value: 0 });
  const word = (n: number) => `${fmt(n)} ${n > 1 ? units : unit}`;
  return `<figure class="ch" style="--c:var(--c-${color})" role="img" aria-label="${esc(summary)}">
    <div class="ch-plot">${peak.value ? `<span class="ch-max">max ${esc(fmt(peak.value))}</span>` : ''}
      ${points.map(p => `<span class="ch-col" data-tip="${esc(`${p.label} · ${word(p.value)}`)}"><i style="height:${p.value ? Math.max(3, p.value / max * 100) : 0}%"></i></span>`).join('')}</div>
    <figcaption class="ch-x"><span>${esc(points[0]?.label ?? '')}</span><span>aujourd’hui</span></figcaption>
    <table class="sr-only"><caption>${esc(summary)}</caption>${points.filter(p => p.value).map(p => `<tr><th>${esc(p.label)}</th><td>${esc(word(p.value))}</td></tr>`).join('')}</table></figure>`;
}

/** Une série d'un histogramme empilé ou d'une courbe : un dépôt, une source… `dash` : trait pointillé (courbes seulement). */
export interface Series { label: string; color: string; points: Point[]; dash?: boolean }
/** Repères de l'axe des X : une date par semaine en remontant depuis aujourd'hui, la plus récente étant « aujourd’hui ». */
function ticks(points: Point[]): string {
  const n = points.length; if (!n) return '';
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i -= 7) {
    const p = points[i]; if (!p) continue;
    const short = i === n - 1 ? 'aujourd’hui' : new Date(`${p.key}T12:00:00`).toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
    out.push(`<span style="--x:${((i + .5) / n * 100).toFixed(2)}%">${esc(short)}</span>`);
  }
  return `<figcaption class="ch-ticks">${out.reverse().join('')}</figcaption>`;
}
/**
 * Histogramme empilé : une couleur par série (ex. un dépôt par rôle), lignes de repère, une date par semaine,
 * infobulle détaillée par jour. Une seule série donne un histogramme simple.
 */
/** `marks` remplace les repères par semaine (colonnes qui ne sont pas des jours : heures d'une fenêtre…) : index de colonne et texte. */
export function stacked(series: Series[], { unit, units = unit + 's', summary, marks }: { unit: string; units?: string; summary: string; marks?: { at: number; label: string }[] }): string {
  const days = series[0]?.points ?? [];
  const totals = days.map((_, i) => series.reduce((a, s) => a + (s.points[i]?.value ?? 0), 0));
  const max = Math.max(1, ...totals), peak = Math.max(0, ...totals);
  const word = (n: number) => `${fmt(n)} ${n > 1 ? units : unit}`;
  const cols = days.map((d, i) => {
    const tot = totals[i] ?? 0;
    const detail = series.length > 1 ? series.filter(s => s.points[i]?.value).map(s => `${s.label} ${fmt(s.points[i]?.value ?? 0)}`).join(' · ') : '';
    const segs = series.map(s => { const v = s.points[i]?.value ?? 0; return v ? `<i style="--c:var(--c-${s.color});flex-grow:${v}"></i>` : ''; }).join('');
    return `<span class="ch-col${i === days.length - 1 ? ' now' : ''}" data-tip="${esc(`${d.label} · ${word(tot)}${detail ? ` (${detail})` : ''}`)}"><b style="height:${tot ? Math.max(4, tot / max * 100) : 0}%">${segs}</b></span>`;
  }).join('');
  return `<figure class="ch ch-stack" role="img" aria-label="${esc(summary)}">
    <div class="ch-plot"><span class="ch-grid" aria-hidden="true"><i></i><i></i><i></i></span>${peak ? `<span class="ch-max">${esc(fmt(peak))}</span>` : ''}${cols}</div>${marks ? `<figcaption class="ch-ticks">${marks.map(m => `<span style="--x:${((m.at + .5) / Math.max(1, days.length) * 100).toFixed(2)}%">${esc(m.label)}</span>`).join('')}</figcaption>` : ticks(days)}
    <table class="sr-only"><caption>${esc(summary)}</caption>${days.map((d, i) => totals[i] ? `<tr><th>${esc(d.label)}</th><td>${esc(word(totals[i] ?? 0))}</td></tr>` : '').join('')}</table></figure>`;
}
/** Somme des `n` derniers jours, et des `n` d'avant (pour une tendance). */
export function lastVsPrev(points: Point[], n = 7): [number, number] {
  const v = points.map(p => p.value), len = v.length;
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  return [sum(v.slice(len - n)), sum(v.slice(Math.max(0, len - 2 * n), len - n))];
}
/** Pastille de tendance « ↑ 40 % » sur 7 jours ; une baisse reste neutre (moins de commits n'est pas une alerte). */
export function trend(cur: number, prev: number, span = '7 j'): string {
  if (!cur && !prev) return '';
  if (!prev) return `<span class="ch-trend up" title="Rien les ${span} précédents">nouveau · ${span}</span>`;
  const pct = Math.round((cur - prev) / prev * 100);
  if (pct === 0) return `<span class="ch-trend" title="Par rapport aux ${span} précédents">= · ${span}</span>`;
  return `<span class="ch-trend ${pct > 0 ? 'up' : 'down'}" title="Par rapport aux ${span} précédents">${pct > 0 ? '↑' : '↓'} ${Math.abs(pct)} % · ${span}</span>`;
}

/** Jauge d'avancement (une seule couleur) : `done` sur `total`. */
export function meter(done: number, total: number, color = 'green'): string {
  const pct = total ? Math.round(done / total * 100) : 0;
  return `<div class="ch-meter" style="--c:var(--c-${color})" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Avancement ${pct} %"><i style="width:${pct}%"></i></div>`;
}

// ---------- Courbes, anneau, jauge en arc, barres horizontales ----------
// Même grammaire que plus haut : une couleur par série (variables --c-*), repères discrets, infobulle au survol,
// figure role="img" dont l'aria-label résume les chiffres, et un tableau pour les lecteurs d'écran.

/** Une part d'un anneau, ou une ligne de barres horizontales. `tip` remplace l'infobulle par défaut. */
export interface Part { label: string; value: number; color: string; tip?: string }

const f2 = (n: number): string => (Math.round(n * 100) / 100).toString();
/** Maximum « rond » au-dessus de `n` (1, 2, 2,5, 5 ou 10 fois une puissance de dix), pour que la ligne du haut tombe juste. */
function nice(n: number): number {
  if (n <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(n)), r = n / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p;
}

/**
 * Courbes multi-séries (une couleur par série) sur des points communs, ex. une valeur par semaine.
 * `ticks` : libellés courts de l'axe des X (un par point, sinon les libellés des points). La légende donne le total de chaque série.
 */
export function lines(series: Series[], { unit, units = unit + 's', summary, ticks: labels }: { unit: string; units?: string; summary: string; ticks?: string[] }): string {
  const pts = series[0]?.points ?? [], n = pts.length;
  const top = nice(Math.max(0, ...series.flatMap(s => s.points.map(p => p.value))));
  const word = (v: number) => `${fmt(v)} ${v > 1 ? units : unit}`;
  const x = (i: number) => (n > 1 ? i / (n - 1) * 100 : 50), y = (v: number) => 100 - v / top * 100;
  const paths = series.map(s => `<path d="${s.points.map((p, i) => `${i ? 'L' : 'M'}${f2(x(i))} ${f2(y(p.value))}`).join('')}" style="stroke:var(--c-${s.color})"${s.dash ? ' stroke-dasharray="4 4"' : ''} vector-effect="non-scaling-stroke"/>`).join('');
  const dots = series.map(s => { const last = s.points[n - 1]; return last ? `<i class="ch-dot" style="--c:var(--c-${s.color});left:${f2(x(n - 1))}%;top:${f2(y(last.value))}%"></i>` : ''; }).join('');
  const w = n > 1 ? 100 / (n - 1) : 100;
  const hits = pts.map((p, i) => {
    const vals = series.map(s => ({ s, v: s.points[i]?.value ?? 0 })), tot = vals.reduce((a, b) => a + b.v, 0);
    const detail = series.length > 1 ? vals.filter(o => o.v).map(o => `${o.s.label} ${fmt(o.v)}`).join(' · ') : '';
    const left = Math.max(0, x(i) - w / 2), right = Math.min(100, x(i) + w / 2);
    return `<span class="ch-hit" style="left:${f2(left)}%;width:${f2(right - left)}%;--x:${f2((x(i) - left) / (right - left) * 100)}%" data-tip="${esc(`${p.label} · ${word(tot)}${detail ? ` (${detail})` : ''}`)}"></span>`;
  }).join('');
  const every = Math.max(1, Math.ceil(n / 8)), tk = pts.map((p, i) => (i % every && i !== n - 1 ? '' : `<span style="--x:${f2(x(i))}%">${esc(labels?.[i] ?? p.label)}</span>`)).join('');
  const legend = series.map(s => { const t = s.points.reduce((a, p) => a + p.value, 0); return `<li><i class="ch-key${s.dash ? ' dash' : ''}" style="--c:var(--c-${s.color})"></i><span>${esc(s.label)}</span><b>${esc(fmt(t))}</b></li>`; }).join('');
  return `<figure class="ch ch-lines" role="img" aria-label="${esc(summary)}">
    <div class="ch-lplot"><span class="ch-grid" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="ch-max">${esc(fmt(top))}</span>
      <div class="ch-lbox"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">${paths}</svg>${dots}${hits}</div></div>
    <figcaption class="ch-ticks">${tk}</figcaption>
    <ul class="ch-legend">${legend}</ul>
    <table class="sr-only"><caption>${esc(summary)}</caption><tr><th></th>${series.map(s => `<th>${esc(s.label)}</th>`).join('')}</tr>${pts.map((p, i) => `<tr><th>${esc(p.label)}</th>${series.map(s => `<td>${esc(fmt(s.points[i]?.value ?? 0))}</td>`).join('')}</tr>`).join('')}</table></figure>`;
}

/** Anneau de répartition : une part par couleur, en partant de midi dans le sens des aiguilles d'une montre. `center`/`sub` : texte au milieu. */
export function ring(parts: Part[], { unit, units = unit + 's', summary, center = '', sub = '' }: { unit: string; units?: string; summary: string; center?: string; sub?: string }): string {
  const live = parts.filter(p => p.value > 0), total = live.reduce((a, p) => a + p.value, 0);
  const word = (v: number) => `${fmt(v)} ${v > 1 ? units : unit}`, gap = live.length > 1 ? 1.2 : 0;
  let acc = 0;
  const segs = live.map(p => {
    const share = p.value / total * 100, len = Math.max(.3, share - gap);
    const s = `<circle class="ch-seg" cx="21" cy="21" r="15.9155" style="stroke:var(--c-${p.color})" stroke-dasharray="${f2(len)} ${f2(100 - len)}" stroke-dashoffset="${f2(25 - acc - gap / 2)}" data-tip="${esc(p.tip ?? `${p.label} · ${word(p.value)} · ${Math.round(share)} %`)}"/>`;
    acc += share; return s;
  }).join('');
  return `<figure class="ch ch-ring" role="img" aria-label="${esc(summary)}">
    <svg viewBox="0 0 42 42" aria-hidden="true" focusable="false"><circle class="ch-track" cx="21" cy="21" r="15.9155"/>${segs}</svg>
    ${center ? `<figcaption class="ch-mid"><b>${esc(center)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</figcaption>` : ''}
    <table class="sr-only"><caption>${esc(summary)}</caption>${live.map(p => `<tr><th>${esc(p.label)}</th><td>${esc(word(p.value))}</td></tr>`).join('')}</table></figure>`;
}

/**
 * Jauge en arc segmenté (240°) : `value` sur `max`, les segments atteints prennent la couleur `color`.
 * `center`/`sub` : texte au milieu de l'arc (ex. « 42 % », « du budget »).
 */
export function arc(value: number, max: number, { color, summary, center = '', sub = '', segments = 30 }: { color: string; summary: string; center?: string; sub?: string; segments?: number }): string {
  const part = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0, lit = value > 0 ? Math.max(1, Math.round(part * segments)) : 0;
  const ray = (deg: number, r: number) => [50 + r * Math.cos(deg * Math.PI / 180), 50 - r * Math.sin(deg * Math.PI / 180)] as const;
  const segs = Array.from({ length: segments }, (_, i) => {
    const deg = 210 - (i + .5) / segments * 240, [x1, y1] = ray(deg, 34), [x2, y2] = ray(deg, 44);
    return `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}"${i < lit ? ' class="on"' : ''}/>`;
  }).join('');
  return `<figure class="ch ch-arc" style="--c:var(--c-${color})" role="img" aria-label="${esc(summary)}">
    <svg viewBox="0 0 100 78" aria-hidden="true" focusable="false">${segs}</svg>
    ${center ? `<figcaption class="ch-mid"><b>${esc(center)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</figcaption>` : ''}</figure>`;
}

/** Barres horizontales, de la plus longue à la plus courte ; la valeur est écrite au bout de chaque ligne. */
export function hbars(parts: Part[], { unit, units = unit + 's', summary }: { unit: string; units?: string; summary: string }): string {
  const rows = [...parts].filter(p => p.value > 0).sort((a, b) => b.value - a.value), max = Math.max(1, ...rows.map(p => p.value));
  const word = (v: number) => `${fmt(v)} ${v > 1 ? units : unit}`;
  return `<figure class="ch ch-hbars" role="img" aria-label="${esc(summary)}">
    ${rows.map(p => `<div class="ch-hrow" data-tip="${esc(p.tip ?? `${p.label} · ${word(p.value)}`)}"><span class="ch-hl">${esc(p.label)}</span><span class="ch-ht"><i style="--c:var(--c-${p.color});width:${f2(Math.max(1.5, p.value / max * 100))}%"></i></span><span class="ch-hv">${esc(fmt(p.value))}</span></div>`).join('')}
    <table class="sr-only"><caption>${esc(summary)}</caption>${rows.map(p => `<tr><th>${esc(p.label)}</th><td>${esc(word(p.value))}</td></tr>`).join('')}</table></figure>`;
}

export interface Run { at: string; state: 'success' | 'failure' | 'pending'; label: string; url?: string }
const STATE: Record<Run['state'], [string, string]> = { success: ['green', 'réussie'], failure: ['red', 'en échec'], pending: ['amber', 'en cours'] };
/** Bande des dernières exécutions de CI, de la plus ancienne à la plus récente (couleur + libellé au survol). */
export function strip(runs: Run[]): string {
  return `<div class="ch-strip" role="list">${runs.map(r => `<a role="listitem" class="ch-run" style="--c:var(--c-${STATE[r.state][0]})" ${r.url ? `href="${esc(r.url)}" target="_blank" rel="noopener"` : ''} data-tip="${esc(`${r.label} · ${STATE[r.state][1]}`)}" aria-label="${esc(`${r.label} : ${STATE[r.state][1]}`)}"></a>`).join('')}</div>`;
}

// ---------- Infobulle partagée ----------
let tip: HTMLElement | null = null;
function show(t: HTMLElement): void {
  tip ??= Object.assign(document.createElement('div'), { className: 'ch-tip' });
  if (!tip.isConnected) document.body.append(tip);
  tip.textContent = t.dataset.tip ?? '';
  const r = t.getBoundingClientRect(), w = tip.offsetWidth;
  tip.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))}px`;
  tip.style.top = `${r.top - tip.offsetHeight - 8}px`;
  tip.classList.add('on');
}
/** Active les infobulles des graphiques dans `root` (une seule fois par élément). */
let global = false;
export function bindTips(root: HTMLElement): void {
  if (!global) {
    global = true;
    // L'infobulle disparaît dès que le pointeur quitte un graphique, qu'on fait défiler ou qu'on change de vue.
    document.addEventListener('pointerover', e => { if (!(e.target as HTMLElement).closest?.('[data-tip]')) tip?.classList.remove('on'); }, true);
    addEventListener('scroll', () => tip?.classList.remove('on'), true);
    document.addEventListener('pointerdown', () => tip?.classList.remove('on'), true);
  }
  if (root.dataset.tips) return;
  root.dataset.tips = '1';
  root.addEventListener('pointerover', e => { const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]'); if (t && root.contains(t)) show(t); });
  root.addEventListener('pointerout', e => { if ((e.target as HTMLElement).closest('[data-tip]')) tip?.classList.remove('on'); });
}
