// Types du domaine, partagés par tous les modules.

/** Texte chiffré AES-GCM, en base64. */
export interface Box { iv: string; ct: string }
/** Texte chiffré par une clé dérivée d'un mot de passe (le sel accompagne le chiffré). */
export interface SaltedBox extends Box { salt: string }

/** Types de bloc de l'éditeur de notes. */
export type BlockType = 'p' | 'h1' | 'h2' | 'h3' | 'todo' | 'bullet' | 'number' | 'quote' | 'callout' | 'toggle' | 'code' | 'divider' | 'image';
/** Un bloc : `text` est du Markdown en ligne (ou le code brut pour `code`). */
export interface Block {
  id: string;
  type: BlockType;
  text: string;
  /** Tâche cochée. */
  checked?: boolean;
  /** Tâche « en cours » (marqueur [/]). */
  doing?: boolean;
  /** Langage d'un bloc de code. */
  lang?: string;
  children?: Block[];
  /** Image : adresse (le texte sert de légende). */
  src?: string;
}
/** Contenu structuré d'une note : source de vérité, le `body` Markdown en est dérivé. */
export interface NoteDoc { v: 1; blocks: Block[] }

export interface Note {
  id: string;
  title: string;
  /** Vide quand la note est chiffrée par mot de passe : le contenu est alors dans `enc`. */
  body: string;
  /** Blocs de l'éditeur (absent tant que la note n'a pas été modifiée dans l'éditeur ; jamais stocké pour une note chiffrée). */
  doc?: NoteDoc;
  created: number;
  updated: number;
  pinned: boolean;
  inbox: boolean;
  /** Clé AAAA-MM-JJ pour une note du jour. */
  daily: string | null;
  expiresAt: number | null;
  deletedAt: number | null;
  enc: SaltedBox | null;
  /** Note « Tâches » qui reçoit les tâches rapides. */
  todo?: boolean;
  /** Note parente (sous-note) ; une parente absente ou dans la corbeille fait de la note une racine. */
  parent?: string | null;
}

export interface Version { id: string; noteId: string; ts: number; title: string; body?: string; enc?: Box }

/** État d'une tâche : `- [ ]` à faire, `- [/]` en cours, `- [x]` terminée. */
export type TaskStatus = 'todo' | 'doing' | 'done';
export interface TaskLine { line: number; text: string; done: boolean; status: TaskStatus }
export interface NoteMeta { body: string | null; tags: string[]; links: string[]; tasks: TaskLine[]; snippet: string }

/** Vue courante de l'application. */
export interface ViewState { type: string; tag?: string; tab?: string; project?: string | null; /** Conversation ouverte de la page Claude. */ chat?: string }

/** Fonctions de l'application offertes aux pages et intégrations (fournies par app.ts à l'initialisation). */
export interface AppShell {
  setView(v: ViewState): Promise<void>;
  openNote(id: string): void;
  capture(text: string): Promise<unknown>;
  view(): string;
  viewState(): ViewState;
  renderSidebar(): void;
  tbLeft(): string;
  crumb(current: string, trail?: [string, string][]): string;
  onCount?(): void;
}
