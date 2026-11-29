// « Demander à l'IA » sur une sélection : dès qu'on sélectionne du texte dans une note, un petit champ apparaît
// sous la sélection. On y écrit une consigne (ou on choisit une suggestion), l'IA répond, et l'on peut remplacer
// la sélection, insérer la réponse dessous, la copier ou continuer l'échange dans le panneau IA.
// La demande part par `hooks.run` (features/noteai.ts `quick`) : même contexte que le panneau (note, notes du projet).

/** Ce que la bulle attend de l'éditeur de la note (l'éditeur en blocs de features/notes/editor.ts le fournit). */
export interface SelHost {
  /** Élément racine de l'éditeur : son parent (positionné) accueille la bulle. */
  el: HTMLElement;
  readOnly(): boolean;
  hasFocus(): boolean;
  /** Sélection en texte « à plat » (blocs séparés par un saut de ligne). */
  selection(): { s: number; e: number; text: string } | null;
  value(): string;
  /** Copie de la sélection du document, pour retrouver sa position à l'écran (null dans un bloc de code). */
  range(): Range | null;
  setSelection(s: number, e: number): void;
  focus(): void;
  replace(s: number, e: number, text: string): void;
  insertAfter(pos: number, md: string): void;
  replaceAll(md: string): void;
  appendEnd(md: string): void;
}

export interface SelAskHooks {
  /** La note peut-elle partir vers l'IA ? (#privé, chiffrée verrouillée : la bulle ne s'affiche pas) */
  enabled: () => boolean;
  /** Notes fermées à l'IA (interrupteur général) : la bulle propose de les autoriser au lieu d'envoyer. */
  locked?: () => boolean;
  unlock?: () => void;
  run: (sel: { s: number; e: number; text: string }, prompt: string) => Promise<string>;
  /** Reprendre l'échange dans le panneau IA de la note. */
  more: (sel: { s: number; e: number; text: string }, prompt: string, answer: string) => void;
  /** Faux : la bulle ne s'ouvre plus d'elle-même sur une sélection, seulement par `open()` (bouton IA de la barre de mise en forme). */
  auto?: boolean;
}

const MIN = 3; // en dessous, ce n'est pas un passage
const QUICK: [string, string][] = [
  ['Reformuler', 'Reformule ce passage pour qu’il soit plus clair, sans changer le sens.'],
  ['Corriger', 'Corrige l’orthographe, la grammaire et la ponctuation, sans rien changer d’autre.'],
  ['Résumer', 'Résume ce passage en quelques lignes.'],
  ['Développer', 'Développe ce passage avec plus de détails.'],
  ['Traduire', 'Traduis ce passage en anglais (ou en français s’il est déjà en anglais).'],
];

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const SPARK = '<svg class="sa-ic" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 2l1.2 3.3 3.3 1.2-3.3 1.2L7 11 5.8 7.7 2.5 6.5l3.3-1.2zM12.5 10l.5 1.5 1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5z"/></svg>';

export function attach(field: SelHost, hooks: SelAskHooks): { open(): void } {
  const host = field.el.parentElement;
  if (!host) return { open() {} };
  const box = document.createElement('div');
  box.className = 'selask'; box.hidden = true;
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Demander à l’IA');
  host.append(box);

  let range = { s: 0, e: 0 }, text = '', open = false, busy = false, token = 0, answer = '', frame = 0;
  // Position de la sélection à l'écran : un Range gardé tant que la bulle est ouverte, sinon le dernier rectangle connu.
  let dom: Range | null = null, last = { x: 0, top: 0, bottom: 0, x2: 0, top2: 0, bottom2: 0 };
  const input = () => box.querySelector<HTMLInputElement>('.sa-in');

  function close() { token++; open = busy = false; answer = ''; box.hidden = true; box.innerHTML = ''; box.classList.remove('wide'); dom = null; }

  /** Rectangles du début et de la fin de la sélection, en pixels de la fenêtre. */
  function rects() {
    const r = dom?.getClientRects();
    if (r && r.length) {
      const a = r[0], z = r[r.length - 1];
      last = { x: a.left, top: a.top, bottom: a.bottom, x2: z.right, top2: z.top, bottom2: z.bottom };
    }
    return last;
  }

  function place() {
    if (!open) return;
    const k = rects(), hr = host!.getBoundingClientRect(), st = host!.scrollTop;
    const inView = k.bottom2 > hr.top && k.top2 < hr.bottom;
    if (!inView && !busy && !answer) { close(); return; } // sélection sortie de la zone visible
    const w = box.offsetWidth, h = box.offsetHeight, maxX = host!.clientWidth - w - 8;
    const x = Math.max(8, Math.min(k.x2 - hr.left - 24, maxX));
    // Sous la sélection, ou au-dessus s'il n'y a pas la place en bas ; en pixels du contenu défilant du parent.
    const below = k.bottom2 - hr.top + 6, above = k.top - hr.top - h - 6;
    const y = below + h > host!.clientHeight - 4 && above > 4 ? above : Math.max(4, Math.min(below, host!.clientHeight - h - 4));
    box.style.transform = `translate(${Math.round(x)}px,${Math.round(y + st)}px)`;
  }

  function show() {
    open = true; box.hidden = false; box.classList.remove('wide');
    if (hooks.locked?.()) {
      box.innerHTML = `<div class="sa-lock">${SPARK}<span>L’IA ne lit pas tes notes pour l’instant.</span><button type="button" class="primary" data-a="unlock">Autoriser</button></div>`;
      place(); return;
    }
    box.innerHTML = `<form class="sa-row">${SPARK}<input class="sa-in" type="text" placeholder="Demander à l’IA…" aria-label="Consigne pour l’IA à propos de la sélection" autocomplete="off" spellcheck="false" enterkeyhint="send"><button class="sa-go" type="submit" title="Envoyer (↵)" aria-label="Envoyer">↵</button></form>`
      + `<div class="sa-quick">${QUICK.map(([l], i) => `<button type="button" data-q="${i}">${l}</button>`).join('')}</div>`;
    place();
  }

  function grab(sel: { s: number; e: number; text: string }) {
    range = { s: sel.s, e: sel.e }; text = sel.text;
    dom = field.range();
    if (!dom) { const a = document.activeElement?.getBoundingClientRect(); if (a) last = { x: a.left, top: a.top, bottom: a.top + 20, x2: a.left + 40, top2: a.top, bottom2: a.top + 20 }; }
  }

  function sync() {
    frame = 0;
    if (busy || answer || (open && document.activeElement === input())) return; // on est en train de s'en servir
    if (hooks.auto === false && !open) return;
    const sel = field.selection();
    if (field.readOnly() || !hooks.enabled() || !field.hasFocus() || !sel || sel.e - sel.s < MIN || !sel.text.trim()) { if (open) close(); return; }
    const same = open && range.s === sel.s && range.e === sel.e;
    grab(sel);
    if (!same) { if (open) place(); else show(); }
  }
  const soon = () => { if (!frame) frame = requestAnimationFrame(sync); };

  const changed = () => field.value().slice(range.s, range.e) !== text;

  async function ask(instruction: string) {
    instruction = instruction.trim();
    if (!instruction || busy) return;
    if (changed()) { showError('Le texte a changé depuis la sélection : sélectionne-le de nouveau.'); return; }
    const my = ++token; busy = true; answer = '';
    box.classList.add('wide');
    box.innerHTML = `<div class="sa-q">${SPARK}<span>${esc(instruction)}</span></div><div class="sa-wait"><i></i><i></i><i></i><span>L’IA réfléchit…</span></div><div class="sa-actions"><button type="button" data-a="close">Annuler</button></div>`;
    place();
    try {
      const out = await hooks.run({ s: range.s, e: range.e, text }, instruction);
      if (my !== token) return;
      busy = false; answer = out.trim();
      if (!answer) { showError('L’IA n’a rien répondu.', instruction); return; }
      showAnswer(instruction);
    } catch (e) {
      if (my !== token) return;
      busy = false; showError(e instanceof Error ? e.message : String(e), instruction);
    }
  }

  function showAnswer(instruction: string) {
    box.innerHTML = `<div class="sa-q">${SPARK}<span>${esc(instruction)}</span></div><div class="sa-ans" tabindex="0">${esc(answer)}</div>`
      + `<div class="sa-actions"><button type="button" class="primary" data-a="replace">Remplacer</button><button type="button" data-a="after">Insérer dessous</button><button type="button" data-a="copy">Copier</button><span class="sa-sp"></span><button type="button" data-a="again" data-i="${esc(instruction)}" title="Relancer la même consigne">Relancer</button><button type="button" data-a="more" data-i="${esc(instruction)}" title="Continuer l’échange dans le panneau IA">Continuer…</button><button type="button" data-a="close" title="Fermer (Échap)">✕</button></div>`;
    place();
    box.querySelector<HTMLElement>('[data-a="replace"]')?.focus();
  }
  function showError(msg: string, instruction = '') {
    answer = ''; box.classList.add('wide');
    box.innerHTML = `<div class="sa-err">${esc(msg)}</div><div class="sa-actions">${instruction ? `<button type="button" class="primary" data-a="again" data-i="${esc(instruction)}">Réessayer</button>` : ''}<button type="button" data-a="new">Autre consigne</button><button type="button" data-a="close">Fermer</button></div>`;
    place();
  }

  function apply(kind: 'replace' | 'after') {
    if (changed()) { const a = answer; showError('Le texte a changé depuis la sélection : la réponse n’a pas été insérée.'); answer = a; return; }
    const out = answer, { s, e } = range;
    close();
    if (kind === 'replace') { field.replace(s, e, out); field.setSelection(s, s + out.length); }
    else field.insertAfter(e, out);
    field.focus();
  }
  function reselect() { close(); field.focus(); field.setSelection(range.s, range.e); const sel = field.selection(); if (sel) grab(sel); show(); input()?.focus(); }
  function dismiss() { close(); field.focus(); field.setSelection(range.e, range.e); }

  // Un clic dans la bulle (hors champ) ne doit pas retirer le focus ni la sélection du texte.
  box.addEventListener('mousedown', e => { if (!(e.target as HTMLElement).closest('input, .sa-ans')) e.preventDefault(); });
  box.addEventListener('submit', e => { e.preventDefault(); ask(input()?.value ?? ''); });
  box.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-q], button[data-a]'); if (!b) return;
    if (b.dataset.q) { if (hooks.locked?.()) { show(); return; } ask(QUICK[+b.dataset.q][1]); return; }
    switch (b.dataset.a) {
      case 'replace': case 'after': apply(b.dataset.a); break;
      case 'copy': navigator.clipboard?.writeText(answer).then(() => { b.textContent = 'Copié'; }, () => { b.textContent = 'Copie impossible'; }); break;
      case 'again': ask(b.dataset.i ?? ''); break;
      case 'more': { const a = answer, r = { s: range.s, e: range.e, text }; close(); hooks.more(r, b.dataset.i ?? '', a); break; }
      case 'new': reselect(); break;
      case 'unlock': hooks.unlock?.(); show(); input()?.focus(); break;
      case 'close': dismiss(); break;
    }
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismiss(); }
    else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && answer) { e.preventDefault(); apply('replace'); }
  });

  const el = field.el;
  el.addEventListener('mouseup', soon);
  el.addEventListener('keyup', e => { if (e.key === 'Escape') { if (open && !busy) close(); } else soon(); });
  el.addEventListener('input', () => { if (open && !busy && !answer) close(); });
  host.addEventListener('scroll', () => { if (open) place(); }, true);
  el.addEventListener('focusout', () => setTimeout(() => { if (open && !busy && !answer && !box.contains(document.activeElement) && !field.hasFocus()) close(); }, 150));
  new ResizeObserver(() => { if (open) place(); }).observe(el);
  // Sélection au doigt (iPhone) ou au clavier : pas de mouseup, on suit `selectionchange`, une fois la sélection posée.
  let settle = 0;
  document.addEventListener('selectionchange', function onSel() {
    if (!el.isConnected) return document.removeEventListener('selectionchange', onSel);
    if (field.hasFocus()) { clearTimeout(settle); settle = window.setTimeout(soon, 350); }
  });
  document.addEventListener('mousedown', function onDown(e) {
    if (!el.isConnected) return document.removeEventListener('mousedown', onDown); // l'éditeur a été remplacé
    if (open && !busy && !box.contains(e.target as Node) && !el.contains(e.target as Node)) close();
  });
  return {
    /** Ouvre la bulle sur la sélection courante, champ de consigne prêt. */
    open() {
      const sel = field.selection();
      if (field.readOnly() || !hooks.enabled() || !sel || sel.e <= sel.s || !sel.text.trim()) return;
      grab(sel); show(); input()?.focus();
    },
  };
}
