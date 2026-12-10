# Notes (IA et notes, chiffrement, panneau IA, éditeur, journal, voix)

Page Claude (`chat.ts`) : voir agents.md. Choix des notes d'un projet (`pickNotes`) : projets.md.

## Notes lues par l'IA
- **Seulement les notes choisies** : `RunContext.notes` (ids) dans `ai.ts` ; `noteTools` (`visible`) ne voit que ces notes (lecture, recherche, tâches, rangement, ajout) ; sans liste, aucune lecture.
- Panneau IA d'une note (`request`, `noteai.ts`) : la note ouverte jointe entre dans `notes` (sinon l'IA la lit sans pouvoir l'écrire : « ne fait pas partie des notes partagées »).
- `remplacer_note` réécrit une note entière (historique via `store.touch`, tags #projet/… d'origine gardés) ; `find` cherche le titre parmi les notes visibles d'abord (titres en double).
- `askAI` (`hub.ts`) remplit `notes` avec les cases cochées du sélecteur `.ask-pick` + la note ouverte si « Note ouverte » est cochée ; rien n'est coché par défaut. Cette fenêtre ne sert plus qu'hors d'une note : dans une note, tout passe par le panneau IA.
- Automatisations, agents planifiés et page Claude ne passent pas `notes` : ils ne lisent aucune note.
- **Interrupteur général** `ai.notesAllowed()` (localStorage `studio.ai.notes`, absent = coupé, voulu : « par défaut c'est désactivé ») : coupé, `ai.shareable` rend faux partout et les sélecteurs montrent « Notes fermées à l’IA » avec lien vers Réglages → IA (`notepick.ts`, `chat.ts`, `askAI`,
- (suite) `pickBarHTML`).
- Dans une note, on l'ouvre sur place : `noteai.allow()` (panneau, bulle, toast avec « Couper »), sans détour par les Réglages. `ai.sendable` = `shareable` sans l'interrupteur.
- Tout nouveau chemin qui lit une note pour une IA passe par `ai.shareable` (lecture d'office : exclut les chiffrées) ou `ai.linkable` (note jointe à la main, une à une : une chiffrée n'y entre que déverrouillée) ; un événement tiré d'une note : `ai.eventShareable`.
- **Notes chiffrées et IA** (24 nov. 2026 : « pas consultables tant qu'on ne les lie pas ») : jamais dans « Tout cocher » (`bulkPickable` de `page.ts`, `setAll` de `pickFrom`), les contextes IA ni les notes du projet du panneau ; grisées tant que verrouillées (`ai.lockedNote`).
- Panneau : « Cette note » ne suit pas la préférence globale mais `encLinked` (`noteai.ts`, vidé à `lock`/`unlock`/`destroy`) ; actions rapides, sélection et bulle (`noteai.linked`) l'exigent.
- **IA absente des notes chiffrées et #privé** (24 nov. 2026) : `noteai.eligible` (= `ai.sendable`, ni tâche ni corbeille) commande le bouton « IA » de `mountNote`, le panneau (`paint`), la bulle de sélection et `askAI` ; `hub.askAI` ne joint la note que si `ai.shareable`.
- Notes liées à un agent Claude Code : jamais dans `prompt` ; `noteseal.seal` (`src/integrations/noteseal.ts`) les chiffre (AES-256-GCM, clé à usage unique), `sealed` part avec `agent start`.
- Côté Mac, `Sealed` (fin de `Agents.swift`) ne déchiffre qu'au lancement, écrit le clair dans l'entrée standard de `claude` entre `<notes-liees>` (bloc que `Sessions.swift` coupe à la relecture) et répond `sealed: true` ; refusé vers un serveur.
- Limite assumée : le journal de Claude Code sur le Mac contient le clair. Le plugin n8n (`capture`) n'est pas une IA et n'est pas filtré.
- **Contextes IA d'un projet** (exception voulue à « seulement les notes choisies », mais pas à l'interrupteur : `projectContext` passe par `ai.shareable`) : notes du projet taguées `#contexte-ia` (`CONTEXT_TAG`, `isContext`, `contextsOf`, `setContext` dans `model.ts`), lues d'office.
- `ai.projectContext` (limite `ctx.contexts`) est ajouté à la demande de tout `ai.run` dans un projet, et par `noteseal.seal(consigne, notes, projet)` au bloc scellé d'une nouvelle conversation Claude Code (pas aux réponses, jamais en clair, pas sans consigne ni note jointe).
- Import et choix : `importContexts` et actions `ctx-import`/`ctx-pick` de l'onglet Notes (`page.ts`).

## Panneau IA et éditeur
- **IA côté notes** : panneau `src/features/noteai.ts` (`aside.nai` dans `.note-wrap`, monté par `noteai.mount` dans `mountNote` ; bouton `data-act="ai"`, Cmd/Ctrl+Maj+I via `askAI` d'`app.ts`, qui retombe sur `hub.askAI` hors d'une note).
- « L'IA lit » : rien à l'origine (`prefs()` = `note: false, project: false`, une action rapide joint la note pour la seule demande) ;
- (suite) options : la note, les notes de son projet (`reach` : `model.notesOf` filtré par `shareable`/`scope.noteIn`, passées en `notes` avec l'outil `notes`), la sélection ; projet par `projectMenuItems`.
- `reach` : « Notes du projet » cochée inclut la note ouverte (`viaProject`, puce « Cette note » allumée et figée), sinon `remplacer_note` ne la trouvait pas. Conversations en mémoire par note (`threads`).
- Bulle de sélection `src/ui/selask.ts` (masquée quand le panneau est ouvert ; montrée dès que `noteai.eligible`, même notes fermées : elle propose « Autoriser » via les hooks `locked`/`unlock`) : passe par `noteai.quick`, « Continuer… » → `noteai.adopt`. Insertions via `replaceRange` (Cmd+Z).
- (suite) Styles `.nai`/`.selask` en bas de `css/app.css`. La bulle ne s'ouvre plus seule sur une sélection dans l'éditeur (`auto:false`).
- **Sous-notes** : champ `Note.parent` ; `parentOf`, `childrenOf`, `ancestors`, `within` dans `src/core/store.ts` (une parente à la corbeille rend la note racine).
- Sous-notes, barre latérale : `treeHTML` (`src/app.ts`, directement sous « Notes », sans section à part ni doublon, branches dépliées dans `ui.treeOpen`, clic `data-tree-toggle`) ; actions `newSubNote`, `parentDialog`, `setParent`.
- **Largeur et trait sous le titre** : `css/app.css` section Note ; `--pad` sur `.note` = marge latérale fixe (pleine largeur, 26 nov. 2026).
- **Mode focus** (`body.focus`, `setFocus` dans `app.ts`) : bloc « Mode focus » de `css/app.css` ; plein cadre (padding 0 aussi dans `rail.css` et `projbar.css`), `.toolbar` en absolu rangée hors champ sauf 6px (survol/`:focus-within`), `.status` en `display:none`, `--pad: clamp(20px, 4vw, 72px)`.
- `.note-head.scrolled` (trait) posé par `edge` dans `mountNote` (`app.ts`), écouteur `scroll` sur le conteneur qui défile (`scroller`).
- **Éditeur en blocs** (demande du 30 nov. 2026, « vrai outil de notes ») : `src/features/notes/blocks.ts` (pur : `toMarkdown`, `fromMarkdown`, `docOf`, `validDoc`, `mk`) et `editor.ts` (DOM, un contenteditable par bloc, rendu en ligne hors édition).
- Contrat `Note.doc` {v:1, blocks} = source de vérité ; `body` régénéré par `toMarkdown` à chaque modif. `docOf` garde doc s'il est valide et correspond au body, sinon le body gagne (IA, `toggleTask`, agent) ; `syncDoc` d'`app.ts` recharge sans `onChange`.
- Note chiffrée : `doc` jamais persisté, synchronisé ni exporté (`store.ts` le retire : saveNote, lock, encryptNote, record, mergeRemote, importJSON) ; recalculé depuis le body déchiffré à l'ouverture.
- `NoteEditor` : offsets « plats » (blocs joints par \n) pour noteai, `selask` (interface `SelHost`), autocomplétion [[ et `hub.selection` ; `edit()` et `replaceNear` refusent en lecture seule. Annulation maison (pas d'undo natif entre blocs).
- **Barre de mise en forme / menu de bloc / « / »** : catalogue, icônes et `live()` (Markdown coloré du bloc actif, textContent = texte brut) dans `notes/menus.ts` ; `fbar`, `pop` (`openPop`), `queueBar` dans `editor.ts`. Bulle IA : `selask` `auto:false` + `open()` (bouton IA de la barre).
- (suite) Raccourcis : ⌘D dupliquer, ⌘⌥0-6 transformer, ⌘E code, ⌘⇧X barré, ⌘⇧M surligné (`==`), Échap sélectionne le bloc ; ↑/↓ et ⇧ naviguent la sélection.
- **tree.ts** (pur, testé) : imbrication `canNest` (liste sous liste, tout sous toggle), `normalize` appelé par `edit()` à chaque modif, `split`/`backspace`/`mergeUp`/`replaceRange`/`paste`/`keepIds`. Toute opération d'arbre va là, pas dans editor.ts.
- **Collage** : `paste` (tree.ts). Texte brut = un seul bloc (titre/liste : 1re ligne dedans, reste en un paragraphe) ; découpé en blocs seulement si `isMarkdown` (titre, code, citation, tableau, ≥ 2 éléments de liste). Ne jamais redoubler les sauts de ligne.
- **Images collées/déposées** : `![alt](data:image/…)` dans le Markdown (images.ts réduit en WebP/JPEG ≤ 1800 px, `insertImages` dans tree.ts, menu / « Image »). IA, recherche, extraits : `hideImages` → `image-collee-N`, `restoreImages` dans `remplacer_note`.
- **Piège dépôt d'image** : le drop de l'éditeur fait `stopPropagation`, sinon `importFiles` (drop global d'app.ts) en fait une note et redessine la page sous l'éditeur. L'historique d'annulation met les `src` longs de côté (`park`).
- **Import d'autres outils** : `features/notes/import.ts` (formats, archives via `lib/unzip.ts`, liens/images relatifs) + `import-html.ts` (HTML, ENEX, DOCX → dialecte Studio) ; `importFiles` (app.ts) écrit en lot par `store.importNotes`. Tests Node : `notes-import`, `import-archives` ; HTML/ENEX/OPML/DOCX demandent le DOMParser (vérif. navigateur).
- **Piège import de dossier** : `webkitGetAsEntry` ne marche que pendant l'événement `drop` (`dropped` l'appelle avant tout await) ; un `DataTransfer` synthétique n'a pas d'entrées, seul `#dir` (webkitdirectory) ou un vrai dépôt donne les chemins.
- **Copier plusieurs blocs** : WebKit ne lance pas `copy` sans sélection DOM → ⌘C/⌘X sur blocs `pinned` passent par `writeClipboard` (execCommand + écouteur). `.bed.multi` (user-select none) seulement si `pinned`, sinon un glisser à cheval perd son texte. Glisser depuis le bloc en édition : `crossing` (contentEditable off, rendu au mouseup).
- Piège arbre : un `p` inséré sous un élément de liste est sorti par `normalize` avec ses frères suivants ; insérer le type de la liste (`addBelow`). `setDoc`/`replaceAll` gardent les ids via `keepIds` (curseur, toggles repliés).
- Pièges éditeur : `hub.fenceFor` vide ses tables à chaque appel (une passe par rendu) ; innerHTML seulement via `esc()` ; bloc code : clôture plus longue que tout ``` du contenu (`fenceFor` de blocks.ts). Dictée `voice.ts` pas branchée aux notes.
- Retirés : modes Lire/Côte à côte, `fmtBar`, raccourci `SC.mode` ; CSS dans `css/notes.css` (importé par app.css). ⌘B/⌘I/⌘U/⌘K agissent sur la sélection d'un bloc.
- Police : `NOTE_FONTS`, réglage d'appareil `localStorage studio.noteFont`, variable `--note-font` sur `.note`.
- **Commandes enregistrées** : bloc ```commandes rendu par `src/features/commands.ts` (branché dans `hub.fenceFor`), copie au clic `data-cmd-copy` (`onClick`), section « Commandes enregistrées » de `paletteResults`.

## Index, tags, journal, voix
- **Tags des notes** : jamais stockés, recalculés depuis le texte par `analyze` (`src/lib/markdown.ts`, via `store.meta`) ; règle `TAG_RE` + `notTag`, partagée par le rendu (`inline`). La capture rapide (`parseCapture`, `src/app.ts`) a sa propre expression.
- **Index des notes** (`store.index()`) : `setBody` ne le jette que si les tags ou liens de la note changent ; un changement de titre n'y entre qu'à l'enregistrement (`emit`).
- Piège : tout appel avant `store.init()` (ex. `i18n.guard` dans `start()` de `app.ts`) calcule l'index vide ; `load()` le jette, sinon le carnet paraissait vide au redémarrage jusqu'à la première écriture.
- **Journal** : `src/features/journal.ts` (`dayPage`, `promptRow`, `sessionBlock`) ; styles `jr-*` en fin de `css/app.css`. Les classes `hm-*` sont partagées avec l'Accueil : ne pas les retoucher pour le seul journal.
- **Voix** : `native/Shared/Dictation.swift` (Mac et iPhone, transcription sur l'appareil seulement), pont `type: "voice"` (`Shell.swift`), retour `window.carnet.voice` → `onNative` de `src/features/voice.ts`.
- Voix : une seule dictée à la fois (`session`) ; `record` en fait une note, `dictate(champ, bouton)` écrit dans un champ (`micHTML`, formulaires d'agents de `sessions.ts`). Hors app native, `web()` prend `SpeechRecognition`/`webkitSpeechRecognition` (Safari iPhone, app web) avec le même contrat `onNative` ; `available()` faux seulement sans les deux.
