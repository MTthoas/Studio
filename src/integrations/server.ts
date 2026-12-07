// Studio servi par le service autonome d'un serveur (server/studio-server.ts) : pas d'app, pas de Mac allumé.
// Le service pose `data-server="<nom>"` sur <html> ; la page lui parle alors en HTTP, même origine, avec le cookie
// d'appairage (HttpOnly : ce code ne le voit jamais). Le serveur n'accepte que les actions d'un appareil lié
// (REMOTE_ALLOWED de link.ts).
import type { Reply } from '../core/native.ts';
import { byId } from '../features/projects/model.ts';

/** Nom du serveur qui sert cette page, ou '' si elle vient d'ailleurs (app, fichier local, GitHub Pages). */
export const host = (): string => document.documentElement.dataset.server ?? '';

export async function call(type: string, action: string, params: Record<string, unknown> = {}, timeout = 60000): Promise<Reply> {
  // Le serveur ne connaît pas les notes : la page lui dit quel dépôt GitHub porte le projet (le premier de sa pile).
  const pid = typeof params.project === 'string' ? params.project : '';
  const repo = pid ? byId(pid)?.repos[0] ?? '' : '';
  try {
    const res = await fetch('/api/rpc', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(timeout),
      headers: { 'Content-Type': 'application/json', 'X-Studio': '1' },
      body: JSON.stringify({ type, action, params: repo ? { ...params, repo } : params }),
    });
    // Appareil révoqué ou appairage expiré : retour à la page d'appairage.
    if (res.status === 401) { location.replace('/pair'); return { ok: false, message: 'Cet appareil n’est plus appairé au serveur.' }; }
    const j: unknown = await res.json();
    return j && typeof j === 'object' && typeof (j as Reply).ok === 'boolean' ? j as Reply : { ok: false, message: 'Réponse du serveur illisible.' };
  } catch {
    return { ok: false, message: 'Le serveur ne répond pas.' };
  }
}
