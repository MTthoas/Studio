// Le portier : un message envoyé pendant que l'agent travaille attend la fin de son tour dans la file de l'app Mac.
// Le portier le fait lire tout de suite par un modèle léger, qui décide qui doit l'apprendre (le chef, ou un sous-agent
// précis) ; la note est écrite au tableau d'équipe (`utilisateur.md`, action de pont `agent board`), que l'agent et ses
// sous-agents relisent à chaque étape. Le message reste dans la file : Claude le relit aussi en fin de tour.
// Vie privée : le modèle ne reçoit que le texte du message et les noms de l'équipe. Session scellée (notes liées
// chiffrées), copie absente ou mode Analyser : rien n'est envoyé ni écrit (kind « fin »).
// Chargés à la demande : le classement sans IA (fallback, mention) reste testable sous Node, sans DOM.
const aiMod = () => import('../../integrations/ai.ts'), bridgeMod = () => import('../../integrations/remote.ts');

export type Kind = 'cap' | 'consigne' | 'question' | 'fin';
export interface Routed { id: string; to: string; kind: Kind; summary: string; at: string }
export interface RouteIn { project: string; worktree: string; session: string; queuedId: string; text: string; team: string[]; /** Message avec notes liées scellées : jamais lu par un modèle ni copié au tableau. */ sealed?: boolean }

const MAX = 30;
const memory = new Map<string, Routed[]>();
const clock = (): string => new Date().toISOString();

export const routedFor = (session: string): Routed[] => [...(memory.get(session) ?? [])];
export const latest = (session: string): Routed | null => memory.get(session)?.at(-1) ?? null;

function keep(session: string, r: Routed): Routed {
  const list = (memory.get(session) ?? []).filter(x => x.id !== r.id);
  list.push(r);
  memory.set(session, list.slice(-MAX));
  return r;
}

/** Sous-agent nommé par « @nom » dans le texte, s'il est dans l'équipe (casse ignorée), sinon ''. */
export function mention(text: string, team: string[]): string {
  for (const m of text.matchAll(/(?:^|[^\w@-])@([a-z0-9][a-z0-9-]*)/gi)) {
    const hit = team.find(n => n.toLowerCase() === m[1]!.toLowerCase());
    if (hit) return hit;
  }
  return '';
}

const brief = (t: string): string => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > 90 ? s.slice(0, 89) + '…' : s; };

/** Classement sans IA : une @mention connue vise ce sous-agent ; sinon changement de cap pour le chef. */
export function fallback(text: string, team: string[]): { kind: Kind; to: string; summary: string } {
  const to = mention(text, team);
  return to ? { kind: 'consigne', to, summary: brief(text) } : { kind: 'cap', to: 'principal', summary: brief(text) };
}

const SYSTEM = `Tu es le portier d'une équipe d'agents de code. L'utilisateur vient d'écrire un message pendant que l'équipe travaille. Classe-le.
Réponds par un seul objet JSON : {"kind":"cap|consigne|question|fin","to":"","summary":""}.
- cap : change la direction du travail ou ajoute une exigence, pour l'agent principal (chef) ; to = "principal".
- consigne : vise un sous-agent précis de l'équipe ; to = son nom exact, pris dans la liste fournie.
- question : simple question, à transmettre au chef qui répond à sa prochaine étape ; to = "principal".
- fin : remerciement, remarque sans urgence, suite à traiter une fois le travail fini ; to = "".
summary : une ligne, 12 mots au plus, dans la langue du message.`;

async function classify(text: string, team: string[]): Promise<{ kind: Kind; to: string; summary: string }> {
  const quick = mention(text, team);
  if (quick) return { kind: 'consigne', to: quick, summary: brief(text) };
  try {
    const ai = await aiMod();
    if (!ai.ready()) return fallback(text, team);
    const out = await ai.complete(SYSTEM, `Équipe : ${team.length ? team.join(', ') : '(aucun sous-agent)'}\nMessage :\n${text.slice(0, 2000)}`, { light: true });
    const o = ai.jsonIn<{ kind?: string; to?: string; summary?: string }>(out);
    const kind = o?.kind;
    if (kind !== 'cap' && kind !== 'consigne' && kind !== 'question' && kind !== 'fin') return fallback(text, team);
    const summary = brief(typeof o?.summary === 'string' && o.summary.trim() ? o.summary : text);
    if (kind === 'fin') return { kind, to: '', summary };
    if (kind === 'consigne') {
      const to = team.find(n => n.toLowerCase() === String(o?.to ?? '').toLowerCase());
      return to ? { kind, to, summary } : { kind: 'cap', to: 'principal', summary };
    }
    return { kind, to: 'principal', summary };
  } catch { return fallback(text, team); }
}

/** Destinataire au tableau : minuscules sans accents, [a-z0-9-] (le pont refuse le reste et écrit « tous »). */
export const slug = (n: string): string => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'tous';

/** Fait lire le message en attente, l'écrit au tableau si besoin, le mémorise. Ne lève jamais ; null si rien à dire. */
export async function route(p: RouteIn): Promise<Routed | null> {
  const text = p.text.trim();
  if (!text) return null;
  const id = p.queuedId || `q-${Date.now()}`;
  const end = (summary: string): Routed => keep(p.session, { id, to: '', kind: 'fin', summary, at: clock() });
  // Pas de tableau (copie absente, mode Analyser, serveur) ou notes scellées : le message attend la fin du tour.
  if (p.sealed || !p.worktree) return end(p.sealed ? '' : brief(text));
  const c = await classify(text, p.team);
  if (c.kind === 'fin') return end(c.summary);
  const note = `Portier : ${c.summary} (copie du message en file d'attente, relu aussi en fin de tour : ne le traite pas deux fois)\n${text.slice(0, 3800)}`;
  try {
    const r = await (await bridgeMod()).call('agent', 'board', { project: p.project, worktree: p.worktree, note, to: slug(c.to) }, 10000);
    if (!r.ok) return end(c.summary);
  } catch { return end(c.summary); }
  return keep(p.session, { id, to: c.to, kind: c.kind, summary: c.summary, at: clock() });
}

// ---------- Messages forcés ----------
// « Forcer » (Salon, ⇧⌘↵ ; « Intervenir » ailleurs) : le tour en cours est coupé (`interrupt`, Agents.swift) et Moka
// reprend aussitôt avec ce message. Le portier le classe d'abord et l'emballe d'une consigne de reprise adaptée
// (cap, question, consigne pour un sous-agent, remarque) ; le texte de l'utilisateur reste tel quel, sous l'en-tête.
// Notes scellées : classement sans IA (mention seule), rien ne part vers un modèle.

/** Nature du message, pour l'interface. */
export const LABEL: Record<Kind, string> = { cap: 'changement de cap', consigne: 'consigne', question: 'question', fin: 'remarque' };

/** Bloc du portier : `<portier id="f-…">` consignes `</portier>` message `</portier-message>`. Le Mac (Sessions.swift)
 *  le cherche par ces marqueurs dans le journal, où Claude Code le consigne en contexte de hook, pas en demande. */
const OPEN = '<portier', CLOSE = '</portier>', END = '</portier-message>';
/** Préambule ajouté par le Mac à une reprise après interruption (Agents.swift, `cut`) : anciens messages forcés. */
const CUT = "L'utilisateur a interrompu ton tour en cours pour intervenir.";

// Le message arrive pendant le tour, sans le couper (hook d'AgentGuard) : l'agent finit proprement le geste en cours.
const how: Record<Kind, (to: string) => string> = {
  cap: () => "Changement de cap : il prime sur ce que tu faisais. Termine proprement le geste en cours (pas de fichier à moitié écrit), abandonne ce qui ne va plus dans ce sens, préviens au tableau d'équipe les sous-agents concernés, puis continue dans la nouvelle direction.",
  consigne: to => `Consigne pour le sous-agent « ${to} » : si c'est toi, applique-la dès maintenant ; sinon transmets-la-lui (tableau d'équipe, ou dans sa prochaine consigne) et poursuis ton travail.`,
  question: () => "Simple question : réponds-y en une ou deux phrases dans ton prochain message, sans t'arrêter ni rien changer d'autre à ton travail.",
  fin: () => "Remarque sans urgence : tiens-en compte pour la suite et ton compte rendu, sans interrompre ce que tu fais.",
};

/** Bloc du portier pour un message forcé (pur, testable). */
export function frame(text: string, c: { kind: Kind; to: string; summary: string }, id = `f-${Date.now().toString(36)}`): string {
  return `${OPEN} id="${id}">\nMessage de l'utilisateur, remis par le portier pendant ton tour, sans l'interrompre. En bref : ${c.summary}\n${how[c.kind](c.to)}\n${CLOSE}\n\n${text}\n${END}`;
}

/** Classe et emballe un message forcé ; ne lève jamais (sans IA : classement par mention). `target` : sous-agent visé, qui peut le lire lui-même. */
export async function force(p: { session: string; text: string; team: string[]; sealed?: boolean }): Promise<{ prompt: string; routed: Routed; target: string }> {
  const text = p.text.trim();
  const c = p.sealed ? fallback(text, p.team) : await classify(text, p.team);
  const id = `f-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const routed = keep(p.session, { id, to: c.kind === 'fin' ? '' : c.to, kind: c.kind, summary: c.summary, at: clock() });
  return { prompt: frame(text, c, id), routed, target: c.kind === 'consigne' ? c.to : '' };
}

/** Texte tel que l'utilisateur l'a écrit : sans le préambule d'interruption du Mac ni le bloc du portier. */
export function unwrap(t: string): { text: string; forced: boolean } {
  let s = t, forced = false;
  if (s.startsWith(CUT)) { const i = s.indexOf('\n\n'); if (i > 0) { s = s.slice(i + 2); forced = true; } }
  if (s.startsWith(OPEN + '>') || s.startsWith(OPEN + ' id="')) {
    const j = s.indexOf(CLOSE);
    if (j > 0) { s = s.slice(j + CLOSE.length).replace(/^\s+/, ''); forced = true; }
  }
  if (forced && s.endsWith(END)) s = s.slice(0, -END.length).replace(/\s+$/, '');
  return { text: s, forced };
}
