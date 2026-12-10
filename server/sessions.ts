// Sessions Claude Code d'un projet, lues sur le serveur dans <claudeHome>/projects/<dossier encodé>/*.jsonl.
// Portage en Node de native/Shared/Sessions.swift (list, detail, subagent, cwd, lineDelta) : mêmes règles de lecture
// et mêmes formes JSON, pour que la page lise le serveur comme elle lit le pont Swift. Lecture seule et incrémentale :
// seules les lignes ajoutées depuis la dernière lecture sont analysées. Laissés de côté : delete, daily, journal, latest, branch.
// Écarts voulus : pas de Codex (champ `codex` absent), `quota` toujours null, lecture bornée (64 Mo), aucun lien symbolique suivi.
import { readdir, lstat, open, constants } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';

export const claudeHome = (): string => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');

type Obj = Record<string, unknown>;
type Lines = { add: number; del: number };

const MAX_READ = 64 * 1024 * 1024;   // octets lus d'un journal en une fois (le Swift ne borne pas)
const MAX_ENTRIES = 10000;           // entrées examinées par dossier
const SESSION_ID = /^[A-Za-z0-9-]{1,64}$/;
const AGENT_ID = /^[A-Za-z0-9_-]{1,80}$/; // le Swift accepte aussi « _ » (ex. agent-aprompt_suggestion)
const FORCED_OPEN = '<portier id="', FORCED_CLOSE = '</portier-message>';
const IMG_MARK = '\n\n<images-jointes>\n', IMG_END = '\n</images-jointes>', IMG_DIR = '/.git/studio-images/';
const NOTES_MARK = '\n\n<notes-liees>\n';
const EDITS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];

const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown): string | undefined => typeof x === 'string' ? x : undefined;
const int = (x: unknown): number => Number.isInteger(x) ? x as number : 0;
const objs = (x: unknown): Obj[] | undefined => Array.isArray(x) && x.every(isObj) ? x as Obj[] : undefined;

/** Coupe à `n` caractères (points de code) et ajoute « … ». */
function clip(s: string, n: number): string {
  if (s.length <= n) return s;
  const a = Array.from(s);
  return a.length > n ? a.slice(0, n).join('') + '…' : s;
}

/** Lignes ajoutées et retirées par un appel d'outil d'écriture (estimation : lignes du nouveau et de l'ancien texte). */
export function lineDelta(name: string, input: Record<string, unknown>): Lines {
  const n = (s: unknown) => typeof s === 'string' && s !== '' ? s.split('\n').length : 0;
  if (name === 'Write') return { add: n(input.content), del: 0 };
  if (name === 'Edit') return { add: n(input.new_string), del: n(input.old_string) };
  if (name === 'MultiEdit') return (objs(input.edits) ?? []).reduce((t, e) => ({ add: t.add + n(e.new_string), del: t.del + n(e.old_string) }), { add: 0, del: 0 });
  return { add: 0, del: 0 };
}

/** Action du fil : les champs vides sont absents, comme dans le Swift. */
type Action = Obj & { at: string; kind: string; text: string };
const action = (at: string, kind: string, text: string, more: Obj = {}): Action => {
  const a: Action = { at, kind, text };
  for (const [k, v] of Object.entries(more)) if (Array.isArray(v) ? v.length : typeof v === 'number' ? v > 0 : v) a[k] = v;
  return a;
};

class State {
  offset = 0; mtime = 0;
  title = ''; branch = ''; started = ''; updated = ''; lastPrompt = ''; firstPrompt = ''; cwd = '';
  /** Heure du dernier vrai échange (demande ou réponse), pour ranger les conversations. */
  active = '';
  models = new Set<string>();
  /** Tokens déjà comptés par réponse (`message.id` → entrée, sortie, lectures, écritures du cache). Une réponse est écrite en
   *  plusieurs lignes et seule la dernière porte le vrai `output_tokens` : on garde le maximum et on n'ajoute que la différence. */
  usage = new Map<string, number[]>();
  /** Messages forcés déjà montrés (identifiant du bloc du portier) : un même message relu deux fois n'en fait qu'un. */
  forced = new Set<string>();
  tokIn = 0; tokOut = 0; tokCacheRead = 0; tokCacheWrite = 0; prompts = 0; added = 0; removed = 0;
  tools = new Map<string, number>(); files: string[] = [];
  fileLines = new Map<string, Lines>();
  /** Consigne complète (la première demande) et dernier texte écrit : consigne et compte rendu d'un sous-agent. */
  firstFull = ''; lastText = '';
  actions: Action[] = [];
}

const states = new Map<string, State>(), touched = new Map<string, number>(), metas = new Map<string, { type: string; title: string }>();
let pruned = Date.now(), anon = 0;

// Un seul traitement à la fois, comme la file du Swift : deux lectures du même journal ne comptent pas deux fois ses lignes.
let chain: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => { const r = chain.then(f); chain = r.then(() => {}, () => {}); return r; };

// ---------- Fichiers ----------

/** Dossiers de sessions d'un projet : le dossier lui-même et ses copies isolées (.claude/worktrees/). Même règle que Claude Code :
 *  chaque unité UTF-16 hors [a-zA-Z0-9] devient « - ». Jamais un lien symbolique. */
async function dirs(project: string): Promise<string[]> {
  if (typeof project !== 'string' || !project) return [];
  const root = join(claudeHome(), 'projects'), encoded = project.replace(/[^a-zA-Z0-9]/g, '-');
  const names = await readdir(root, { withFileTypes: true }).catch(() => []);
  return names.filter(d => d.isDirectory() && (d.name === encoded || d.name.startsWith(encoded + '--claude-worktrees-'))).map(d => join(root, d.name));
}

/** Fichiers ordinaires d'un dossier (sans lien symbolique) passant `keep`, avec leur date de modification, les plus récents d'abord. */
async function listFiles(dir: string, keep: (name: string) => boolean): Promise<{ path: string; mtime: number }[]> {
  const out: { path: string; mtime: number }[] = [];
  for (const e of (await readdir(dir, { withFileTypes: true }).catch(() => [])).slice(0, MAX_ENTRIES)) {
    if (!e.isFile() || !keep(e.name)) continue;
    const s = await lstat(join(dir, e.name)).catch(() => null);
    if (s?.isFile()) out.push({ path: join(dir, e.name), mtime: s.mtimeMs });
  }
  return out;
}
const byRecent = (a: { mtime: number }, b: { mtime: number }) => b.mtime - a.mtime;

async function files(project: string): Promise<{ path: string; mtime: number }[]> {
  const all = (await Promise.all((await dirs(project)).map(d => listFiles(d, n => n.endsWith('.jsonl'))))).flat();
  return all.sort(byRecent);
}

/** Journal d'une session. L'identifiant est validé avant tout accès disque. */
async function file(project: string, session: string): Promise<string | null> {
  if (!SESSION_ID.test(session)) return null;
  for (const d of await dirs(project)) {
    const p = join(d, session + '.jsonl');
    if ((await lstat(p).catch(() => null))?.isFile()) return p;
  }
  return null;
}

/** Lit au plus `len` octets d'un fichier ordinaire à partir de `pos`, sans suivre de lien symbolique. */
async function readAt(path: string, pos: number, len: number): Promise<Buffer | null> {
  const h = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => null);
  if (!h) return null;
  try { const b = Buffer.alloc(len), { bytesRead } = await h.read(b, 0, len, pos); return b.subarray(0, bytesRead); }
  catch { return null; } finally { await h.close().catch(() => {}); }
}

// ---------- Lecture d'une ligne du journal ----------

/** Chemins d'images d'un bloc `<images-jointes>` dans un texte (Agents.swift, AgentImages.split), et le texte sans le bloc. */
function splitImages(text: string): { text: string; paths: string[] } {
  const r = text.indexOf(IMG_MARK);
  if (r < 0) return { text, paths: [] };
  const after = text.slice(r + IMG_MARK.length), e = after.indexOf(IMG_END);
  const inner = e >= 0 ? after.slice(0, e) : after, tail = e >= 0 ? after.slice(e + IMG_END.length) : '';
  const paths: string[] = [];
  for (const line of inner.split('\n')) {
    const dot = line.indexOf('.');
    if (dot <= 0 || !/^[0-9]+$/.test(line.slice(0, dot))) continue;
    let p = line.slice(dot + 1).trim();
    const sep = p.indexOf(' — ');
    if (sep >= 0) p = p.slice(0, sep);
    if (p.startsWith('/') && p.includes(IMG_DIR)) paths.push(p);
  }
  return { text: text.slice(0, r) + tail, paths };
}

const push = (st: State, a: Action) => { st.actions.push(a); if (st.actions.length > 120) st.actions.splice(0, st.actions.length - 120); };

/** Message forcé remis pendant un tour (hooks d'AgentGuard) : le bloc du portier (`<portier id="f-…">` … `</portier-message>`) est
 *  cherché dans le contexte de hook et montré comme une demande, une fois par identifiant. Jamais dans une réponse de l'agent. */
function forced(e: Obj, ts: string, st: State): boolean {
  const type = str(e.type) ?? '';
  if (type === 'assistant' || e.isSidechain === true) return false;
  const texts: string[] = [];
  if (type === 'user') {
    if (!isObj(e.message)) return false;
    const c = e.message.content;
    if (typeof c === 'string') texts.push(c);
    else if (e.isMeta === true && Array.isArray(c)) for (const b of c) if (isObj(b) && b.type === 'text' && typeof b.text === 'string') texts.push(b.text);
  } else {
    const walk = (x: unknown, depth: number) => {
      if (depth >= 6 || texts.length >= 20) return;
      if (typeof x === 'string') { if (x.includes(FORCED_OPEN)) texts.push(x); }
      else if (Array.isArray(x)) for (const v of x) walk(v, depth + 1);
      else if (isObj(x)) for (const v of Object.values(x)) walk(v, depth + 1);
    };
    walk(e, 0);
  }
  let hit = false;
  for (const t of texts) {
    let rest = t;
    for (let i = rest.indexOf(FORCED_OPEN); i >= 0; i = rest.indexOf(FORCED_OPEN)) {
      hit = true;
      const block = rest.slice(i), end = block.indexOf(FORCED_CLOSE);
      if (end < 0) break;
      const text = block.slice(0, end + FORCED_CLOSE.length);
      rest = block.slice(end + FORCED_CLOSE.length);
      // Identifiant posé par porter.ts (« f-… ») : un gabarit lu dans du code (`${id}`) ne passe pas.
      const id = text.slice(FORCED_OPEN.length).split('"')[0];
      if (!id.startsWith('f-') || id.length >= 40 || !/^[A-Za-z0-9-]+$/.test(id) || st.forced.has(id)) continue;
      st.forced.add(id);
      const pics = splitImages(text);
      st.prompts++; if (ts) st.active = ts;
      push(st, action(ts, 'prompt', clip(pics.text, 4000), { images: pics.paths }));
    }
  }
  return hit;
}

function ingest(e: Obj, st: State): void {
  const ts = str(e.timestamp) ?? '';
  if (ts) { if (!st.started) st.started = ts; st.updated = ts; }
  const gb = str(e.gitBranch); if (gb) st.branch = gb;
  if (!st.cwd && typeof e.cwd === 'string') st.cwd = e.cwd;
  if (forced(e, ts, st)) return;
  const type = str(e.type) ?? '', msg = isObj(e.message) ? e.message : undefined;
  if (type === 'ai-title') { const t = str(e.aiTitle); if (t !== undefined) st.title = t; }
  else if (type === 'user') {
    // Résumé écrit par Claude Code quand il compacte le contexte : la page n'en montre qu'une ligne (action `compact`, sans texte).
    if (e.isCompactSummary === true || e.isVisibleInTranscriptOnly === true || str(msg?.content)?.startsWith('This session is being continued from a previous conversation')) {
      push(st, action(ts, 'compact', '')); return;
    }
    if (e.isMeta === true || !msg) return;
    // La consigne d'un sous-agent peut être écrite en blocs de texte plutôt qu'en une seule chaîne.
    let content = str(msg.content);
    if (content === undefined && e.isSidechain === true && Array.isArray(msg.content) && msg.content.length && msg.content.every(b => isObj(b) && b.type === 'text'))
      content = msg.content.map(b => str((b as Obj).text)).filter(t => t !== undefined).join('\n');
    if (content === undefined) return;
    // Notes liées scellées : jamais lues ni renvoyées. Images jointes : leurs chemins vont à la page, pas le bloc.
    const n = content.indexOf(NOTES_MARK);
    const pics = splitImages(n >= 0 ? content.slice(0, n) : content), text = pics.text.trim();
    if (!text || text.startsWith('<')) return;
    st.prompts++; st.lastPrompt = clip(text, 300);
    if (ts) st.active = ts;
    if (!st.firstPrompt) { st.firstPrompt = st.lastPrompt; st.firstFull = clip(text, 2000); }
    push(st, action(ts, 'prompt', clip(text, 4000), { images: pics.paths }));
  } else if (type === 'assistant') {
    if (!msg) return;
    if (ts) st.active = ts;
    const id = str(msg.id) ?? `anon-${anon++}`, model = str(msg.model);
    if (model && !model.startsWith('<')) st.models.add(model);
    if (isObj(msg.usage)) {
      const u = msg.usage, cur = [int(u.input_tokens), int(u.output_tokens), int(u.cache_read_input_tokens), int(u.cache_creation_input_tokens)];
      const old = st.usage.get(id) ?? [0, 0, 0, 0], best = cur.map((n, i) => Math.max(n, old[i] ?? 0));
      st.usage.set(id, best);
      st.tokIn += best[0]! - old[0]!; st.tokOut += best[1]! - old[1]!;
      st.tokCacheRead += best[2]! - old[2]!; st.tokCacheWrite += best[3]! - old[3]!;
    }
    for (const b of objs(msg.content) ?? []) {
      const text = str(b.text), name = str(b.name);
      if (b.type === 'text' && text) { st.lastText = clip(text, 4000); push(st, action(ts, 'text', clip(text, 16000))); }
      if (b.type !== 'tool_use' || name === undefined) continue;
      st.tools.set(name, (st.tools.get(name) ?? 0) + 1);
      const input = isObj(b.input) ? b.input : {};
      const path = str(input.file_path) ?? str(input.path) ?? '';
      const writes = EDITS.includes(name) && !!path;
      if (writes) { st.files = st.files.filter(f => f !== path); st.files.unshift(path); if (st.files.length > 40) st.files.pop(); }
      const detail = path || str(input.description) || str(input.command) || str(input.pattern) || '';
      const d = lineDelta(name, input), more: Obj = { add: d.add, del: d.del };
      st.added += d.add; st.removed += d.del;
      if (writes) {
        more.file = path;
        if (name === 'Write') more.new = clip(str(input.content) ?? '', 1500);
        else if (name === 'Edit') { more.old = clip(str(input.old_string) ?? '', 1500); more.new = clip(str(input.new_string) ?? '', 1500); }
        else if (name === 'MultiEdit') {
          const edits = (objs(input.edits) ?? []).slice(0, 4), join4 = (k: string) => clip(edits.map(x => str(x[k])).filter(t => t !== undefined).join('\n⋯\n'), 1500);
          more.old = join4('old_string'); more.new = join4('new_string');
        } else more.new = clip(str(input.new_source) ?? '', 1500);
        const f = st.fileLines.get(path) ?? { add: 0, del: 0 };
        st.fileLines.set(path, { add: f.add + d.add, del: f.del + d.del });
      }
      if (name === 'Agent' || name === 'Task') { more.to = clip(str(input.subagent_type) ?? '', 80); more.body = clip(str(input.prompt) ?? '', 4000); }
      push(st, action(ts, 'tool:' + name, clip(detail, 240), more));
    }
  }
}

/** Met à jour l'état d'une session en lisant seulement la fin ajoutée du fichier (au plus 64 Mo à la fois). */
async function refresh(path: string, again = true): Promise<State | null> {
  touched.set(path, Date.now());
  const s = await lstat(path).catch(() => null);
  if (!s?.isFile()) return null;
  let st = states.get(path);
  if (st && s.size === st.offset) { st.mtime = s.mtimeMs; return st; } // rien de nouveau : on n'ouvre même pas le fichier
  if (st && s.size < st.offset) { states.delete(path); return again ? refresh(path, false) : null; } // fichier réécrit : on repart de zéro
  if (!st) st = new State();
  st.mtime = s.mtimeMs;
  states.set(path, st);
  let from = st.offset;
  if (s.size - from > MAX_READ) { // journal énorme : on ne garde que sa fin, à partir d'une ligne entière
    const skip = await readAt(path, s.size - MAX_READ, MAX_READ);
    const nl = skip ? skip.indexOf(0x0A) : -1;
    if (!skip || nl < 0) { st.offset = s.size; return st; }
    from = s.size - MAX_READ + nl + 1;
  }
  const data = await readAt(path, from, Math.min(MAX_READ, s.size - from));
  if (!data) return null;
  const last = data.lastIndexOf(0x0A);
  if (last < 0) { st.offset = data.length >= MAX_READ ? from + data.length : from; return st; } // ligne incomplète : on attend
  for (const line of data.subarray(0, last + 1).toString('utf8').split('\n')) {
    if (!line) continue;
    let e: unknown; try { e = JSON.parse(line); } catch { continue; }
    if (isObj(e)) ingest(e, st);
  }
  st.offset = from + last + 1;
  return st;
}

/** Libère la mémoire des fils qu'on ne regarde plus (au plus une fois par minute) : sous-agents sans lecture depuis dix minutes. */
async function prune(): Promise<void> {
  const now = Date.now();
  if (now - pruned < 60000) return;
  pruned = now;
  for (const path of [...states.keys()]) {
    const idle = path.includes('/subagents/') && now - (touched.get(path) ?? 0) > 600000;
    if (idle || !(await lstat(path).catch(() => null))) { states.delete(path); touched.delete(path); metas.delete(path); }
  }
}

// ---------- Réponses ----------

function summary(path: string, st: State): Obj {
  const i = st.cwd.indexOf('/.claude/worktrees/'), id = path.slice(path.lastIndexOf('/') + 1).replace(/\.jsonl$/, '');
  return {
    id, worktree: i >= 0 ? st.cwd.slice(i + '/.claude/worktrees/'.length) : '',
    title: st.title || (st.lastPrompt ? clip(st.lastPrompt, 80) : 'Session'),
    branch: st.branch, started: st.started, updated: st.updated, active: st.active || st.updated, live: Date.now() - st.mtime < 45000,
    // Titre écrit par Claude Code lui-même (sessions du terminal), et première demande : Studio en tire le nom affiché.
    aiTitle: st.title, firstPrompt: st.firstPrompt,
    models: [...st.models].sort(), prompts: st.prompts, lastPrompt: st.lastPrompt,
    tokens: { input: st.tokIn, output: st.tokOut, cacheRead: st.tokCacheRead, cacheWrite: st.tokCacheWrite },
    tools: Object.fromEntries(st.tools), files: st.files.slice(0, 15), lines: { add: st.added, del: st.removed },
  };
}

// Sous-agents : <session>/subagents/agent-<id>.jsonl, avec parfois agent-<id>.meta.json (type d'agent, description de la tâche).
async function subagentFiles(project: string, session: string): Promise<{ path: string; mtime: number }[]> {
  const f = await file(project, session);
  if (!f) return [];
  const dir = join(f.slice(0, -'.jsonl'.length), 'subagents');
  // Les conversations internes de Claude Code (compactage, suggestions) ne sont pas des sous-agents.
  return (await listFiles(dir, n => n.endsWith('.jsonl') && n.startsWith('agent-') && !n.startsWith('agent-acompact') && !n.startsWith('agent-aprompt_suggestion'))).sort(byRecent);
}
const agentID = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.jsonl$/, '').slice(6);

async function subSummary(path: string, st: State): Promise<Obj> {
  const id = agentID(path);
  let meta = metas.get(path);
  if (!meta) {
    const b = await readAt(path.slice(0, path.lastIndexOf('/') + 1) + `agent-${id}.meta.json`, 0, 100000);
    let j: unknown; try { j = b && b.length < 100000 ? JSON.parse(b.toString('utf8')) : null; } catch { j = null; }
    if (isObj(j)) { meta = { type: clip(str(j.agentType) ?? '', 40), title: clip((str(j.description) ?? '').trim(), 80) }; metas.set(path, meta); }
  }
  const live = Date.now() - st.mtime < 45000, last = st.actions.at(-1);
  const r: Obj = {
    id, title: meta?.title || (st.firstPrompt ? clip(st.firstPrompt, 80) : 'Sous-agent'), type: meta?.type ?? '', started: st.started, updated: st.updated,
    live, tokens: st.tokOut,
    // Détail des tokens du sous-agent (son propre journal : ceux de la session ne les comptent pas).
    tok: { input: st.tokIn, output: st.tokOut, cacheRead: st.tokCacheRead, cacheWrite: st.tokCacheWrite },
    steps: [...st.tools.values()].reduce((a, b) => a + b, 0), prompt: st.firstFull, lines: { add: st.added, del: st.removed },
    files: st.files.slice(0, 15).map(p => ({ path: p, add: st.fileLines.get(p)?.add ?? 0, del: st.fileLines.get(p)?.del ?? 0 })),
  };
  // Dernière action, et compte rendu (dernier texte) une fois le sous-agent arrêté.
  if (last) r.last = { at: last.at, kind: last.kind, text: clip(last.text, 240) };
  if (!live && st.lastText) r.report = st.lastText;
  return r;
}

/** Sous-agents d'une session, dans l'ordre où ils ont été lancés (les 60 plus récents). */
async function subagents(project: string, session: string): Promise<Obj[]> {
  const out: Obj[] = [];
  for (const f of (await subagentFiles(project, session)).slice(0, 60)) { const st = await refresh(f.path); if (st) out.push(await subSummary(f.path, st)); }
  return out.sort((a, b) => (a.started as string) < (b.started as string) ? -1 : (a.started as string) > (b.started as string) ? 1 : 0);
}

/** Sessions du dossier (les 25 plus récentes), le dernier échange d'abord. `quota` : toujours null (état propre au Mac). */
export function list(dir: string): Promise<Record<string, unknown>> {
  return serial(async () => {
    await prune();
    const fs = (await files(dir)).slice(0, 25);
    if (!fs.length) return { sessions: [], found: false };
    const sessions: Obj[] = [];
    for (const f of fs) { const st = await refresh(f.path); if (st) sessions.push(summary(f.path, st)); }
    // Dernier échange d'abord (horodatages ISO : l'ordre des chaînes est celui des dates).
    sessions.sort((a, b) => (a.active as string) < (b.active as string) ? 1 : (a.active as string) > (b.active as string) ? -1 : 0);
    return { found: true, sessions, quota: null };
  });
}

/** Fil d'une session : ses dernières actions (prompts, réponses, outils) et ses sous-agents. */
export function detail(dir: string, session: string): Promise<Record<string, unknown> | null> {
  return serial(async () => {
    await prune();
    const f = await file(dir, session), st = f && await refresh(f);
    if (!f || !st) return null;
    return { ...summary(f, st), actions: st.actions.slice(-300), subagents: await subagents(dir, session) };
  });
}

/** Fil d'un sous-agent : consigne, réponses, outils, et ses voisins dans la session. L'identifiant sert à choisir parmi les fichiers listés. */
export function subagent(dir: string, session: string, agent: string): Promise<Record<string, unknown> | null> {
  return serial(async () => {
    await prune();
    if (!AGENT_ID.test(agent)) return null;
    const f = (await subagentFiles(dir, session)).find(x => agentID(x.path) === agent), st = f && await refresh(f.path);
    if (!f || !st) return null;
    return { ...summary(f.path, st), agent: await subSummary(f.path, st), actions: st.actions.slice(-300), subagents: await subagents(dir, session) };
  });
}

/** Dossier de travail d'une session (pour la reprendre au même endroit), seulement s'il est dans le projet ou l'une de ses copies isolées. */
export function cwd(dir: string, session: string): Promise<string | null> {
  return serial(async () => {
    const f = await file(dir, session), st = f && await refresh(f);
    if (!st?.cwd) return null;
    const real = resolve(st.cwd);
    return real === dir || real.startsWith(dir + '/.claude/worktrees/') ? real : null;
  });
}
