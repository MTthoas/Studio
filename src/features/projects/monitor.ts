// Monitoring du serveur du projet, dans la colonne du Salon (onglet « Serveur »). Le Mac garde une seule connexion SSH
// par serveur et lit /proc (Monitor.swift, op `monitor`) ; ici on interroge toutes les 3 s tant que l'onglet est visible,
// on garde les mesures reçues et on les peint en courbes SVG. Le même panneau porte le réglage « Serveur uniquement ».
import * as bridge from '../../integrations/remote.ts';
import * as infra from './infra.ts';
import { esc } from '../../lib/markdown.ts';
import { icon } from '../../ui/kit.ts';
import type { Project } from './model.ts';

interface Sample { t: number; cpu?: number; mem?: number; memUsed?: number; memTotal?: number; swap?: number; rx?: number; tx?: number; disk?: number; load?: number[] }
interface Proc { pid: number; cpu: number; mem: number; name: string }
interface Reply { ok: boolean; message?: string; running?: boolean; error?: string; interval?: number; samples?: Sample[]; procs?: Proc[]; disk?: { size: number; used: number; free: number; pct: number }; tasks?: string }
interface State { key: string; samples: Sample[]; procs: Proc[]; disk?: Reply['disk']; tasks: string; error: string; running: boolean; loaded: boolean }

const KEEP = 200;
const VPS_KEY = 'studio.vpsOnly';
let st: State = { key: '', samples: [], procs: [], tasks: '', error: '', running: false, loaded: false };
let timer = 0, busy = false, shown: { host: HTMLElement; p: Project; onChange: () => void } | null = null;

/** Ce projet ne travaille que sur son serveur (le Mac n'est plus proposé pour lancer un agent). */
export function vpsOnly(pid: string): boolean { try { return (JSON.parse(localStorage.getItem(VPS_KEY) ?? '{}') as Record<string, boolean>)[pid] === true; } catch { return false; } }
export function setVpsOnly(pid: string, on: boolean): void {
  try { const all = JSON.parse(localStorage.getItem(VPS_KEY) ?? '{}') as Record<string, boolean>; if (on) all[pid] = true; else delete all[pid]; localStorage.setItem(VPS_KEY, JSON.stringify(all)); } catch { /* stockage refusé : le réglage ne sera pas gardé */ }
}

const bytes = (n: number): string => n >= 1e9 ? `${(n / 1e9).toFixed(1)} Go` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : n >= 1e3 ? `${Math.round(n / 1e3)} Ko` : `${Math.round(n)} o`;
const pct = (n: number | undefined): string => n === undefined ? '—' : `${Math.round(n)} %`;

/** Courbe d'une série (0-100 par défaut, ou échelle propre si `max` est donné). */
function spark(vals: (number | undefined)[], max = 100, cls = ''): string {
  const pts = vals.map((v, i) => v === undefined ? null : `${((i / Math.max(1, Math.max(vals.length, 40) - 1)) * 100).toFixed(1)},${(30 - Math.min(1, v / Math.max(max, 1e-9)) * 28 - 1).toFixed(1)}`).filter(Boolean);
  if (pts.length < 2) return `<svg class="mn-svg" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"></svg>`;
  return `<svg class="mn-svg ${cls}" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
}
function tile(label: string, value: string, vals: (number | undefined)[], opts: { max?: number; sub?: string; level?: number } = {}): string {
  const lv = opts.level ?? 0, cls = lv >= 90 ? 'hot' : lv >= 75 ? 'warm' : '';
  return `<div class="mn-tile ${cls}"><div class="mn-h"><span>${label}</span><strong>${value}</strong></div>${spark(vals, opts.max)}${opts.sub ? `<em>${opts.sub}</em>` : ''}</div>`;
}

function html(p: Project): string {
  const servers = infra.knownServers(p.id), only = vpsOnly(p.id), last = st.samples[st.samples.length - 1];
  const name = servers.find(s => s.id === infra.current(p))?.name || servers[0]?.dest || 'serveur';
  const top = `<div class="mn-top"><div><b>${icon('server')}${esc(name)}</b><span class="mn-live${st.running && !st.error ? ' on' : ''}">${st.error ? 'Hors ligne' : st.running ? 'En direct' : 'Connexion…'}</span></div>
    <label class="mn-only" title="Les agents de ce projet travaillent sur le serveur, dans une copie isolée du dépôt distant ; le Mac n’est plus proposé."><input type="checkbox" data-mn="only"${only ? ' checked' : ''}><span>Travailler uniquement sur le serveur</span></label></div>`;
  if (st.error && !last) return `${top}<p class="mn-err">${esc(st.error)}</p>`;
  if (!last) return `${top}<p class="mn-wait">Première mesure dans quelques secondes…</p>`;
  const S = st.samples, net = Math.max(1, ...S.map(s => Math.max(s.rx ?? 0, s.tx ?? 0))), l1 = last.load?.[0];
  const procs = st.procs.map(x => `<tr><td>${esc(x.name)}</td><td>${x.cpu.toFixed(1)} %</td><td>${x.mem.toFixed(1)} %</td></tr>`).join('');
  return `${top}${st.error ? `<p class="mn-err">${esc(st.error)}</p>` : ''}<div class="mn-grid">
    ${tile('Processeur', pct(last.cpu), S.map(s => s.cpu), { level: last.cpu ?? 0 })}
    ${tile('Mémoire', pct(last.mem), S.map(s => s.mem), { level: last.mem ?? 0, sub: last.memTotal ? `${Math.round(last.memUsed ?? 0)} / ${Math.round(last.memTotal)} Mo` : '' })}
    ${tile('Réseau', `↓ ${bytes(last.rx ?? 0)}/s`, S.map(s => s.rx), { max: net, sub: `↑ ${bytes(last.tx ?? 0)}/s` })}
    ${tile('Charge', l1 === undefined ? '—' : l1.toFixed(2), S.map(s => s.load?.[0]), { max: Math.max(1, ...S.map(s => s.load?.[0] ?? 0)), sub: last.load ? `5 min ${last.load[1].toFixed(2)} · 15 min ${last.load[2].toFixed(2)}` : '' })}
  </div>
  ${st.disk ? `<div class="mn-disk"><div class="mn-h"><span>Disque du projet</span><strong>${pct(st.disk.pct)}</strong></div><div class="mn-bar${st.disk.pct >= 90 ? ' hot' : ''}"><i style="width:${Math.min(100, st.disk.pct)}%"></i></div><em>${bytes(st.disk.used)} utilisés · ${bytes(st.disk.free)} libres${st.tasks ? ` · processus ${esc(st.tasks)}` : ''}</em></div>` : ''}
  ${procs ? `<table class="mn-proc"><thead><tr><th>Processus</th><th>CPU</th><th>Mém.</th></tr></thead><tbody>${procs}</tbody></table>` : ''}`;
}

function draw(): void {
  if (!shown) return;
  const { host, p } = shown, h = html(p);
  if (host.dataset.h !== h) { host.innerHTML = h; host.dataset.h = h; }
}

async function tick(): Promise<void> {
  if (!shown || busy) return;
  if (!shown.host.isConnected || shown.host.hidden || document.hidden) return;
  busy = true;
  const { p } = shown, key = `${p.id}|${infra.current(p)}`;
  try {
    if (st.key !== key) st = { key, samples: [], procs: [], tasks: '', error: '', running: false, loaded: false };
    const since = st.samples[st.samples.length - 1]?.t ?? 0;
    const r = await bridge.call('agent', 'server', { project: p.id, op: 'monitor', server: infra.current(p), since }, 20000) as unknown as Reply;
    if (st.key !== key) return;
    if (!r.ok) st.error = r.message ?? 'Monitoring indisponible.';
    else {
      st.error = r.error ?? ''; st.running = !!r.running; st.procs = r.procs ?? []; st.disk = r.disk?.size ? r.disk : st.disk; st.tasks = r.tasks ?? '';
      st.samples = [...st.samples, ...(r.samples ?? [])].slice(-KEEP);
    }
    st.loaded = true;
  } catch (e) { st.error = e instanceof Error ? e.message : 'Monitoring indisponible.'; }
  finally { busy = false; draw(); }
}

/** Peint le panneau dans `host` et lance l'interrogation ; `onChange` : le réglage « serveur uniquement » a changé. */
export function mount(host: HTMLElement, p: Project, onChange: () => void): void {
  const fresh = !shown || shown.host !== host || shown.p.id !== p.id;
  shown = { host, p, onChange };
  if (fresh) { host.dataset.h = ''; host.onchange = e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.mn === 'only' && shown) { setVpsOnly(shown.p.id, t.checked); shown.onChange(); draw(); }
  }; }
  draw();
  if (!timer) { timer = window.setInterval(() => { void tick(); }, 3000); void tick(); }
}
/** Arrête l'interrogation (onglet masqué : la connexion SSH du Mac s'éteint seule au bout d'une minute). */
export function stop(): void { if (timer) { clearInterval(timer); timer = 0; } shown = null; }
