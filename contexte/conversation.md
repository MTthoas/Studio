# Conversation du Salon (champ, routage, fils, cache, bulles, cartes, prénoms)

Structure, filtres, colonne, Design, Code : salon.md. Lignes ≤ 300 car., mots-clés en tête.

## Champ, routage, fils
- Champ du Salon : `compose.ts` (`@` agents, `[[` notes, `/` commandes ; menu `.sl-ac`, touches prises sur le champ avant le Salon). `linkedNotes` → `noteseal.seal` → `startAgent`/`reply(…, sealed)` (`workspace.ts`).
- **Skills** = notes `#skill` (`SKILL_TAG`, `skills()`), insérés par `/` ; pas ceux de `.claude/skills` (agents lancés avec `--setting-sources ""`, `Agents.swift`).
- Machine d'un nouveau fil : `select[name=machine]` (`machineOptions`/`keepMachine` de `sessions.ts`) → `startAgent(…, where)`.
- **Routage des modèles** (`autopick.ts`) : `pickFor` rend un niveau (`Tier`), `routes()` donne son modèle (localStorage `studio.orchestrator.routes`, fenêtre `routesMenu` du Salon).
- Routage, suite : `uiTask` = 2 impose le niveau `ui` et ajoute le spécialiste `designer` (`autoteam.ts`, `PRESETS`, persona « Mochi »). Un moteur de plus (Gemini…) demande un lanceur côté Mac : `Agents.swift` ne lance que `claude`.
- Routage, bug : signalé (`BUG`) sans trace → `deep`/élevé (enquête), avec trace → `standard`/élevé ; réponse courte ou « ok » dans un fil → `keep` : `resolved` (`salon.ts`) n'envoie aucun modèle (« modèle du fil »).
- Doublon fils Salon / barre latérale (26 nov. 2026) : `.sl-side` du Salon est toujours là (recherche `[data-sl-q]`, filtres `[data-sl-filt]` Tous/En cours/À toi/Terminés/Archivés, `/`, ⌥N, ⌥↑/↓, clic droit = `sideMenu` de sessions.ts).
- La barre latérale (`sideSessions`) ne garde que les fils actifs (au travail, ouvert, copie à relire, PR). Archiver = `src/features/projects/archive.ts` (localStorage `studio.salon.archived`, rien n'est effacé, `onChange` repeint barre et Salon).
- « Supprimer des fils… » = `cleanUp` de sessions.ts. Une ligne `.sl-row` est un `div` (`.sl-pick` + bouton `.sl-x`), pas un bouton.
- **Agent au travail / « Moka écrit… »** : `working(s, runs)` de `sessions.ts` (Salon `threads`, barre latérale `sideSessions`, grille) ; le statut des runs Studio fait foi.
- `Session.live` (journal modifié < 45 s, `Sessions.swift`) ne compte que sans run connu ou après la fin du dernier. Piège : `s.live` seul laissait l'agent « au travail » 45 s après son tour.
- **Salon `threads()`** : un fil dont le dernier mot est une question (`asks`) passe de « au travail » à « à toi » sans attendre la fin du processus (~1 min après le texte).
- **Silence des agents** : consigne `intro` (`Agents.swift`, `defaults`) : dire ce qu'ils font avant une série d'actions ; `typing()` (`salon.ts`) ajoute « · N actions » depuis leur dernier message.

## Consommation, cache, relecture
- Consommation : `.sl-cons` en pied de colonne (`consHTML`, 3ᵉ argument de `colHTML`, hors de `.sl-team`) = tokens du fil puis compteurs `quota.sources()` « claudecode » (5 h, semaine, semaine · modèle ; % + `resetIn`), bouton `data-sl="limits"` → `quota.limits('enable')`.
- (suite) Pas de limite journalière chez Claude.
- Capture avec limites : copier `scripts/shot-pont.js`, faire rendre à `claude limits` `{enabled:true, windows:[{key:'five_hour',pct,resetsAt(s)}]}`.
- Tokens du fil : `useHTML` (`<details class="sl-use">`, ouvert retenu par `useOpen` via `toggle` en capture dans `mount`) + fait « Tokens écrits » dans `profHTML`.
- Le journal de session ne compte que l'agent principal (`tokens` de `agent show`) ; chaque sous-agent a le sien : `tok` (détail, `subSummary` dans Sessions.swift, Mac récent) sinon `tokens` (écrits seuls). Lus = entrée + écriture en cache.
- Durées : `took`/`mainTook`/`subTook` (colonne « durée », fait « Durée »). Relectures du cache jamais montrées (tarif réduit), ni ici ni dans sessions.ts.
- Cache Salon : état par projet en mémoire (`states`) + instantané localStorage `studio.salon.cache` (LRU 6 projets, ~1,2 Mo, écrit 5 s après un rafraîchissement et à `pagehide`) ; fil choisi `studio.salon.chosen` ; brouillons via drafts.ts, clé `salon:<fil>`.
- Agents du Salon lancés avec `tune.voice: 'chat'` → `AgentTuning.chat` (Agents.swift) ajouté au prompt système : effet seulement après reconstruction de l'app Mac.
- Messages découpés en bulles par `talk()` ; seuls les blocs dont la `data-k` est nouvelle reçoivent `sl-new` (clé stable = pas de rejeu).
- Envoi optimiste : `pend` (réponses), `opening` (nouveau fil), `woke` (agent montré au travail 45 s), `hurry()` relit à 0,9 s pendant 20 s ; un `me|p|…` remplacé par sa version Mac ne se réanime pas.
- Simuler un délai dans `shot.ts` : surcharger `window.webkit.messageHandlers.carnet.postMessage` dans un `js=` et répondre via `window.carnet.reply({ok,id})`.
- Relecture : boucle `setTimeout` (`start`, 1,2 s si le fil ouvert travaille, sinon 2,5 s) ; `refreshOnce` n'attend que `agent list` + la conversation ouverte, le reste (sessions 30 s, copies 15 s, tableau) passe par `inBackground(clé, lecture)` puis repeint.
- `fetchThread` lit un fil au clic et au survol. `rich()` mémorise le Markdown rendu. Lignes de fils animées en FLIP (`rowTops`/`glide`).
- Fils de conversation, réactivité : un message s'affiche aussitôt par `src/features/projects/echo.ts` (`add` avant l'appel, `sent`/`drop` après ; `pending(session, actions, waiting)` le retire quand une demande au même texte paraît dans le journal).
- Echo branché dans `feedBlocks` (onglet Claude Code, grille du Salon), repeint sur `echo.onChange` ; le Salon a son propre mécanisme (`pend`/`opening`).
- Entrées `fx-send`, `fx-reply`, `fx-in`, `fx-landed` jouées par `syncFeed` sur les seuls blocs nouveaux, sauf `.sl-feed` (le Salon pose ses `sl-new`) ; `css/feed.css` ; `motion.ts` ignore les fils `data-fx-feed` (sinon tout joué deux fois).
- **Écho d'envoi hors Salon** : `echo.ts` (`add` → id, `sent`/`drop(id)`, `pending(session, actions, attente)` appelé par `feedBlocks(…, session)`) ; `onChange` redessine dès l'ajout, donc poser `stick`/`sticky` AVANT `add`.
- Écho, suite : `move(de, vers)` pour un nouvel agent (clé `launch` / `wait:…` puis id de session), `awake`/`active`, `hurry(fn)` un seul minuteur, fonction stable ; `.ss-fire` = rebond du bouton d'envoi.

## Bulles, messages, cartes
- **Bulle de mes messages** : `.sl-msg.me .sl-bd > :not(header)` dans `css/salon.css`, teinte `--c-indigo` à 16 % (l’`--accent` orange refusé le 28 nov. 2026) ; bulles des agents = `--hover`. Sans fil simulé : injecter des `.sl-msg.me` par `js=` dans `shot.ts`.
- **Questions à choix** : l'agent finit par des blocs ```studio-question <question> + lignes « - choix — précision » (format dicté par `AgentTuning.chat`, donc Salon seulement).
- `src/features/projects/choices.ts` (`parse`, `html`, `pick`, `answers`, `restore`, `key`) les retire du texte dans `talk` et en fait des radios `.sl-ch` (`aria-checked`, 1…6, flèches), actifs dans le seul message `.sl-msg.ask` ; une question part au clic, plusieurs via `.sl-ask-go`. Pont de capture : `globalThis.__fakeAsk = 1`.
- Choix cochés : gardés dans `picks` (clé `data-sig`), remis par `choices.restore(feed)` après `syncFeed` (un bloc redessiné perdait la sélection). `.ask` posé dès `ask`, même fil encore `work` (~1 min). `talk(t, reply)` coche la réponse donnée (`.was`).
- Choix : style neutre (bordure `--border-2`, pas d'orangé : demandé le 28 nov. 2026) ; question et choix en `data-no-i18n` (sinon « On part sur quoi ? » devient « On is on its way to quoi »).
- Fil : `.sl-feed > * { flex-shrink: 0 }` (sinon `.sl-msg`, overflow hidden, est écrasé et coupe ses boutons) ; `pin(feed)` garde le fil en bas quand le champ grandit (ResizeObserver).
- Capture d'un fil à questions : note avec bloc ```projet par `__studio.store.createNote`, puis `app.setView({ type: 'projets', project: id, tab: 'salon' })` et clic `.sl-row[data-id^='0c5d9e41'] .sl-pick`.
- **Carte « prêt à publier » / état du fil** : `resultHTML(t, d, ask)` et `laneOf` (via `waits`) de `salon.ts` ne proposent jamais de publier tant que la dernière réponse pose une question (`asks`), même avec une ligne « Commit: ».
- `paint` fait défiler jusqu'à la carte `[data-k="result"]` quand elle apparaît ou change d'état (`resSig`), même fil remonté. Capture : `scripts/shot-pont.js` avec session `live: false`, run `done`, dernière action `text`, et `agent publish` / `agent job` simulés.
- **Piège classe `ask`** : la fenêtre « Demander à l'IA » (`hub.ts`, `modal({ cls: 'ask' })`) est stylée `.modal.ask` dans `css/app.css` ; une règle `.ask` nue étirait `.sl-dot.ask`, `.sl-msg.ask`, `.sl-mem.ask`. Toujours préfixer les classes génériques par leur composant.
- **Prénoms** : seul l'agent principal s'appelle Moka. Un sous-agent de type vide ou générique (`GENERIC` : general-purpose, claude, fork…) passe par `helper()` (prénom de `NAMES` dans l'ordre, rôle « renfort »), sinon « Moka a confié … à Moka ».
- **Renommer un agent** : crayon `data-sl="rename"` de la fiche → `renameAgent(base)` ; localStorage `studio.salon.names` (prénom d'origine → choisi, tous fils), appliqué par `alias()` à l'affichage seulement : `byBase` et le chat (`Who.look`) gardent le prénom d'origine.
- Piège : `.sl-x` des lignes de fils est absolu et invisible hors survol, la fiche le recadre (`.sl-prof header .sl-x`).
- Profils = chats : `src/ui/catface.ts` (`face(prénom, humeur, {look})`, `css/catface.css`, `cf-`). Balisage indépendant de l'humeur (seule la classe `cf-<humeur>` change) ; boucles seulement sous `.cf-live` ou au survol, `.cf-hop` = un saut.
- Chats en silhouette (tête seule, dégradé oklch tiré de `--c`, sans fond) : ids de dégradé/masque uniques par rendu (`uid`), sinon les chats partagent la couleur du premier. Liseré d'état en `vector-effect: non-scaling-stroke`, épaisseur fixe en px.
- Chats : silhouette assise d'un seul aplat comme le chat du fil d'Ariane, cadrée en icône (grosse tête ; demande du 24 nov. 2026), sans rond : `.sl-av:has(> .cf)` retire fond et `overflow` ; seule l'initiale « T » garde son rond. `.sl-av` doit avoir une taille.
- **Conversations Codex** (OpenAI) : `native/Shared/CodexSessions.swift` lit `~/.codex/sessions` (ou `$CODEX_HOME`), ids préfixés `codex:`, `sub` = sous-projet (dépôt ou sous-dossier du cwd), `origin` CLI/VS Code/App.
- Codex : renvoyées à part dans le champ `codex` de `project sessions` (seul le Salon les montre), détail par `project session`, reprise par `project codexOpen` (`app: terminal|app`, `codexScope` dans Shell.swift).
- Codex, front : `isCodex`, filtre `codex` groupé par `sub`, `.sl-tag`/`.sl-codex` (composeur masqué). Pont de capture : 3 fils Codex. Piège : `standardizingPath` change `/private/tmp` en `/tmp`, à appliquer aux racines comme au cwd.
- Livraison dans le Salon : `salon.resultHTML` d'une copie fusionnée appelle `flux.deliveryHTML` (voir projets.md). Carte de publication : `pubcard.ts` (voir agents.md) ; par copie, mais `pubcard.shown` la range dans `pubcard.past` dès que branche, commit ou changements bougent : plusieurs PR par fil, PR lue par branche (`w.pr = pulls.get(w.branch)`), « PR précédentes » repliées (`prsHTML`, + `w.history`).
- Portier (`src/features/projects/porter.ts`, appelé par `doorman()` dans sessions.ts) : lit chaque message en attente, le classe et le route vers le principal par défaut via `agent board {to}` ; `to` passe par `slug()` car le pont Swift n'accepte que `[a-z0-9-]` (sinon « tous »). Test : `node scripts/porter.test.ts`.
- Messages forcés : sans couper le tour. `porter.force()` enveloppe (`<portier id="f-…">…</portier-message>`) et le front envoie `inject`/`target` ; Agents.swift poste dans la boîte `/boite/` d'AgentGuard, lue par les hooks PostToolUse (additionalContext) et Stop (block).
- (suite) Le journal ne le consigne pas en demande : Sessions.swift `forced()` repère le marqueur ; `porter.unwrap()` le retire à l'affichage. Lettres non lues en fin de tour : remises en file. Boutons « Forcer » : Salon (⇧⌘↵), sessions.ts, Espace agents.
- Forcer un message déjà en file : `sessions.forceQueued(pid, q)` (porter.force puis `agent forceQueued`, Agents.swift : retiré de la file, posté à la boîte avec ses images, remis en tête + `flushQueues` si la boîte s'est fermée). Bouton seulement si tour en cours et pas `sealed` (exposé par `agent list`). Pont de capture : `__fakeQueued = 1`.
- Bouton « Forcer » d'un message en file : `.q-force` (app.css), texte sans icône (l'éclair a été refusé le 10 déc. 2026), dans l'en-tête ; Salon via `msgHTML({act})`, gabarit 16 px du `.sl-tag`. Piège : estomper `.sl-bd > *` rend visible `.sl-acts` (l'exclure).
- Modèle en cours de fil : un message en file garde son `model/effort` (`Queued` dans Agents.swift, repris par `flushQueues`) ; l'Espace agents a un `select.aw-model` par fil, enregistré via `saved.setSession`.
- Pli « Lire la suite » qui se referme, bloc redessiné à chaque relecture : `catface.face` met un id SVG neuf par rendu ; `drawKey` (`kit.ts`) les neutralise avant toute comparaison de HTML (`paintIfChanged`, `morphIfChanged`, `syncFeed`). `syncFeed` garde aussi les `<details>` nichés ouverts.
