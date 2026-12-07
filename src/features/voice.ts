// Notes vocales et dictée : l'app native transcrit la voix sur l'appareil (rien n'est envoyé en ligne) ;
// ailleurs (app web sur l'écran d'accueil de l'iPhone, navigateur), la reconnaissance vocale du navigateur prend le relais.
import * as store from '../core/store.ts';
import * as events from '../core/events.ts';
import { $, icon, toast, modal, need } from '../ui/kit.ts';
import type { AppShell } from '../types.ts';

/** Message de l'app native pendant la dictée. */
interface VoiceEvent { state: 'listening' | 'partial' | 'final' | 'error' | 'cancelled'; text?: string; message?: string }
interface Session { status(text: string, live: boolean): void; text(t: string): void; done(t: string): Promise<void>; close(): void }

let app!: AppShell;
let session: Session | null = null;
const bridge = () => window.webkit?.messageHandlers?.carnet;

/** Reconnaissance vocale du navigateur (Safari iOS : `webkitSpeechRecognition`), réduite à ce qu'on en lit. */
interface WebRec { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onstart: (() => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null }
const WebRecognition = (): (new () => WebRec) | undefined => {
  const w = window as unknown as { SpeechRecognition?: new () => WebRec; webkitSpeechRecognition?: new () => WebRec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const WEB_ERRORS: Record<string, string> = {
  'not-allowed': 'Micro refusé : autorise-le dans Réglages → Safari → Micro (ou dans les réglages du site).',
  'service-not-allowed': 'Dictée indisponible : active Siri et Dictée dans les réglages de l’iPhone.',
  'audio-capture': 'Aucun micro trouvé.',
  network: 'La dictée du navigateur a besoin du réseau.',
};
let rec: WebRec | null = null;
/** Même contrat que l'app native : chaque événement repasse par `onNative`. */
function web(action: 'start' | 'stop' | 'cancel'): void {
  if (action === 'stop') { rec?.stop(); return; }
  if (action === 'cancel') { const r = rec; rec = null; r?.abort(); return; }
  const Rec = WebRecognition(); if (!Rec) return;
  rec?.abort();
  const r = new Rec(); rec = r;
  let text = '', failed = false;
  r.lang = navigator.language || 'fr-FR'; r.continuous = true; r.interimResults = true;
  r.onstart = () => { if (rec === r) onNative({ state: 'listening' }); };
  r.onresult = e => {
    if (rec !== r) return;
    let all = ''; for (let i = 0; i < e.results.length; i++) all += e.results[i]?.[0].transcript ?? '';
    text = all.trim(); onNative({ state: 'partial', text });
  };
  r.onerror = e => {
    if (rec !== r || e.error === 'aborted' || e.error === 'no-speech') return;
    failed = true; rec = null; onNative({ state: 'error', message: WEB_ERRORS[e.error] ?? `La dictée a échoué (${e.error}).` });
  };
  // Fin (silence, « Terminer » ou coupure d'iOS) : le texte entendu vaut transcription finale.
  r.onend = () => { if (rec !== r) return; rec = null; if (!failed) onNative({ state: 'final', text }); };
  try { r.start(); } catch (err) { rec = null; onNative({ state: 'error', message: `La dictée n’a pas démarré : ${(err as Error).message}` }); }
}
const send = (action: 'start' | 'stop' | 'cancel'): void => { const b = bridge(); if (b) b.postMessage({ type: 'voice', action }); else web(action); };
/** Vrai dans l'app Studio (dictée sur l'appareil) ou dans un navigateur qui sait reconnaître la voix. */
export const available = (): boolean => !!bridge() || !!WebRecognition();
/** Où part la voix, pour le dire à l'utilisateur. */
const where = (): string => bridge() ? 'transcription sur l’appareil' : 'transcription par le navigateur';
export const init = (shell: AppShell): void => { app = shell; };

// Appelé par l'app native : { state: listening | partial | final | error | cancelled, text?, message? }
export function onNative(raw: unknown): void {
  const p = raw as VoiceEvent | null;
  if (!session || !p || typeof p.state !== 'string') return;
  if (p.state === 'listening') session.status('Je t’écoute…', true);
  else if (p.state === 'partial') session.text(p.text || '');
  else if (p.state === 'error') { session.close(); toast(p.message || 'La note vocale a échoué.'); }
  else if (p.state === 'final') void session.done(p.text || '');
  else if (p.state === 'cancelled') session.close();
}

async function save(text: string): Promise<void> {
  text = text.trim();
  if (!text) { toast('Rien n’a été entendu.'); return; }
  const d = new Date();
  const title = `Note vocale · ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  const n = await store.createNote({ title, body: `${text}\n\n#vocal`, inbox: true });
  events.emit('capture', `${title}\n\n${text}`, { noteId: n.id });
  toast('Note vocale enregistrée', { label: 'Ouvrir', run: () => app.openNote(n.id) });
}

/** Bouton micro d'une zone de saisie (voir `dictate`) ; vide sans dictée possible. */
export const micHTML = (label: string): string => available()
  ? `<button type="button" class="icon-btn vc-mic" data-vc-mic title="${label} (${where()})" aria-label="${label}" aria-pressed="false">${icon('mic')}</button>` : '';

/**
 * Dictée dans un champ : la voix s'écrit à la suite du texte déjà là, au fil de la transcription.
 * Un second clic sur le bouton termine ; quitter la page annule. `onText` suit chaque changement (brouillon) ;
 * `onDone`, s'il est donné, reçoit la main à la fin quand le champ n'est pas vide (message vocal envoyé aussitôt).
 */
export function dictate(field: HTMLTextAreaElement | HTMLInputElement, btn: HTMLElement, onText?: () => void, onDone?: () => void): void {
  if (!available()) { toast('La dictée fonctionne dans l’app Studio (iPhone ou Mac) ou dans Safari.'); return; }
  if (session) { if (btn.classList.contains('live')) { btn.classList.add('busy'); send('stop'); } return; }
  const before = field.value.trimEnd(), sep = !before ? '' : before.includes('\n') ? '\n\n' : ' ';
  const put = (t: string) => {
    if (!field.isConnected) { send('cancel'); session = null; return; }
    t = t.trim(); field.value = t ? before + sep + t : before; field.scrollTop = field.scrollHeight; onText?.();
  };
  const end = () => { session = null; btn.classList.remove('live', 'busy'); btn.setAttribute('aria-pressed', 'false'); };
  btn.classList.add('live'); btn.setAttribute('aria-pressed', 'true');
  session = {
    status: () => {},
    text: put,
    done: async t => {
      put(t); end();
      if (!t.trim()) { toast('Rien n’a été entendu.'); field.focus(); return; }
      if (onDone && field.isConnected && field.value.trim()) onDone(); else field.focus();
    },
    close: end,
  };
  send('start');
}

/** Coupe la dictée en cours en gardant le texte déjà écrit (envoi du formulaire pendant qu'on parle). */
export function cancel(): void { if (session) { send('cancel'); session.close(); } }

export function record(): void {
  if (!available()) { toast('Les notes vocales fonctionnent dans l’app Studio (iPhone ou Mac) ou dans Safari.'); return; }
  if (session) return;
  let finished = false, last = '';
  const m = modal({ cls: 'small voice', onClose: () => { if (!finished) send('cancel'); session = null; },
    html: `<div class="vc-head"><i class="vc-dot"></i><span class="vc-state">Préparation du micro…</span></div><div class="vc-text" aria-live="polite"></div>
      <p class="modal-hint">${icon('shield')} ${bridge() ? 'Transcription sur l’appareil : ta voix ne part nulle part.' : 'Transcription par le navigateur (sur Safari, le service de dictée d’Apple).'}</p>
      <div class="modal-actions"><button class="btn" data-vc-cancel>Annuler</button><button class="btn btn-primary" data-vc-stop disabled>Terminer</button></div>` });
  const stop = need<HTMLButtonElement>('[data-vc-stop]', m.node);
  session = {
    status: (t, live) => { need('.vc-state', m.node).textContent = t; $('.vc-dot', m.node)?.classList.toggle('live', live); stop.disabled = !live; },
    text: t => { last = t; const b = need('.vc-text', m.node); b.textContent = t; b.scrollTop = b.scrollHeight; },
    done: async t => { finished = true; m.close(); await save(t || last); },
    close: () => { finished = true; m.close(); },
  };
  need('[data-vc-cancel]', m.node).onclick = () => m.close();
  stop.onclick = () => { session?.status('Transcription des derniers mots…', false); send('stop'); };
  send('start');
}
