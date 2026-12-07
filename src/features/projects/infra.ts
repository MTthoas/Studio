// Serveur d'un projet, côté page : la connexion (clé SSH gardée par Studio ou configuration SSH du Mac), la confiance
// dans l'empreinte du serveur, et les extensions Docker et Kubernetes. Tout se fait sur le Mac (Servers.swift,
// SSHKeys.swift, ServerExtensions.swift) : la clé privée ne passe jamais par la page, seules sa clé publique et son
// empreinte y sont montrées. Depuis un appareil lié, on ne fait que lire l'état (voir REMOTE_ALLOWED dans link.ts).
import * as native from '../../core/native.ts';
import * as bridge from '../../integrations/remote.ts';
import * as model from './model.ts';
import * as registry from '../../plugins/registry.ts';
import { esc } from '../../lib/markdown.ts';
import { $, $$, icon, modal, need, rel, toast, confirmBox } from '../../ui/kit.ts';
import type { Project } from './model.ts';

export interface SshKey { id: string; name: string; type: string; fingerprint: string; public: string; created: number; projects?: string[] }
type Ext = 'docker' | 'kube';
export interface ServerConf { configured?: boolean; /** Nom donné dans Studio (Production, Préproduction…), vide : l'hôte. */ name?: string; host?: string; /** Utilisateur fixé dans Studio (vide : celui de ~/.ssh/config). */ user?: string; /** utilisateur@hôte, à afficher. */ dest?: string; path?: string; port?: number; key?: SshKey; ext?: Ext[]; hostKey?: 'unknown' | 'changed'; denied?: boolean; error?: string }

/** Extensions de serveur proposées : Kubernetes n'apparaît que si l'extension du même nom est allumée dans Réglages. */
const offered = (): Ext[] => (Object.keys(EXTS) as Ext[]).filter(e => e !== 'kube' || registry.active('kube'));

const EXTS: Record<Ext, { label: string; icon: string; hint: string }> = {
  docker: { label: 'Docker', icon: 'container', hint: 'Conteneurs, Compose, ressources, journaux ; démarrer, arrêter, redémarrer.' },
  kube: { label: 'Kubernetes', icon: 'kube', hint: 'Nœuds, déploiements et pods (kubectl, k3s ou microk8s) ; journaux, redémarrage.' },
};

// Un projet peut avoir plusieurs serveurs : `chosen[projet]` est celui affiché ("" : le premier), envoyé à chaque appel.
/** `shared` : le VPS partagé du Salon (id `vps`), vu par chaque projet avec son dossier `<racine>/<dépôt>`. */
export interface ServerItem { id: string; name: string; host: string; dest: string; path: string; shared?: boolean }
const chosen: Record<string, string> = {};
/** Choisit le serveur affiché du projet (et visé par les appels de ce module). */
export function use(p: Project, id: string): void { if (chosen[p.id] === id) return; chosen[p.id] = id; changed(); }
/** Sans choix : le premier de la liste connue (le VPS partagé quand le projet n'a pas de serveur à lui). */
export const current = (p: Project): string => chosen[p.id] ?? known[p.id]?.[0]?.id ?? '';

// Dernière liste lue pour chaque projet : la barre latérale l'affiche sous « Serveur » sans attendre l'onglet.
const known: Record<string, ServerItem[]> = {};
const asked = new Set<string>();
let listener: (() => void) | null = null;
const changed = (): void => listener?.();
/** Prévient quand la liste des serveurs d'un projet, ou celui qui est affiché, a changé. */
export function onChange(fn: () => void): void { listener = fn; }
/** Dernière liste connue des serveurs du projet (sans appel au Mac) : pour un rendu immédiat. */
export const knownServers = (pid: string): ServerItem[] => known[pid] ?? [];
/** Serveurs du projet pour la barre latérale ; la première demande les lit en arrière-plan, puis `onChange` prévient. */
export function sideServers(pid: string): { id: string; name: string; dest: string; sel: boolean }[] {
  const p = model.byId(pid);
  if (!p) return [];
  if (!asked.has(pid) && bridge.where()) { asked.add(pid); void list(p).catch(() => undefined); }
  const all = known[pid] ?? [], want = current(p), cur = all.some(s => s.id === want) ? want : all[0]?.id;
  return all.map(s => ({ id: s.id, name: s.name || s.dest || s.host, dest: s.dest, sel: s.id === cur }));
}
function remember(p: Project, servers: ServerItem[]): ServerItem[] {
  const same = JSON.stringify(known[p.id] ?? []) === JSON.stringify(servers);
  known[p.id] = servers; asked.add(p.id);
  if (!same) changed();
  return servers;
}

const call = (op: string, p: Project | null, extra: Record<string, unknown> = {}, timeout = 30000) =>
  native.call('agent', 'server', { project: p?.id ?? '', op, server: p ? current(p) : '', ...extra }, timeout);
const read = (op: string, p: Project, extra: Record<string, unknown> = {}, timeout = 45000) =>
  bridge.call('agent', 'server', { project: p.id, op, server: current(p), ...extra }, timeout);

/** Serveurs du projet. Un Mac d'avant la liste répond par l'état du premier : on en fait une liste d'un. */
export async function list(p: Project): Promise<{ ok: boolean; message?: string; servers: ServerItem[] }> {
  const r = await bridge.call('agent', 'server', { project: p.id, op: 'list' }, 15000);
  if (!r.ok) return { ok: false, message: r.message, servers: [] };
  if (Array.isArray(r.servers)) return { ok: true, servers: remember(p, r.servers as ServerItem[]) };
  return { ok: true, servers: remember(p, r.configured ? [{ id: '', name: '', host: String(r.host ?? ''), dest: String(r.dest ?? r.host ?? ''), path: String(r.path ?? '') }] : []) };
}

async function copy(text: string, what: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast(`${what} copiée`); } catch { toast('Copie impossible : sélectionne le texte'); }
}
const installCmd = (pub: string) => `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${pub.replace(/'/g, '')}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`;

// ---------- Formulaire ----------

let keys: SshKey[] = [];

function keyPanel(k: SshKey | undefined): string {
  if (!k) return `<p class="modal-hint">${icon('shield')}Studio passe par <code>/usr/bin/ssh</code> avec ta configuration (<code>~/.ssh/config</code>, agent SSH) et ne voit aucune clé.</p>`;
  return `<div class="sv-pub"><div class="sv-pub-h">${icon('key')}<strong>${esc(k.name)}</strong><span>${esc(k.type)} · <code>${esc(k.fingerprint)}</code></span></div>
    <p>À ajouter une fois sur le serveur, dans <code>~/.ssh/authorized_keys</code> de l’utilisateur SSH (par ta console d’hébergeur ou une session existante) :</p>
    <pre class="sv-cmd">${esc(installCmd(k.public))}</pre>
    <div class="sv-pub-a"><button type="button" class="btn" data-sx="copy-install" data-key="${esc(k.id)}">${icon('copy')}Copier la commande</button><button type="button" class="btn btn-ghost" data-sx="copy-pub" data-key="${esc(k.id)}">${icon('copy')}Clé publique seule</button></div></div>`;
}

type SshHost = { alias: string; hostname: string; user?: string };
/** Indication du champ Utilisateur : le `User` de l'alias choisi, sinon un exemple. */
const userHint = (hosts: SshHost[], host: string): string => { const u = hosts.find(h => h.alias === host)?.user; return u ? `${u} (d’après ~/.ssh/config)` : 'root, ubuntu, deploy…'; };

/** `adding` : un serveur de plus pour un projet qui en a déjà (le formulaire peut alors être annulé). */
function formHTML(hosts: SshHost[], cur: ServerConf | undefined, adding: boolean, sid: string): string {
  const ext = new Set(cur?.ext ?? []), key = cur?.key?.id ?? '';
  const title = cur?.configured ? `Modifier ${cur.name ? `« ${esc(cur.name)} »` : 'le serveur'}` : adding ? 'Ajouter un serveur' : 'Relie un serveur à ce projet';
  return `<form class="sv-form"><input type="hidden" name="server" value="${cur?.configured ? esc(sid) : 'new'}">${ext.has('kube') && !registry.active('kube') ? '<input type="hidden" name="keepkube">' : ''}<div class="ag-empty sv-intro">${icon('server')}<h3>${title}</h3><p>Un VPS ou une VM où tourne le projet ou ses agents (production, préproduction…). Studio s’y connecte en SSH depuis ce Mac, par clé uniquement : jamais de mot de passe. L’utilisateur choisi ici passe avant celui de <code>~/.ssh/config</code>.</p></div>
    <label class="pj-field"><span>Nom</span><input class="field" name="name" placeholder="Production, Préproduction… (facultatif : l’hôte sinon)" value="${esc(cur?.name ?? '')}" maxlength="40" autocomplete="off"></label>
    <div class="sv-row"><label class="pj-field"><span>Hôte SSH</span><input class="field" name="host" list="sv-hosts" placeholder="vps-prod ou 203.0.113.10 (adresse IP, pas le nom de l’invite)" value="${esc(cur?.host ?? '')}" required autocomplete="off" spellcheck="false"><datalist id="sv-hosts">${hosts.map(h => `<option value="${esc(h.alias)}">${esc(h.user ? `${h.user}@${h.hostname}` : h.hostname)}</option>`).join('')}</datalist></label>
      <label class="pj-field sv-user"><span>Utilisateur</span><input class="field" name="user" placeholder="${esc(userHint(hosts, cur?.host ?? ''))}" value="${esc(cur?.user ?? '')}" autocomplete="off" spellcheck="false" autocapitalize="off"></label>
      <label class="pj-field sv-port"><span>Port</span><input class="field" name="port" inputmode="numeric" placeholder="22" value="${cur?.port ? String(cur.port) : ''}" autocomplete="off"></label></div>
    <label class="pj-field"><span>Dossier du projet sur le serveur</span><input class="field" name="path" placeholder="/srv/studio ou ~/studio" value="${esc(cur?.path ?? '')}" required autocomplete="off" spellcheck="false"></label>
    <div class="pj-field"><span>Clé SSH</span><div class="sv-keyrow"><select class="field" name="key"><option value="">Ma configuration SSH (~/.ssh, agent SSH)</option>${keys.map(k => `<option value="${esc(k.id)}"${k.id === key ? ' selected' : ''}>${esc(k.name)} · ${esc(k.type)}</option>`).join('')}</select>
      <button type="button" class="btn" data-sx="key-new">${icon('plus')}Créer</button><button type="button" class="btn" data-sx="key-import">${icon('download')}Importer</button>${keys.length ? `<button type="button" class="icon-btn" data-sx="keys" title="Gérer les clés" aria-label="Gérer les clés SSH de Studio">${icon('gear')}</button>` : ''}</div>
      <div class="sv-keyinfo">${keyPanel(keys.find(k => k.id === key))}</div>
      <p class="modal-hint">${icon('lock')}Une clé gardée par Studio est chiffrée dans le trousseau de ce Mac, ne quitte jamais l’app et n’est montrée qu’au serveur (elle seule) ; macOS peut te demander d’en autoriser l’accès.</p></div>
    <div class="pj-field"><span>Extensions</span><div class="sv-exts">${offered().map(e => `<label class="sv-extopt"><input type="checkbox" name="ext" value="${e}"${ext.has(e) ? ' checked' : ''}><span class="sv-ext-ic">${icon(EXTS[e].icon)}</span><span><b>${EXTS[e].label}</b><em>${EXTS[e].hint}</em></span></label>`).join('')}</div></div>
    <p class="modal-hint">${icon('shield')}Les commandes envoyées sont fixes : état du serveur, extensions activées, et Claude Code avec les mêmes garde-fous que sur le Mac.</p>
    <div class="sv-test" aria-live="polite"></div>
    <div class="modal-actions">${cur?.configured ? `<button type="button" class="btn btn-ghost sv-forget" data-sx="forget">${icon('trash')}Retirer ce serveur</button>` : ''}${cur?.configured || adding ? '<button type="button" class="btn" data-sv="cancel">Annuler</button>' : ''}<button type="button" class="btn" data-sx="test">${icon('refresh')}Tester la connexion</button><button class="btn btn-primary">${icon('check')}Enregistrer</button></div></form>`;
}

/** Champs de connexion du formulaire ; « deploy@vps » tapé dans l'hôte, champ Utilisateur vide : chaque morceau à sa place. */
function fields(f: HTMLElement): { host: string; user: string; path: string; port: string; key: string } {
  const v = (n: string) => need<HTMLInputElement>(`[name=${n}]`, f).value.trim();
  let host = v('host'), user = v('user');
  const at = host.lastIndexOf('@');
  if (at > 0 && !user) { user = host.slice(0, at); host = host.slice(at + 1); }
  return { host, user, path: v('path'), port: v('port'), key: v('key') };
}

/** Résultat du test de connexion, sous le formulaire. */
function testHTML(r: native.Reply, d: ServerConf, vpsForm = false): string {
  if (!r.ok) return `<p class="sv-err">${icon('shield')}${esc(r.message ?? 'Test impossible.')}</p>`;
  if (!r.online) return `<p class="sv-err">${icon('shield')}Connexion impossible : ${esc(String(r.error || 'la connexion SSH a échoué.'))}</p>${offlineHTML({ ...d, dest: String(r.dest ?? d.host), hostKey: r.hostKey as ServerConf['hostKey'], denied: !!r.denied, error: String(r.error ?? '') })}`;
  const item = (ok: boolean, yes: string, no: string) => `<li class="${ok ? 'ok' : 'warn'}">${icon(ok ? 'check' : 'shield')}${ok ? yes : no}</li>`;
  return `<div class="sv-test-ok"><p>${icon('check')}<strong>Connexion réussie</strong> · ${esc(String(r.dest ?? ''))} · ${Number(r.ms) || 0} ms${r.os ? ` · ${esc(String(r.os))}` : ''}</p>
    <ul>${item(!!r.dir, `Dossier <code>${esc(d.path ?? '')}</code> trouvé`, vpsForm ? `Dossier <code>${esc(d.path ?? '')}</code> pas encore créé : Studio le créera au premier agent` : `Dossier <code>${esc(d.path ?? '')}</code> introuvable : crée-le ou corrige le chemin`)}${item(!!r.git, 'Git installé', 'Git introuvable')}${item(!!r.claude, 'Claude Code installé', vpsForm ? 'Claude Code absent : installe-le sur le VPS pour y lancer tes agents' : 'Claude Code absent (facultatif, pour lancer des agents sur le serveur)')}</ul></div>`;
}

async function test(f: HTMLFormElement, p: Project | null): Promise<void> {
  const out = need('.sv-test', f), d = fields(f);
  if (!d.host || !d.path) { out.innerHTML = `<p class="sv-err">${icon('shield')}Indique au moins l’hôte et le dossier du projet.</p>`; return; }
  const btn = need<HTMLButtonElement>('[data-sx=test]', f), label = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Test…'; out.innerHTML = '';
  const r = await call('test', p, d, 30000);
  btn.disabled = false; btn.innerHTML = label;
  if (!f.isConnected) return;
  out.innerHTML = testHTML(r, { ...d, port: Number(d.port) || undefined, key: keys.find(k => k.id === d.key) }, f.dataset.vps !== undefined);
}

async function loadKeys(): Promise<void> {
  const r = await call('keys', null, {}, 10000);
  keys = r.ok ? (r.keys as SshKey[]) ?? [] : [];
}

/** Affiche le formulaire du serveur (nouveau ou à modifier) dans `box`. */
export async function openForm(box: HTMLElement, p: Project, cur?: ServerConf, adding = false): Promise<void> {
  const [h] = await Promise.all([call('hosts', p, {}, 10000), loadKeys()]);
  if (!box.isConnected) return;
  const hosts = (h.hosts as SshHost[] | undefined) ?? [];
  box.innerHTML = formHTML(hosts, cur, adding, current(p));
  const f = need<HTMLFormElement>('.sv-form', box), sel = need<HTMLSelectElement>('[name=key]', f);
  const hostIn = need<HTMLInputElement>('[name=host]', f), userIn = need<HTMLInputElement>('[name=user]', f);
  hostIn.addEventListener('input', () => { userIn.placeholder = userHint(hosts, hostIn.value.trim()); });
  sel.addEventListener('change', () => { need('.sv-keyinfo', f).innerHTML = keyPanel(keys.find(k => k.id === sel.value)); });
}

/** Enregistre le formulaire ; vrai si le serveur est relié. */
export async function submit(f: HTMLFormElement, p: Project): Promise<boolean> {
  const v = (n: string) => need<HTMLInputElement>(`[name=${n}]`, f).value.trim();
  const ext: string[] = $$<HTMLInputElement>('[name=ext]:checked', f).map(i => i.value);
  // Extension éteinte : la case n'est pas dans le formulaire, mais le choix du serveur est gardé tel quel.
  if ($('[name=keepkube]', f)) ext.push('kube');
  const adding = v('server') === 'new';
  const r = await call('set', p, { ...fields(f), server: v('server'), name: v('name'), ext }, 10000);
  if (!r.ok) { toast(r.message ?? 'Configuration refusée.'); return false; }
  if (typeof r.server === 'string') use(p, r.server);
  toast(adding ? 'Serveur ajouté au projet' : 'Serveur enregistré');
  return true;
}

function ask(title: string, label: string, placeholder: string, ok: string, value = ''): Promise<string | null> {
  return new Promise(res => {
    let done = false;
    const m = modal({ title, cls: 'small', html: `<form class="sv-ask"><label class="pj-field"><span>${esc(label)}</span><input class="field" name="v" placeholder="${esc(placeholder)}" value="${esc(value)}" maxlength="60" required autofocus autocomplete="off"></label><div class="modal-actions"><button type="button" class="btn" data-x>Annuler</button><button class="btn btn-primary">${esc(ok)}</button></div></form>`, onClose: () => { if (!done) res(null); } });
    need('[data-x]', m.node).onclick = () => m.close();
    need('form', m.node).onsubmit = e => { e.preventDefault(); done = true; const v = need<HTMLInputElement>('[name=v]', m.node).value.trim(); m.close(); res(v || null); };
  });
}

async function refreshSelect(form: HTMLElement | null, select?: string): Promise<void> {
  await loadKeys();
  const sel = form && $<HTMLSelectElement>('[name=key]', form);
  if (!form || !sel) return;
  const keep = select ?? sel.value;
  sel.innerHTML = `<option value="">Ma configuration SSH (~/.ssh, agent SSH)</option>${keys.map(k => `<option value="${esc(k.id)}">${esc(k.name)} · ${esc(k.type)}</option>`).join('')}`;
  sel.value = keys.some(k => k.id === keep) ? keep : '';
  sel.dispatchEvent(new Event('change'));
}

function keysDialog(form: HTMLElement | null): void {
  const row = (k: SshKey) => {
    const used = (k.projects ?? []).map(id => model.byId(id)?.name ?? id);
    return `<div class="sv-krow" data-key="${esc(k.id)}">${icon('key')}<div><strong>${esc(k.name)}</strong><span>${esc(k.type)} · <code>${esc(k.fingerprint)}</code></span><em>${used.length ? `Utilisée par ${esc(used.join(', '))}` : 'Utilisée par aucun serveur'} · créée ${esc(rel(k.created))}</em></div>
      <button class="icon-btn" data-k="copy" title="Copier la clé publique" aria-label="Copier la clé publique">${icon('copy')}</button><button class="icon-btn" data-k="delete" title="Supprimer" aria-label="Supprimer la clé"${used.length ? ' disabled' : ''}>${icon('trash')}</button></div>`;
  };
  const m = modal({ title: 'Clés SSH de Studio', html: `<p class="modal-hint">${icon('lock')}Clés privées chiffrées dans le trousseau de ce Mac (« app.carnet.notes.ssh »), jamais synchronisées ni montrées. Une clé utilisée par un serveur ne peut pas être supprimée.</p><div class="sv-klist">${keys.map(row).join('') || '<p class="hm-empty">Aucune clé.</p>'}</div><div class="modal-actions"><button class="btn" data-x>Fermer</button></div>` });
  need('[data-x]', m.node).onclick = () => m.close();
  m.node.addEventListener('click', async e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-k]'), r = b?.closest<HTMLElement>('[data-key]');
    const k = keys.find(x => x.id === r?.dataset.key); if (!b || !r || !k) return;
    if (b.dataset.k === 'copy') { void copy(k.public, 'Clé publique'); return; }
    if (!await confirmBox({ title: `Supprimer la clé « ${k.name} » ?`, text: 'Elle sera effacée du trousseau. Les serveurs où sa clé publique est installée ne l’accepteront plus de ce Mac : retire-la aussi de leur authorized_keys.', ok: 'Supprimer', danger: true })) return;
    const res = await call('key-delete', null, { key: k.id }, 10000);
    if (!res.ok) { toast(res.message ?? 'Suppression impossible.'); return; }
    r.remove(); toast('Clé supprimée'); await refreshSelect(form);
  });
}

// ---------- État du serveur ----------

/** Ligne « par quelle clé » sous l'hôte. */
export const viaHTML = (st: ServerConf): string =>
  `<span class="sv-via">${st.user ? `utilisateur ${esc(st.user)} · ` : ''}${st.port ? `port ${st.port} · ` : ''}${st.key ? `${icon('key')}clé Studio « ${esc(st.key.name)} »` : 'configuration SSH du Mac'}</span>`;

/** Aide quand le serveur ne répond pas : empreinte à vérifier, clé à installer, ou rappel de la configuration. */
export function offlineHTML(st: ServerConf): string {
  if (st.hostKey === 'changed') return `<p class="modal-hint warn">${icon('shield')}L’empreinte de ce serveur ne correspond plus à celle enregistrée dans <code>~/.ssh/known_hosts</code>. Ce peut être une réinstallation… ou une interception. Studio refuse de s’y connecter : vérifie l’empreinte auprès de ton hébergeur, puis retire l’ancienne ligne (<code>ssh-keygen -R ${esc(st.host ?? '')}</code>).</p>`;
  if (st.hostKey === 'unknown') return `<div class="sv-trust"><p>${icon('shield')}Studio ne connaît pas encore l’empreinte de ce serveur. Vérifie-la (console de ton hébergeur, ou <code>ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub</code> sur le serveur) avant de lui faire confiance.</p><button class="btn btn-primary" data-sx="hostkeys">${icon('eye')}Voir l’empreinte du serveur</button></div>`;
  // Erreur fréquente : recopier le nom affiché dans l'invite du serveur (user@machine:~$), qui n'existe que sur le serveur.
  if (/Could not resolve hostname/i.test(st.error ?? '')) return `<p class="modal-hint">Ce Mac ne trouve pas l’hôte <code>${esc(st.host ?? '')}</code>. Le nom affiché dans l’invite du serveur (<code>utilisateur@machine:~$</code>) n’est connu que du serveur lui-même : mets son adresse IP (ou un alias de <code>~/.ssh/config</code>) dans <strong>Hôte SSH</strong>, et l’utilisateur dans <strong>Utilisateur</strong> (Modifier).</p>`;
  const who = st.user ? `l’utilisateur <code>${esc(st.user)}</code>` : 'l’utilisateur SSH';
  if (st.denied && st.key) return `<p class="modal-hint">Le serveur refuse la clé « ${esc(st.key.name)} » pour ${who} : installe sa clé publique pour cet utilisateur, ou change d’utilisateur (Modifier).</p>${keyPanel(st.key)}`;
  if (st.denied) return `<p class="modal-hint">Le serveur refuse tes clés pour ${who}. Vérifie que <code>ssh ${esc(st.dest ?? st.host ?? '')}</code> fonctionne dans le Terminal : sinon, la bonne clé n’est pas dans <code>~/.ssh/authorized_keys</code> de cet utilisateur, ou ce n’est pas le bon utilisateur (Modifier → Utilisateur).</p><p class="modal-hint">Ta clé a une phrase de passe ? Studio ne peut pas la taper à ta place : importe la clé dans Studio (Modifier → Importer), qui te demandera sa phrase une fois, ou charge-la dans l’agent SSH du Mac (<code>ssh-add --apple-use-keychain ~/.ssh/id_ed25519</code>).</p>`;
  if (st.key) return `<p class="modal-hint">Vérifie l’hôte, le port et que le serveur accepte SSH.</p>`;
  return `<p class="modal-hint">Vérifie que <code>ssh ${esc(st.dest ?? st.host ?? '')}</code> fonctionne dans le Terminal sans mot de passe (clé chargée dans l’agent SSH), ou choisis une clé gardée par Studio (Modifier).</p>`;
}

/** `draft` : champs d'un formulaire pas encore enregistré (empreinte vue pendant le test de connexion). */
async function trust(p: Project | null, reload: () => void, draft: Record<string, unknown> = {}): Promise<void> {
  const r = await call('hostkeys', p, draft, 30000);
  if (!r.ok) { toast(r.message ?? 'Empreinte illisible.'); return; }
  const list = (r.keys as { fingerprint: string; type: string }[]) ?? [];
  const m = modal({ title: 'Empreinte du serveur', cls: 'sv-trustm', html: `<p class="modal-text">Compare avec l’empreinte affichée par ton hébergeur ou sur le serveur. Si elle est identique, Studio l’ajoute à <code>~/.ssh/known_hosts</code> ; une empreinte qui changerait ensuite serait refusée.</p>
    <ul class="sv-fps">${list.map(k => `<li><span>${esc(k.type)}</span><code>${esc(k.fingerprint)}</code></li>`).join('')}</ul>
    <div class="modal-actions"><button class="btn" data-x>Annuler</button><button class="btn btn-primary" data-ok>${icon('check')}C’est la bonne, faire confiance</button></div>` });
  need('[data-x]', m.node).onclick = () => m.close();
  need('[data-ok]', m.node).onclick = async () => {
    m.close();
    const t = await call('trust', p, { ...draft, fingerprints: list.map(k => k.fingerprint) }, 30000);
    if (!t.ok) { toast(t.message ?? 'Impossible d’enregistrer l’empreinte.'); return; }
    toast('Empreinte enregistrée'); reload();
  };
}

// ---------- Extensions ----------

/** Emplacements des extensions activées, remplis ensuite par `loadExts`. */
export const extsHTML = (st: ServerConf): string => (st.ext ?? []).filter(e => offered().includes(e)).map(e =>
  `<section class="sv-ext" data-ext="${e}"><header class="sv-ext-h"><span class="sv-ext-ic">${icon(EXTS[e].icon)}</span><h3>${EXTS[e].label}</h3><span class="sv-ext-sub"></span><button class="icon-btn" data-sx="ext-refresh" title="Actualiser" aria-label="Actualiser ${EXTS[e].label}">${icon('refresh')}</button></header><div class="sv-ext-b"><div class="pj-skel"></div></div></section>`).join('');

export function loadExts(box: HTMLElement, p: Project): void {
  for (const sec of $$('.sv-ext', box)) void loadExt(sec, p);
}

const dot = (tone: string) => `<span class="sv-dot ${tone}"></span>`;
const actBtn = (sx: string, ic: string, label: string, data: string) => `<button class="icon-btn" data-sx="${sx}" ${data} title="${label}" aria-label="${label}">${icon(ic)}</button>`;

interface Container { id: string; name: string; image: string; state: string; status: string; ports: string; since: string; compose: string; cpu?: string; mem?: string }
function dockerHTML(r: native.Reply, local: boolean): { sub: string; body: string } {
  const cs = (r.containers as Container[]) ?? [], up = cs.filter(c => c.state === 'running').length;
  const tone = (s: string) => s === 'running' ? 'up' : s === 'restarting' || s === 'paused' ? 'amber' : s === 'exited' || s === 'dead' ? 'down' : 'idle';
  const rows = cs.map(c => {
    const d = `data-name="${esc(c.name)}"`, run = c.state === 'running';
    return `<tr>${'<td>' + dot(tone(c.state)) + '</td>'}<td><strong>${esc(c.name)}</strong>${c.compose ? `<span class="sv-chip">${esc(c.compose)}</span>` : ''}<em>${esc(c.image)}</em></td>
      <td>${esc(c.status)}</td><td class="sv-num">${c.cpu ? `${esc(c.cpu)}<em>${esc(c.mem ?? '')}</em>` : '—'}</td><td class="sv-ports">${esc(c.ports.replace(/0\.0\.0\.0:|\[::\]:/g, '')) || '—'}</td>
      <td class="sv-acts">${actBtn('ext-logs', 'list', 'Journal', d)}${local ? (run ? actBtn('ext-act', 'refresh', 'Redémarrer', `${d} data-action="restart"`) + actBtn('ext-act', 'stop', 'Arrêter', `${d} data-action="stop"`) : actBtn('ext-act', 'play', 'Démarrer', `${d} data-action="start"`)) : ''}</td></tr>`;
  }).join('');
  return {
    sub: `${r.version ? `v${esc(String(r.version))} · ` : ''}${up} en marche sur ${cs.length}`,
    body: cs.length ? `<div class="sv-tblw"><table class="sv-tbl"><thead><tr><th></th><th>Conteneur</th><th>État</th><th>Processeur · mémoire</th><th>Ports</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="hm-empty">Aucun conteneur sur ce serveur.</p>',
  };
}

interface Pod { ns: string; name: string; phase: string; ready: number; containers: number; restarts: number; reason: string; created: string }
interface Deploy { ns: string; name: string; want: number; ready: number; updated: number }
const SYSTEM_NS = /^(kube-system|kube-public|kube-node-lease|kube-flannel|cert-manager|ingress-nginx|metallb-system|longhorn-system)$/;
function kubeHTML(r: native.Reply, local: boolean): { sub: string; body: string } {
  const nodes = (r.nodes as { name: string; ready: boolean; version: string }[]) ?? [];
  const deps = (r.deployments as Deploy[]) ?? [], pods = (r.pods as Pod[]) ?? [];
  const bad = pods.filter(p => p.phase !== 'Succeeded' && (p.phase !== 'Running' || p.ready < p.containers));
  const depRow = (d: Deploy) => `<tr><td>${dot(d.ready >= d.want ? 'up' : d.ready ? 'amber' : 'down')}</td><td><strong>${esc(d.name)}</strong><em>${esc(d.ns)}</em></td><td class="sv-num">${d.ready}/${d.want}</td><td class="sv-acts">${local ? actBtn('ext-act', 'refresh', 'Redémarrer le déploiement', `data-name="${esc(d.name)}" data-ns="${esc(d.ns)}" data-action="rollout"`) : ''}</td></tr>`;
  const podRow = (p: Pod) => {
    const tone = p.phase === 'Succeeded' ? 'idle' : p.phase === 'Running' && p.ready === p.containers ? 'up' : p.phase === 'Pending' || p.phase === 'Running' ? 'amber' : 'down';
    const d = `data-name="${esc(p.name)}" data-ns="${esc(p.ns)}"`, t = Date.parse(p.created);
    return `<tr><td>${dot(tone)}</td><td><strong>${esc(p.name)}</strong><em>${esc(p.ns)}</em></td><td>${esc(p.reason || p.phase)}</td><td class="sv-num">${p.ready}/${p.containers}</td><td class="sv-num">${p.restarts ? `<span class="${p.restarts > 5 ? 'warn' : ''}">${p.restarts}</span>` : '0'}</td><td>${Number.isNaN(t) ? '' : esc(rel(t))}</td>
      <td class="sv-acts">${actBtn('ext-logs', 'list', 'Journal', d)}${local ? actBtn('ext-act', 'trash', 'Supprimer le pod (recréé par son déploiement)', `${d} data-action="delete-pod"`) : ''}</td></tr>`;
  };
  const table = (head: string, rows: string) => `<div class="sv-tblw"><table class="sv-tbl"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const podHead = '<th></th><th>Pod</th><th>État</th><th>Prêts</th><th>Redémarrages</th><th>Âge</th><th></th>';
  const mine = (ns: string) => !SYSTEM_NS.test(ns);
  const appPods = pods.filter(p => mine(p.ns)), sysPods = pods.filter(p => !mine(p.ns)), appDeps = deps.filter(d => mine(d.ns));
  const body = `<div class="sv-nodes">${nodes.map(n => `<span class="sv-node">${dot(n.ready ? 'up' : 'down')}${esc(n.name)}<em>${esc(n.version)}</em></span>`).join('')}</div>
    ${appDeps.length ? `<h4 class="sv-ext-t">Déploiements</h4>${table('<th></th><th>Déploiement</th><th>Prêts</th><th></th>', appDeps.map(depRow).join(''))}` : ''}
    <h4 class="sv-ext-t">Pods</h4>${appPods.length ? table(podHead, appPods.map(podRow).join('')) : '<p class="hm-empty">Aucun pod hors des espaces système.</p>'}
    ${sysPods.length ? `<details class="sv-sys"><summary>Espaces système · ${sysPods.length} pod${sysPods.length > 1 ? 's' : ''}</summary>${table(podHead, sysPods.map(podRow).join(''))}</details>` : ''}`;
  return { sub: `${r.context ? `${esc(String(r.context))} · ` : ''}${nodes.length} nœud${nodes.length > 1 ? 's' : ''} · ${pods.length} pods${bad.length ? ` · <span class="warn">${bad.length} à surveiller</span>` : ''}`, body };
}

async function loadExt(sec: HTMLElement, p: Project): Promise<void> {
  const ext = sec.dataset.ext as Ext, b = need('.sv-ext-b', sec), sub = need('.sv-ext-sub', sec);
  const r = await read('ext', p, { ext });
  if (!sec.isConnected) return;
  if (!r.ok) { b.innerHTML = `<p class="sv-err">${icon('shield')}${esc(r.message ?? 'Lecture impossible.')}</p>`; sub.textContent = ''; return; }
  if (!r.installed) {
    sub.textContent = 'non installé';
    b.innerHTML = ext === 'docker'
      ? '<p class="modal-hint">Docker n’est pas installé pour l’utilisateur SSH (<code>docker</code> introuvable). Sur Debian ou Ubuntu : <code>curl -fsSL https://get.docker.com | sh</code>.</p>'
      : '<p class="modal-hint">Ni <code>kubectl</code>, ni <code>k3s</code>, ni <code>microk8s</code> n’ont été trouvés pour l’utilisateur SSH. Pour un seul serveur, k3s suffit : <code>curl -sfL https://get.k3s.io | sh -</code>.</p>';
    return;
  }
  if (r.error) { sub.textContent = ''; b.innerHTML = `<p class="sv-err">${icon('shield')}${esc(String(r.error))}</p>${r.hint ? `<p class="modal-hint">Piste : <code>${esc(String(r.hint))}</code></p>` : ''}`; return; }
  const v = ext === 'docker' ? dockerHTML(r, bridge.local()) : kubeHTML(r, bridge.local());
  sub.innerHTML = v.sub; b.innerHTML = v.body;
}

const ACT_LABEL: Record<string, [string, string, boolean]> = {
  start: ['Démarrer', 'Le conteneur « {n} » va démarrer.', false],
  stop: ['Arrêter', 'Le conteneur « {n} » va s’arrêter : ce qu’il sert ne répondra plus.', true],
  restart: ['Redémarrer', 'Le conteneur « {n} » va redémarrer : coupure de quelques secondes.', true],
  rollout: ['Redémarrer', 'Les pods du déploiement « {n} » vont être remplacés un par un (rollout restart).', true],
  'delete-pod': ['Supprimer', 'Le pod « {n} » va être supprimé ; son déploiement en recréera un.', true],
};

async function logs(p: Project, ext: Ext, name: string, ns: string): Promise<void> {
  const m = modal({ title: `Journal · ${name}`, cls: 'sv-logm', html: `<pre class="st-log sv-log">Chargement…</pre><div class="modal-actions"><button class="btn" data-r>${icon('refresh')}Actualiser</button><button class="btn" data-x>Fermer</button></div>` });
  const pre = need('pre', m.node);
  const load = async () => {
    pre.textContent = 'Chargement…';
    const r = await call('ext-logs', p, { ext, name, ns }, 45000);
    pre.textContent = r.ok ? (String(r.log ?? '').trim() || 'Journal vide.') : (r.message ?? 'Lecture impossible.');
    pre.scrollTop = pre.scrollHeight;
  };
  need('[data-x]', m.node).onclick = () => m.close();
  need('[data-r]', m.node).onclick = () => void load();
  await load();
}

// ---------- Clics ----------

/** Clics de l'onglet Serveur propres à ce module (`data-sx`) ; vrai si le clic est traité. */
export async function click(t: HTMLElement, p: Project | null, reload: () => void): Promise<boolean> {
  const b = t.closest<HTMLElement>('[data-sx]'); if (!b) return false;
  const act = b.dataset.sx, form = b.closest<HTMLElement>('.sv-form');
  if (act === 'copy-install' || act === 'copy-pub') {
    if (!keys.some(x => x.id === b.dataset.key)) await loadKeys();
    const k = keys.find(x => x.id === b.dataset.key);
    if (k) void copy(act === 'copy-pub' ? k.public : installCmd(k.public), act === 'copy-pub' ? 'Clé publique' : 'Commande');
    return true;
  }
  if (act === 'key-new') {
    const name = await ask('Nouvelle clé SSH', 'Nom de la clé', 'vps-prod', 'Créer la clé', p?.name ?? 'vps');
    if (!name) return true;
    const r = await call('key-new', null, { name }, 15000);
    if (!r.ok) { toast(r.message ?? 'Création impossible.'); return true; }
    toast('Clé Ed25519 créée et rangée dans le trousseau'); await refreshSelect(form, (r.key as SshKey).id); return true;
  }
  if (act === 'key-import') {
    const name = await ask('Importer une clé SSH', 'Nom de la clé', 'vps-prod', 'Choisir le fichier…', p?.name ?? 'vps');
    if (!name) return true;
    const r = await call('key-import', null, { name }, 600000);
    if (r.cancelled) return true;
    if (!r.ok) { toast(r.message ?? 'Import impossible.'); return true; }
    toast(r.existing ? 'Cette clé était déjà dans Studio' : 'Clé importée et chiffrée dans le trousseau'); await refreshSelect(form, (r.key as SshKey).id); return true;
  }
  if (act === 'keys') { await loadKeys(); keysDialog(form); return true; }
  if (act === 'test' && form) { await test(form as HTMLFormElement, p); return true; }
  // Pendant le test : l'empreinte est celle du serveur saisi, et la confiance relance le test plutôt que la page.
  if (act === 'hostkeys') { if (form) await trust(p, () => void test(form as HTMLFormElement, p), fields(form)); else await trust(p, reload); return true; }
  if (act === 'forget' && form?.dataset.vps !== undefined) { await forgetVps(); return true; }
  if (act === 'forget' && p && current(p) === VPS_ID) { toast('Le VPS partagé se règle depuis la page Agents (bouton VPS).'); return true; }
  if (act === 'forget' && p) {
    const name = need<HTMLInputElement>('[name=name]', form ?? document).value.trim() || need<HTMLInputElement>('[name=host]', form ?? document).value.trim();
    if (!await confirmBox({ title: `Retirer le serveur « ${name} » ?`, text: 'Studio oublie sa connexion pour ce projet. Rien n’est touché sur le serveur, et la clé SSH reste dans le trousseau.', ok: 'Retirer', danger: true })) return true;
    const r = await call('forget', p, {}, 10000);
    if (!r.ok) { toast(r.message ?? 'Impossible de retirer le serveur.'); return true; }
    use(p, ''); toast('Serveur retiré'); reload(); return true;
  }
  const sec = b.closest<HTMLElement>('.sv-ext'), ext = sec?.dataset.ext as Ext | undefined;
  if (!sec || !ext || !p) return true;
  if (act === 'ext-refresh') { need('.sv-ext-b', sec).innerHTML = '<div class="pj-skel"></div>'; void loadExt(sec, p); return true; }
  const name = b.dataset.name ?? '', ns = b.dataset.ns ?? '';
  if (act === 'ext-logs') { if (!bridge.local()) { toast('Les journaux se lisent depuis le Mac.'); return true; } await logs(p, ext, name, ns); return true; }
  if (act === 'ext-act') {
    const a = b.dataset.action ?? '', l = ACT_LABEL[a]; if (!l) return true;
    if (!await confirmBox({ title: `${l[0]} ${name} ?`, text: l[1].replace('{n}', name), ok: l[0], danger: l[2] })) return true;
    b.setAttribute('disabled', '');
    const r = await call('ext-act', p, { ext, action: a, name, ns }, 70000);
    if (!r.ok) { toast(r.message ?? 'L’action a échoué.'); b.removeAttribute('disabled'); return true; }
    toast(`${l[0]} : ${name}`); void loadExt(sec, p);
  }
  return true;
}

// ---------- VPS partagé (Salon) ----------
// Un seul VPS pour tous les projets (Servers.swift, « VPS partagé ») : chaque projet le voit comme son serveur `vps`,
// dossier `<racine>/<dépôt>` cloné au premier agent. « Agents sur le VPS par défaut » fait de lui le choix
// « Où travailler » de tout projet qui n'en a pas retenu d'autre (lu par `machineOptions` de sessions.ts).

export const VPS_ID = 'vps';
const VPS_DEFAULT = 'studio.vps.default';
export type VpsState = ServerConf & { configured: boolean };
let vpsState: VpsState | null = null;
const vpsListeners = new Set<() => void>();
/** Dernier état connu du VPS partagé (null : pas encore lu). */
export const vps = (): VpsState | null => vpsState;
export function onVps(fn: () => void): () => void { vpsListeners.add(fn); return () => vpsListeners.delete(fn); }
export function vpsDefault(): boolean { try { return localStorage.getItem(VPS_DEFAULT) === '1'; } catch { return false; } }
function setVpsDefault(on: boolean): void {
  try {
    if (on) { localStorage.setItem(VPS_DEFAULT, '1'); localStorage.removeItem('studio.cc.machine'); } // les choix « Sur le Mac » retenus cèdent la place
    else localStorage.removeItem(VPS_DEFAULT);
  } catch { /* stockage refusé : réglage non retenu */ }
}
/** Relit le VPS partagé sur le Mac, puis les serveurs des projets déjà lus (le VPS y apparaît ou disparaît). */
export async function loadVps(): Promise<VpsState | null> {
  if (!bridge.local()) return null;
  const r = await call('vps-get', null, {}, 10000).catch(() => null);
  vpsState = r?.ok ? { ...(r as unknown as ServerConf), configured: !!r.configured } : null;
  vpsListeners.forEach(f => f());
  return vpsState;
}
async function vpsChanged(): Promise<void> {
  await loadVps();
  await Promise.all(Object.keys(known).map(pid => { const p = model.byId(pid); return p ? list(p).catch(() => undefined) : undefined; }));
  changed();
}

function vpsFormHTML(hosts: SshHost[], cur: VpsState | null): string {
  const key = cur?.key?.id ?? '', on = cur?.configured;
  return `<form class="sv-form sv-vps" data-vps><div class="ag-empty sv-intro">${icon('server')}<h3>${on ? 'Ton VPS' : 'Relie ton VPS'}</h3><p>Un seul serveur pour tous tes projets : tes agents y travaillent au lieu de ce Mac, chacun dans une copie isolée du dépôt. Studio s’y connecte en SSH, par clé uniquement. Chaque projet y a son dossier, cloné au premier agent.</p></div>
    <div class="sv-row"><label class="pj-field"><span>Hôte SSH</span><input class="field" name="host" list="sv-hosts" placeholder="203.0.113.10 ou un alias de ~/.ssh/config" value="${esc(cur?.host ?? '')}" required autocomplete="off" spellcheck="false" autofocus><datalist id="sv-hosts">${hosts.map(h => `<option value="${esc(h.alias)}">${esc(h.user ? `${h.user}@${h.hostname}` : h.hostname)}</option>`).join('')}</datalist></label>
      <label class="pj-field sv-user"><span>Utilisateur</span><input class="field" name="user" placeholder="${esc(userHint(hosts, cur?.host ?? ''))}" value="${esc(cur?.user ?? '')}" autocomplete="off" spellcheck="false" autocapitalize="off"></label>
      <label class="pj-field sv-port"><span>Port</span><input class="field" name="port" inputmode="numeric" placeholder="22" value="${cur?.port ? String(cur.port) : ''}" autocomplete="off"></label></div>
    <label class="pj-field"><span>Dossier des projets sur le VPS</span><input class="field" name="path" placeholder="~/studio" value="${esc(cur?.path ?? '~/studio')}" required autocomplete="off" spellcheck="false"></label>
    <div class="pj-field"><span>Clé SSH</span><div class="sv-keyrow"><select class="field" name="key"><option value="">Ma configuration SSH (~/.ssh, agent SSH)</option>${keys.map(k => `<option value="${esc(k.id)}"${k.id === key ? ' selected' : ''}>${esc(k.name)} · ${esc(k.type)}</option>`).join('')}</select>
      <button type="button" class="btn" data-sx="key-new">${icon('plus')}Créer</button><button type="button" class="btn" data-sx="key-import">${icon('download')}Importer</button>${keys.length ? `<button type="button" class="icon-btn" data-sx="keys" title="Gérer les clés" aria-label="Gérer les clés SSH de Studio">${icon('gear')}</button>` : ''}</div>
      <div class="sv-keyinfo">${keyPanel(keys.find(k => k.id === key))}</div></div>
    <label class="ag-check sv-vps-def"><input type="checkbox" name="default"${!on || vpsDefault() ? ' checked' : ''}>Lancer mes agents sur le VPS par défaut, dans tous les projets</label>
    <p class="modal-hint">${icon('shield')}Sur le VPS il faut Git et Claude Code connecté (<code>npm i -g @anthropic-ai/claude-code</code> puis <code>claude</code> une fois), et l’accès à tes dépôts (<code>gh auth login</code> ou une clé de déploiement).</p>
    <div class="sv-test" aria-live="polite"></div>
    <div class="modal-actions">${on ? `<button type="button" class="btn btn-ghost sv-forget" data-sx="forget">${icon('trash')}Oublier ce VPS</button>` : ''}<button type="button" class="btn" data-sv="cancel">Annuler</button><button type="button" class="btn" data-sx="test">${icon('refresh')}Tester la connexion</button><button class="btn btn-primary">${icon('check')}Enregistrer</button></div></form>`;
}

let vpsModal: { close: () => void } | null = null;
async function forgetVps(): Promise<void> {
  if (!await confirmBox({ title: 'Oublier ce VPS ?', text: 'Studio oublie sa connexion : les agents repassent sur ce Mac. Rien n’est touché sur le VPS (dossiers, copies), et la clé SSH reste dans le trousseau.', ok: 'Oublier', danger: true })) return;
  const r = await call('vps-forget', null, {}, 10000);
  if (!r.ok) { toast(r.message ?? 'Impossible d’oublier le VPS.'); return; }
  setVpsDefault(false); vpsModal?.close(); toast('VPS oublié'); await vpsChanged();
}

/** Fenêtre de réglage du VPS partagé (bouton VPS du Salon). */
export async function openVps(): Promise<void> {
  if (!bridge.local()) { toast('Le VPS se relie depuis le Mac.'); return; }
  const [h, cur] = await Promise.all([call('hosts', null, {}, 10000), loadVps(), loadKeys()]).then(([a, b]) => [a, b] as const);
  const hosts = (h.hosts as SshHost[] | undefined) ?? [];
  const m = modal({ title: 'VPS', cls: 'sv-vpsm', html: vpsFormHTML(hosts, cur), onClose: () => { vpsModal = null; } });
  vpsModal = m;
  const f = need<HTMLFormElement>('.sv-form', m.node), sel = need<HTMLSelectElement>('[name=key]', f);
  const hostIn = need<HTMLInputElement>('[name=host]', f), userIn = need<HTMLInputElement>('[name=user]', f);
  hostIn.addEventListener('input', () => { userIn.placeholder = userHint(hosts, hostIn.value.trim()); });
  sel.addEventListener('change', () => { need('.sv-keyinfo', f).innerHTML = keyPanel(keys.find(k => k.id === sel.value)); });
  f.addEventListener('click', e => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-sv=cancel]')) { m.close(); return; }
    if (t.closest('[data-sx]')) { e.preventDefault(); void click(t, null, () => void test(f, null)); }
  });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const d = fields(f);
    if (!d.host || !d.path) { need('.sv-test', f).innerHTML = `<p class="sv-err">${icon('shield')}Indique au moins l’hôte et le dossier des projets.</p>`; return; }
    const r = await call('vps-set', null, d, 10000);
    if (!r.ok) { toast(r.message ?? 'Configuration refusée.'); return; }
    setVpsDefault(need<HTMLInputElement>('[name=default]', f).checked);
    m.close(); toast('VPS relié : tes projets le proposent dans « Où travailler »'); await vpsChanged();
  });
}
