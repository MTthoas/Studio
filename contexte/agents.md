# Agents Claude Code (lancement, consignes, autorisations, publication, copies)

Suivi en direct (pulse), activité, suppression groupée : salon.md. Ollama : integrations.md. Garde en bulle, Seatbelt, vie privée : pieges.md. Salon et grille : salon.md. Sous-agents, testeur, tableau d'équipe, groupes : equipe.md. Tests : tests.md.

## Lancement et consignes
- **Agents Claude Code** : lancement et arguments de `claude` dans `native/Shared/Agents.swift` ; copies isolées `.claude/worktrees/studio-…` (`Projects.swift`) ; publication en PR dans `Orchestrator.swift` ; interface `src/features/projects/sessions.ts`.
- Claude Code retrouve une session par son dossier (`ClaudeSessions.cwd`) : reprendre une discussion dont la copie a été supprimée passe par `restoreWorktree` (`Projects.swift`, appelé dans `Agents.start`), qui la recrée au même chemin.
- **Dossier sans Git** : `plain` (`Agents.swift`, `ProjectFolders.underGit`, `.git` cherché sans lancer git) : l'agent modifie le dossier même, sans copie ni PR ; consigne `AgentTuning.plainEdit` + `AgentPermissions.plainShell`, pas de « Commit: », groupes et autres dépôts refusés.
- Une copie se rattache à sa conversation par `Session.worktree` ; « Copies à relire » (`treeRow`) l'affiche sous le nom de la conversation (`treeTitle` → `nameOf`), la branche `worktree-studio-…` n'est qu'en infobulle.
- Liste des conversations : `ClaudeSessions.list` (`native/Shared/Sessions.swift`, 25 journaux relus), rangée par `active` (dernier échange), pas par date de fichier ; `known` gardé en localStorage (`studio.cc.sessions`, `at: 0` = à relire).
- `ingest` saute les entrées « user » `isMeta` ; le résumé de compaction (`isCompactSummary`/`isVisibleInTranscriptOnly`, « This session is being continued… ») devient une action `compact` sans texte, montrée en une ligne par `itemsOf` (salon.ts) et `feedBlocks` (sessions.ts).
- Étape d'une copie (au travail, à publier, PR, fusionné) : un seul endroit, `stageOf` / `STAGES` ; liste, cartes, fil et `sideSessions().stage` en dépendent. `trees` ne vaut que pour le projet `treesFor`.
- Champ de consigne (`composerHTML`) : modèle, effort, sous-agents, limites repliés derrière « Réglages » (`[data-ag-set-toggle]`, résumé par `showSet`, qui y remonte une limite d'abonnement atteinte en `.warn`/`.err`).
- **Consignes envoyées à l'IA** : `src/integrations/tuning.ts` (automatisations, tâches de fond, limites de contexte) ; celles des agents Claude Code sont `AgentTuning`, en bas de `native/Shared/Agents.swift`.
- Ton (« comme un collègue, pas comme un assistant » ; voulu le 24 nov. 2026) : `intro` côté Mac (un emoji par message au plus, jamais en puce ni en commit), `auto.rules`/`auto.plain` côté web.
- `context` fait lire contexte.md par son début puis par Grep, jamais en entier (il coûtait ~20 k tokens par agent et par sous-agent) : lire l'index, puis une seule fiche de `contexte/`.
- Plafond de lecture, `readTokens` (AgentTuning, 6 000 par défaut) : env `CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS` et `BASH_MAX_OUTPUT_LENGTH` (×3 caractères) ; `AgentGuard.settings` pose toujours un hook PreToolUse Read qui refuse `allow_large` (grep local, sans serveur).
- **Poids du socle d'un agent** (mesuré le 3 déc. 2026 sur un transcript, `api-request-shape`) : ~37 k tokens dont l'outil Artifact ~16 k, la consigne Studio ~3,6 k, la mémoire auto ~0,6 k. Le cache (lectures ×0,1, écritures 1 h ×2) domine le coût.
- **Artifact à la demande** (`AgentTuning.artifactAuto`, défaut vrai) : chargé si `wantsArtifact(prompt)` ou session dans `studio.agents.artifactSessions` (collant : changer les outils réécrit tout le cache) ; sinon `artifactLater`. Jamais aux sous-agents (`AgentTeam.json`). `memory` faux → `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`.
- **Consignes raccourcies, ordre stable → variable** (demande du 30 nov. 2026) : `added` (`Agents.swift`) assemble : `AgentTuning.prompt`, équipe, artifact, navigateur, mobile, ton Salon, puis repoNote, groupNote, captureNote, tableau (le plus variable) en dernier, pour le cache de consigne.
- Réglages `AgentTuning` (UserDefaults `studio.agents.tuning`) : seuls les champs modifiés sont gardés (`textKeys`) ; changer un défaut du code atteint qui n'a rien édité, qui a édité un champ garde l'ancien texte (bouton Rétablir).
- **Contexte découpé en index + fiches** (demande du 30 nov. 2026) : `context`/`contextEdit` envoient lire `contexte.md` (index) puis une fiche `contexte/<sujet>.md` ; valable aussi sans fiches. Lignes de 300 caractères au plus, mots-clés en tête.
- Compiler Swift : `swiftc -typecheck -parse-as-library native/Shared/*.swift` (~2 min) ; pour mesurer une consigne, compiler un petit `@main` avec les Shared.
- **Audit de sécurité avant clone/téléchargement** (30 nov. 2026) : consigne `security` d'`AgentTuning` (`Agents.swift`), posée pour tous les modes après `economy` ; l'agent poste l'audit et un verdict dans le fil avant d'exécuter quoi que ce soit.
- Consigne `security` réglable (vide = pas d'audit) dans Réglages → Consignes ; champ dans `AGENT_ITEMS`/`AGENT_PROMPT` de `src/features/tuning.ts`.
- **Erreurs de Claude Code** (`Agents.swift`) : la fin de sa sortie d'erreur (4 Ko) devient le résultat d'un tour en erreur sans réponse (`stderrReason`).
- Claude Code refuse `bypassPermissions` avec `--restricted` : dans la bulle en mode Modifier, `--restricted` est retiré (sinon l'agent s'arrêtait aussitôt ; cassé du 16 au 17 nov. 2026).
- **Journaux de Claude Code** : `~/.claude/projects/<chemin encodé>`, chaque unité UTF-16 hors `[a-zA-Z0-9]` devient « - » (accents compris) ; `ClaudeSessions.dirs` doit suivre exactement cette règle, sinon aucune session n'est retrouvée.
- **Nombre d'agents dans la consigne** : `agentCount` (`sessions.ts`) lit « 3× », « x3 » ou « 3 agents : » en tête et le retire ; règle annoncée par `COUNT_HINT` seulement (voulu : « règle cachée mais indiquée dans le placeholder »). Ignoré en réponse ou avec une autre répartition.
- **Plusieurs agents d'un coup** : liste `select[name=fan]` (`''`, `notes`, `lines`), gardée dans le brouillon ; le `submit` de `bindComposer` découpe en `units` (`fanLines`), confirme, puis `agent start` par unité ; ce qui échoue reste dans le formulaire.
- (suite) `FAN_MAX` doit suivre `maxRunning` (`Agents.swift`, 8).
- **Intervenir** (couper le tour) : bouton `.ag-cut` / ⌘⇧↩ → `f.dataset.cut` → `interrupt: true` dans `agent start` ; `Agents.interrupt` arrête les agents de la session, attend la fin du processus, la reprise part avec les messages en attente. Mac ancien : message mis en attente seulement.
- **Champ de consigne** : `composerHTML` ; barre `.ag-opts` en grille à deux colonnes : réglages dans `.ag-tools` (passe à la ligne), groupe `.ag-go` dans sa colonne (micro, Arrêter, `.ag-send` en `.btn-primary` : vermillon refusé, « moche »).
- Le JS retrouve l'envoi par `button.btn-primary` : garder cette classe. Le champ grandit sans limite (`grow`, aussi dans `chat.ts`) : l'utilisateur veut voir tout son texte.
- Modèle « Auto » (`AUTO`, `src/features/projects/autopick.ts`, heuristique locale) : jamais envoyé au Mac, remplacé à l'envoi par `resolveChoice` ; effort choisi à la main gardé ; `showAuto` affiche le choix (`.ag-auto`).

## Images, captures, autorisations
- **Images jointes** : `src/features/projects/attach.ts` (`at-`, `css/attach.css` ; coller, déposer, bouton ;
- (suite) `[data-at-strip]`) branché dans `sessions.ts`, la grille (`workspace.ts`) et le Salon (`data-at-key="salon:<pid>/<fil>"` posée par `paint`, `attach.take` à l'envoi puis `release`/`putBack`) → `agent start` avec `images: [{name,type,data}]`.
- Images, Mac : `Agents.swift` valide (octets magiques, 6 images, 8 Mo, 24 Mo), écrit `<dépôt>/.git/studio-images/<lot>/`, ajoute `--add-dir` et un bloc `<images-jointes>` (retiré à la relecture par `Sessions.ingest`, qui rend `images`) ; `agent image` relit une vignette, seulement sous ce dossier.
- Images refusées vers un serveur ssh et depuis un appareil lié ; `agent.image` et `project.stack` restent hors de `REMOTE_ALLOWED`.
- Vidéos jointes : MP4/MOV (2, 40 Mo chacune) = élément `images` de type `video/*` ; `AgentImages.save` valide (`ftyp`), extrait au plus 12 JPEG de 1280 px (AVAssetImageGenerator) puis supprime la vidéo ; le bloc les liste avec leur instant (` — vidéo x, image à 3,0 s`).
- **Captures d'écran des agents** (25 nov. 2026 : « des screens avant de push ») : `AgentImages.capturesDir`/`captureNote` (`Agents.swift`) créent `<dépôt>/.git/studio-images/captures/<copie>/` et obligent tout agent qui modifie (ce Mac) à capturer et citer `![légende](chemin absolu)`.
- Captures : `captures` dans `salon.ts` (via `talk`) les retire du texte et les montre en `.sl-shots` (lues par `agent image`). `sweep` épargne `captures/` (purge par copie à 30 jours). Dans `shot.ts`, image servie par le pont depuis `window.__shotImage`.
- **Autorisations des agents** (outils par mode, case « Commandes », web, PATH) : `AgentPermissions`, bas de `Agents.swift`, UserDefaults ; pont `agent.permissions` (`Shell.swift`), page `src/features/permissions.ts` (onglet `autorisations`).
- (suite) Le formulaire lit `permissions.commandsInRead()` (case en mode Analyser).
- Navigateur : `browserSetup` (Playwright MCP par `npx`, version épinglée dans `browserPackage`, `--allowed-origins` = `sites`) passé en `--mcp-config` (seul serveur, `--strict-mcp-config`), permis par la règle `mcp__browser` ; jamais sur serveur ni pour l'orchestrateur (`internal`).
- Même serveur (`browserCommand`) pour l'IA de Studio : `native/Shared/Browser.swift` (client MCP stdio, pont `type: "browser"`, `tools`/`call`/`stop`), outils `browserTools` dans `ai.ts` si la liste contient `navigateur` (hors filtre de périmètre).
- **Notes et tâches créées par les agents** : blocs ```studio-tâches / ```studio-note Titre en fin de compte rendu (format dicté par `AgentPermissions.itemsLine`). `AgentItems.extract` les retire, `AgentItems.add` les garde (UserDefaults) et prévient la page (`window.carnet.agentItems`).
- Items : `src/features/projects/items.ts` les crée puis confirme (`agent.itemsDone`). Seul le Mac les crée : `agent.items` et `agent.itemsDone` hors de `REMOTE_ALLOWED`.
- **Artifacts de Claude Code** : réglage `artifacts` d'`AgentPermissions` (défaut coupé, Mac seulement, pas en Ollama) ; ajoute l'outil `Artifact` à `--tools` et `CLAUDE_CODE_ARTIFACT=1` (en `-p` l'outil est coupé sans cette variable, non documentée).
- Artifacts : `Agents.addArtifacts` relève `https://claude.ai/code/artifact/<id>` dans le flux → `artifacts` du résumé → lien sous la carte (`artifactsHTML`, sessions.ts). Demande une session `/login` claude.ai, pas une clé d'API.
- **Artifacts persistés** : `Sessions.artifactsIn` relève les URL dans le transcript (hors consignes de l'utilisateur, `said`), titre pris sur l'input de l'outil Artifact (`title`/`name`, à confirmer) → `artifacts` du détail `project session`, 40 au plus. Texte tronqué par `clipKeepingLast` (garde « Commit: »).
- **Identité Git des commits** : la page joint `author` (`github.author()`, noreply `id+login@users.noreply.github.com`) à `publish`/`sync`/`push` ;
- (suite) `rememberAuthor` la garde (UserDefaults), `gitRun` la pose en `GIT_AUTHOR_*`/`GIT_COMMITTER_*` pour `writers` sans `user.email` (sinon `toi@localhost`).


## Publication, PR, copies
- **Dossier principal à jour** (`ProjectFolders.syncMain`, `Projects.swift`) : `merge --ff-only` sur la branche principale, seulement si le dossier est dessus et propre, sinon `skipped` + raison. Lancé par `worktrees(fresh: true)` et `agent syncmain` (« Mettre à jour le dossier », `copyAct`).
- Un agent en bulle ne peut pas le faire : dossier principal fermé, et git refuse de mettre à jour une branche déjà checkout ailleurs.
- **Description des PR** (`prContext`, `writePR`, `prBody`, `sessions.ts`) : toujours en anglais (demande du 23 nov. 2026), sur tout le travail de la branche (diff `branch` + `working`, toutes les demandes), consigne `small.pr` dans `tuning.ts` ; sans IA, liste des fichiers.
- (suite) Republier réécrit la description (`github.updatePull`).
- **Publication** : moteur sans interface dans `sessions.ts` (`publishPrep` → copies et `canPR`, `publishSuggest` → message d'après le diff, `publishRun(p, wt, prep, ask, hooks)` → `agent publish` puis `agent job` toutes les 1,5 s, issue `error|blocked|none|pushed|pr`).
- Publication partagée par la fenêtre `publish` (onglet Claude Code) et la carte du Salon (28 nov. 2026, « plus une modale ») : `src/features/projects/pubcard.ts` (`sl-pub-`, `data-pub=<copie>`, actions `pub-*`), rendue par `salon.resultHTML` à la place de « prêt à publier ».
- Carte : html figé tant que non `dirty` (la saisie modifie le DOM sans rebâtir, sinon le repeint de 1,2 s volerait le focus), `pub.after(feed)` rend le focus, `pub.input`/`pub.key`/`pub.click` passent avant les gestionnaires du Salon.
- (suite) Piège : champ du Salon = `.sl-comp textarea` (la carte a aussi un textarea).
- Capture carte : copier `scripts/shot-pont.js`, ajouter une copie au stade relecture, répondre à `agent publish` / `agent job` (`status`, `log`, `conflicts`, `pushed`) ; PR simulée par `vault.create` + `vault.setSecret('github', …)` et `window.fetch` remplacé pour api.github.com.
- Fenêtre `publish` : ouverte sans attendre `refreshTrees` quand des copies sont en mémoire ; un seul diff `working` partagé par `suggestMessage` et `prContext` ; l'IA n'écrit la description qu'au clic, si une PR est cochée.
- Tout diff envoyé à l'IA passe par `safePatch` (fichiers sensibles et jetons masqués) ; `workRepo` garde le remote en mémoire (`repoOf`).
- **État des copies, Mac + GitHub** (`sessions.ts`) : `rawTrees` (réponse de `agent worktrees`) complété par `withPulls` d'après `github.branchPulls` (dernière PR de chaque branche, lue à `mount` puis toutes les 30 s) donne `trees` ; une PR fusionnée compte si son `sha` égale `Worktree.head`.
- Copies : relues par `treesInBackground` puis `repaintList`, dernier état dans localStorage (`studio.cc.trees`, `restoreTrees`). Mac : `worktrees` lance le `git fetch` en arrière-plan (`fetching: true`) ; `fresh: true` le fait d'abord, envoyé une fois quand GitHub voit une fusion que le Mac ignore.
- Dépôt multiples et copies sœurs : voir projets.md (`sisterCopies`, `Worktree.sisters`).

- **Page Claude** (dans un projet, fixé à la création, `Chat.project` ; absente de la barre latérale et de la palette, entrée par `chat.startIn` depuis la fiche projet) : `src/features/chat.ts`, vue `claude` ; conversations dans le magasin IndexedDB `chats` (`db.ts`) ;
- (suite) `auto.chat` et `ctx.chat` dans `tuning.ts` ; `ai.run({ chat: true })`.
- Page Claude : n'y lit que les notes jointes : `attached` (par conversation, `''` avant création), pastilles `.cl-ctx` (`ctxPaint`), passées en `notes` à `ai.run` ; `startIn(projet, notes)` arrive avec des notes déjà jointes.
- Consigne `rigor` (« Méthode et vérification », 6 déc. 2026) : clé d'`AgentTuning` posée avant `behavior` ; toute clé nouvelle va aussi dans `textKeys`, `AGENT_ITEMS`/`AGENT_PROMPT` (`src/features/tuning.ts`) et le dictionnaire. Sous-agents : `AgentTeam.craftLine` avant `boardLine`.
- **privateReads, copie bloquée** (« Bash/Read refusés, tout le dossier interdit ») : les refus `Read(//autre projet/**)` l'emportent sur tout ; `privateReads` compare donc chemins réels (liens résolus) et sans casse, sinon le dossier d'un autre projet qui contient la copie la fermait.
- Boucle d'agent (`native/Shared/AgentLoop.swift`, appelé dans `ingest` d'Agents.swift) : même appel 5 fois ou 12 attentes (sleep, BashOutput) sans écriture → note `loop` + avertissement par la boîte AgentGuard ; 3 répétitions ou 8 attentes de plus → `stop(id, reason:)`. Toute écriture (Edit, Bash qui écrit) remet tout à zéro.
