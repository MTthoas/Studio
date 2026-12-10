// Images collées ou déposées dans une note : réduites, puis gardées en `data:` dans le Markdown de la note
// (rendu : `pastedImg`, masquées aux IA par `hideImages`, tous deux dans lib/markdown.ts).

/** Largeur et pixels au plus ; en dessous de KEEP octets, une image déjà au bon format est gardée telle quelle. */
const MAX_W = 1800, MAX_PX = 8e6, KEEP = 400_000, MAX_URL = 3_000_000;
const KEPT = /^image\/(png|jpeg|gif|webp)$/;

export interface Pasted { alt: string; src: string }

/**
 * Fichiers image d'un presse-papiers ou d'un glisser. Au collage, seulement si l'image est le contenu (capture, fichier,
 * « Copier l'image ») : un tableur ou un traitement de texte joint aussi une image de rendu à son texte, qui doit gagner.
 */
export function imageFiles(dt: DataTransfer | null, paste = false): File[] {
  if (!dt) return [];
  let files = [...dt.files].filter(f => f.type.startsWith('image/'));
  if (!files.length) files = [...dt.items].filter(i => i.kind === 'file' && i.type.startsWith('image/')).flatMap(i => i.getAsFile() ?? []);
  if (!files.length || !paste) return files;
  const text = dt.getData('text/plain').trim(), html = dt.getData('text/html');
  const onlyImg = !html.replace(/<meta[^>]*>|<img\b[^>]*>|<\/?(?:html|head|body)\b[^>]*>|<!--[\s\S]*?-->|\s/gi, '');
  return !text || onlyImg ? files : [];
}

const load = (f: Blob): Promise<HTMLImageElement> => new Promise((res, rej) => {
  const u = URL.createObjectURL(f), im = new Image();
  im.onload = () => { URL.revokeObjectURL(u); res(im); };
  im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Image illisible')); };
  im.src = u;
});
const asDataUrl = (f: Blob): Promise<string> => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error ?? new Error('Lecture impossible')); r.readAsDataURL(f);
});

/** Image prête pour la note, ou null si illisible ou trop lourde même réduite. Légende : le nom du fichier, sauf « image ». */
export async function readImage(f: File): Promise<Pasted | null> {
  const name = f.name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[[\]\n\r]+/g, ' ').trim();
  const alt = /^(image|clipboard|pasted)?$/i.test(name) ? '' : name;
  const im = await load(f), w = im.naturalWidth, h = im.naturalHeight;
  if (!w || !h) return null;
  const k = Math.min(1, MAX_W / w, Math.sqrt(MAX_PX / (w * h)));
  const orig = k === 1 && KEPT.test(f.type) ? await asDataUrl(f) : null;
  if (orig && (f.size <= KEEP || f.type === 'image/gif')) return orig.length <= MAX_URL ? { alt, src: orig } : null;
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d'); if (!g) return null;
  g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
  let src = c.toDataURL('image/webp', 0.86);
  if (!src.startsWith('data:image/webp')) {
    // Pas d'encodeur WebP (Safari) : JPEG, sur fond blanc pour les zones transparentes.
    g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    src = c.toDataURL('image/jpeg', 0.86);
  }
  if (orig && orig.length < src.length) src = orig;
  return src.length <= MAX_URL ? { alt, src } : null;
}
