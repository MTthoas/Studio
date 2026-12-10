# Projets (page projet, onglets, dépôts, copies, serveurs, Docker, social)

Agents et copies : agents.md. Salon : salon.md.

## Page projet et barre latérale
- **Cockpit Stack** : `native/Shared/Stack.swift` (`project stack`, corps `{project, op?, repo?, rel?, script?}`) ↔ `src/features/projects/stack.ts` (onglets `archi`, `api`, `data`, `tests`, `env`, préfixe `sk-`, `css/stack.css`).
- Stack, sûreté : analyse en lecture seule, noms des variables `.env*` jamais leurs valeurs, ne lance que des scripts déclarés dans un `package.json`.
- **Onglets** (`page.ts`) : rangée `tabsHTML` (`.lv-tabs.pj-tabs`, texte seul) sous l’en-tête des pages d’outils, Agents en tête ; Claude Code, Tâches et Flux n’y figurent que si on y est (`HIDDEN_TABS`). Le Salon plein écran garde le menu `moreTabs` (`data-pj="tabs-more"`). Dossier = un bouton + « … » (`folderMenu`) ; aperçu en `<details>` (`fold`).
- **Barre latérale d'un projet** : seulement « Salon » (`.side-salon`, en tête, mis en avant ; dessous les conversations de `sideSessions`, `data-pj-salon` → `salon.openThread`), « Serveur » s'il y en a, et l'onglet ouvert.
- « Claude Code » retiré de la barre le 24 nov. 2026 (le Salon est l'entrée centrale) ; l'onglet reste dans la fiche. Une entrée « Salon » ouvre le Salon du dernier projet (`studio.salon.last`) en tête de « Piloter » (`.side-salon-top`).
- **Couleur d'un projet** : `page.ts` pose `--c:var(--c-<hue>)` sur `.pj-head` et `.pj-card` ; tout ce qui est dedans peut s'en teinter en CSS.
- **Pastille** : `src/ui/projicons.ts` (`tile` = case `.pi` de taille --pi, `::before` = carré arrondi plein de `--c` ; `picker` = sélecteur de couleur) + `css/projicons.css` (`pi-`). Champ `couleur:` (`setField`, `FIELD_RE`).
- Pastille, décision du 28 nov. 2026 : pictogrammes dessinés refusés (« les dessins eux-mêmes »), puis comparé monogramme, logo, aplats : « garde les pastilles ». `ICONS`/`guessIcon` et `icône:` restent lus (`model.ts`) mais ne s'affichent plus.
- La pastille remplace l'initiale de la barre latérale (`side-av`) et le carré `pj-dot`. `kit.popover` = calque libre ancré (même fermeture qu'un menu).
- **Logo du dépôt** : `src/integrations/github/logo.ts` ; `logoOf(repos[0])` (appelé par `tile`) rend une adresse blob: si le dépôt principal a un logo, sinon la pastille reste et la recherche part en fond (jeton requis).
- Logo : `pickLogo` note `logo`/`icon`/`favicon`/`apple-touch-icon` de l'arbre de la branche par défaut (SVG d'abord, peu profond, hors node_modules/tests/dist, ≤ 150 ko). Cache `studio.logo.<dépôt>` (localStorage, base64), revu une fois par jour, retéléchargé si le sha change.
- Logo : `onChange` remplace sur place les `.pi[data-pi-repo]` déjà affichés. Capture : poser ce cache avant de créer les projets.
- **Notes ↔ IA** : une seule fenêtre `pickNotes` (`src/features/projects/notepick.ts`, filtre, « Tout cocher »), ouverte par la consigne Claude Code (`setNotes`) et par la page Claude.
- Une note est dans un projet si elle est la note du projet, porte `#projet/<slug>`, ou est sous-note d'une note du projet (`ensure` dans `model.ts`, 2e passe sur `store.ancestors`) ; `model.linkedTo` = notes seulement liées par `[[…]]`, `model.adoptable` = celles qu'on peut y ranger (`pickFrom`).
- Onglet Notes d'un projet (`noteRows`, note du projet en tête) : cases `data-pj-pick`, sélection par projet dans `pickedNotes`, barre `pickBarHTML` (`data-pj="pick-cc|pick-fan|pick-claude|pick-all|pick-none"`) vers `toClaude` (`handoff`, `fan: 'notes'`) ou `chat.startIn`.
- Ligne de note : case, note (« Note du projet », « Contexte IA » et date dans le `<em>`, pas de pastille), un seul bouton icône `.pj-ai` (`data-pj-ai-note` → menu Claude / Claude Code). Pastilles et deux boutons texte par ligne : « ça va pas du tout » (23 nov. 2026).
- (suite) Contextes IA : `data-pj="ctx"` → `pickContexts`, `importContexts`.

## Projets sociaux
- **Projets sociaux et recos photo** (27 nov. 2026, « des projets social media… t'envoyer des photos pour que tu recommandes via l'algo ») : `type: social` / `tiktok: @compte` dans le bloc ```projet (`model.ts` : `kind`, `tiktok`, `tiktokHandle`).
- `tabsOf` (`page.ts`) ne garde pour eux que `SOCIAL_TABS`, `defaultTab(p)` vaut `recos` (passer le projet partout où `defaultTab` est appelé). Onglet : `src/features/social/recos.ts` (`rc-`, `css/recos.css`, `data-rc`).
- Recos : séances dans le magasin IndexedDB `recos` (`db.ts` version 4, scellé par le coffre). Analyse par `ai.vision` (`ai.ts`), schéma `SCHEMA` : Claude par `output_config.format` json_schema, OpenAI par `response_format`, local par consigne + `jsonIn`.
- Recos par Claude Code : `claude run` avec `images` et `schema` (`ClaudeCode.swift` : `--input-format stream-json` + `--output-format stream-json --verbose`, dernière ligne `result` ; `--tools ""` maintenu, images vérifiées par octets magiques, 8 × 5 Mo). Persona Praline (`catface`).
- Pas de connexion TikTok : « Statistiques du compte : non disponibles » dans `context()`, à remplacer quand l'API Display sera branchée.
- Capture recos : copier `scripts/shot-pont.js`, répondre à `claude run` par `{ ok, structured }` quand `msg.schema` est là ; photos de test dessinées sur un canvas puis posées dans `[data-rc-file]` par un `DataTransfer`.
- Piège : tout repeint (`paint`) réécrit fil et Établi ; une animation d'entrée ne se joue que sous `.rc-in`, posé une fois par `data-k` (`enterNew`) ; chiffres, barres et anneau partent de `shown` (dernière valeur par clé), donc pas de rejeu.

## Flux, CI, Docker
- **Graphe des workflows** (onglet Flux) : `src/features/projects/ci.ts` ; jobs par `github.runJobs` (`filter=latest`), dépendances par `github.workflowJobs` (fichier du workflow au commit de l'exécution, lu par `parseWorkflowJobs`, YAML minimal : `jobs:`, `name:`, `needs:`).
- Graphe : un nœud par job déclaré (variantes de matrice reconnues par « nom (… ) »), colonnes = profondeur des `needs`. Le flux redessine sa boîte toutes les 30 s : le panneau remet son dernier rendu (`lastHtml`) puis se relit seul toutes les 5 s tant qu'une exécution tourne.
- **Flux** (`src/features/projects/flux.ts`, 2e onglet après le Salon via `MAIN_TABS`) : par dépôt `.fx-head` (base + CI, versions), parcours `.fx-pipe` (5 étapes), puis seulement les colonnes non vides.
- **Livraison dans le Salon** : `salon.resultHTML` d'une copie fusionnée appelle `flux.deliveryHTML` (fusion → vérifs → version, exécutions sur la base lancées après `mergedAt` − 30 s, relance) ; `''` sans GitHub ni flux → ancienne carte.
- Le flux se charge en tâche de fond (`onDelivery` → `paint`), d'où `glideEnd` dans `paint` pour que le fil reste collé en bas.
- **Docker** (lecture seule, app Mac) : `Docker.status` (`native/Shared/Docker.swift`) lit la socket du moteur (trois GET fixes) et rattache conteneurs et images aux projets (étiquettes Compose et devcontainer, dossiers montés, copies `.claude/worktrees/`).
- Docker : pont `docker.status` (`Shell.swift`, hors `REMOTE_ALLOWED`) ; vues `src/features/projects/docker.ts` (onglet `docker` de `page.ts`, carte de la vue d'ensemble, bloc de `home.ts`).

## Dépôts et copies
- **Dépôt sans aucun commit** (nouveau projet, clone vide) : `baseRef` renvoie `"HEAD"` et `git worktree add` échoue (« invalid reference: HEAD »). `ensureFirstCommit` (`Projects.swift`, par `createWorktree` / `restoreWorktree`) pose un commit vide par plomberie, sans toucher à l'index ni pousser.
- **node_modules des copies** (`Dependencies.swift`, `linkDependencies`, après chaque `git worktree add`) : `node_modules` de la copie = lien vers `<.git commun>/studio-deps/<sha256 du package-lock.json, 16 car.>/node_modules`, rempli une fois par Studio.
- Stock : clone APFS `cp -c` du node_modules du dépôt principal si même verrou, sinon `npm ci --ignore-scripts` hors bulle ; `--legacy-peer-deps` en cas d'échec. Au moins 4 stocks gardés.
- Sous-dossiers à verrou (`lockDirs` : racine + deux niveaux, six au plus, ex. `mobile/`, `server/`) : un stock par verrou. Le lien est ignoré par le motif `node_modules` (sinon `/<dossier>/node_modules` va dans `info/exclude`).
- Piège : un agent qui change les dépendances doit remplacer le lien (`rm node_modules && npm ci`), sinon il écrit dans le stock partagé.
- **Plusieurs dépôts côté Mac** (`Projects.swift`) : `path(pid)` = dépôt principal (sessions Claude Code, copies principales) ; choisi par `pick`, sinon retrouvé (premier de `repos`) dans le **dossier mère** `home(pid)` (`project home`, `pickHome`, UserDefaults `studio.projectHomes`).
- Un dossier Git choisi comme dossier mère devient le dépôt principal. `shelf(pid)` = dossier mère, sinon parent du principal : on y cherche (`findClone`) et on y clone.
- Les autres dépôts : `repos(pid)` (liste envoyée par la page avec `agent start`, `project repos`/`info`/`pick`/`home`, UserDefaults) ; `repoPath` les retrouve par remote dans `shelf` (`otherRepos`, mémorisé 30 s), ou par `repo-pick` / `repo-clone` (`choose: true`, `cloneRepoAsk`) ;
- (suite) `adopt` fait du clone du premier dépôt le `path`.
- **Copies sœurs** (`sisterCopies`) : même nom dans les autres dépôts, créées ou recréées par `Agents.start` (`--add-dir`, décrites dans le prompt système), supprimées avec la copie, recyclées après fusion.
- Sœurs, publication : `Orchestrator.execute` publie une copie par dépôt qui a du travail, même branche (`Job.pushed`). Page : `Worktree.sisters` pris en compte par `stageOf`, `treeRow` et `publish` (une PR par entrée de `pushed`).
- Les agents sur serveur restent mono-dépôt ; `link.ts` retire `repos` des appels distants.
- **Dépôts d'un projet** : `Project.stack` (`{ name, role }`, même ordre que `repos`, le premier est le principal) ; rôles, alias, `guessRole`, `parseRepos`/`formatRepos`/`setRepos` du champ `dépôts: a/b (site), c/d (api)` dans `model.ts`, pastille `roleTag`.
- Cartes, ajout, menu d'un dépôt : `reposHTML`, `repoStates`, `addRepoDialog`, `repoMenu` (`page.ts`). `workRepo` (`sessions.ts`) donne le dépôt du dossier choisi d'après son `remote`.

## Onglets Site, Mobile, Serveur
- **Onglet Site** : trois sections dans `tabBody` (`page.ts`). « En local » : `src/features/projects/site.ts` (clics `data-st`) ↔ `native/Shared/Sites.swift`, pont `project.local` (`op` : état, `start`, `stop`).
- Builds (même section) : `Sites.buildables` (scripts `build`, `build:*`, `build-*`… de chaque `package.json` aux `places`, racine comprise), `Sites.build`/`stopBuild` (ops `build`, `build-stop`), un build par projet ;
- (suite) fin notifiée par `Notifier.shared.post(…, thread: "build")` (`Notify.swift`) côté Mac.
- « En ligne » = `siteHTML`/`checkSite` (`SiteCheck`, https public seulement) ; « En production » = emplacement réservé (`soonHTML`) pour le suivi VPS, à brancher sur `Servers.swift`.
- **Onglet Mobile** (Mac seulement) : `src/features/projects/mobile.ts` (`data-mb`, `css/mobile.css`, `mb-`) ↔ `native/Shared/Mobile.swift`, pont `project.mobile` (`op` : état, `probe`, `boot`, `shutdown`, `screen`, `snap`, `look`/`text`/`bar` → `tune`, `url`, `run`, `reload`, `run-stop`).
- Mobile : montré seulement si `mobile.concerns(p)` (dépôt de rôle `mobile`, ou app trouvée : `probe` une fois par session, `studio.mobile.projects`) ; `tabsOf` filtre. Nouveau framework : `apps` (détection, `places`) et `command` dans `Mobile.swift`.
- Mobile, écran : capture `simctl io … screenshot` réduite en JPEG par `shrink`, redemandée toutes les 2 s. Les agents reçoivent `Mobile.agentNote` (consigne, `Agents.swift`) si leur dossier contient une app mobile.
- **Onglet Serveur** : rendu `serverHTML`/`server` (`page.ts`) ; formulaire, clés SSH, empreinte, extensions dans `src/features/projects/infra.ts` (`data-sx`, délégués par `infra.click`).
- Utilisateur SSH : `Server.user` (passé par `-l`, prioritaire sur le `User` de `~/.ssh/config`), `Server.dest` (`utilisateur@hôte`) pour l'affichage, l'URL `ssh://` et `run.host` ; `hosts()` renvoie aussi le `User` de chaque alias.
- Côté Mac, tout `ssh` passe par `Servers.launch` (options, port, agent ; Monitor, Terminals, Agents, `ServerExtensions`) : ne plus lancer `/usr/bin/ssh` à la main.
- Clés de Studio : `SSHKeys.swift` (trousseau `app.carnet.notes.ssh`, agent privé dans `NSTemporaryDirectory()/studio-ssh-<uid>`) ; la clé privée ne traverse jamais le pont.
- **Clé à phrase de passe** : tout `ssh` tourne en `BatchMode`, une clé chiffrée non chargée dans l'agent macOS échoue en « Permission denied » ; à l'import `askPassphrase` (NSAlert) la demande, la phrase va au trousseau sous `<id>.pass`.
- `prepare` écrit la clé chiffrée dans le dossier de l'agent et passe la phrase à `ssh-add <fichier>` sur l'entrée standard (`ssh-add -` ne marche pas : l'entrée sert déjà à la clé).
- Docker et Kubernetes : `ServerExtensions.swift`, activés par `Server.ext` ; une extension de plus = une entrée dans `Servers.extensions`, `EXTS` (`infra.ts`) et ses modèles de commande. À distance, seuls `status`, `list`, `monitor`, `specs` et `ext` passent (`link.ts`).
- Fiche « Machine » : op `specs` → `Servers.specs` (script `specScript` par `sh -c`, lignes `clé=valeur` puis sections `@@…` ; hébergeur d'après la DMI ; ipinfo.io seulement avec `geo: true`, sur clic), rendue par `src/features/projects/specs.ts` (`data-hw`, mémoire par serveur, régions `PLACES`).
- **Plusieurs serveurs par projet** : le premier est sous l'identifiant du projet (UserDefaults `studio.projectServers`), les suivants sous `projet~serveur` ;
- (suite) `Servers.ref(pid, server)` donne la clé que `Shell.swift` (`sref`) passe à `config`, `status`, `terminal`, extensions, `Monitors`, `Terminals`.
- Page : chaque appel porte `server` (`infra.current(p)`, choisi par `infra.use` ; sans `server` = le premier). `set` prend `server: "new"` pour ajouter ; `test` et `hostkeys`/`trust` avec `host` travaillent sur les champs non enregistrés (`Servers.draft`).
- Barre latérale : `infra.sideServers` (liste en mémoire par `infra.list`, `infra.onChange` redessine), clic `data-pj-server` → `projectsPage.openServer`. Un agent sur serveur reçoit `server` (option `server:<id>`) ; une reprise réutilise le serveur du run d'origine.
- Choix de machine d'un agent (« Où travailler ») : `machineHTML`/`fillMachines`/`showMachine` (`sessions.ts`), rempli pour tout formulaire de `bindComposer` depuis `infra.list` (`infra.knownServers`), dernier choix par projet dans `studio.cc.machine` ;
- (suite) `[data-mac-only]` (Commandes, abonnement) masqué sur serveur.
- Le dossier distant est obligatoire à l'enregistrement (`Servers.draft`) : un serveur enregistré est toujours lançable côté config.
- VPS partagé (Salon, bouton `data-sl="vps"` → `infra.openVps`) : UserDefaults `studio.vps`, ops `vps-get/set/forget` ; apparaît dans chaque `list` sous l’id `vps` (`projet~vps` → `Servers.vpsFor`, dossier `<racine>/<nom du dépôt>`). `vpsSetup` clone le dépôt au premier run (Agents.swift).
- (suite) Défaut « Sur le VPS » : localStorage `studio.vps.default` (lu par `lastMachine`). Captures : `globalThis.__fakeVps` dans scripts/shot-pont.js. `Servers.set` refuse l’id `vps`.
