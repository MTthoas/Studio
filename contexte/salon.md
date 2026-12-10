# Salon (unique, tous projets, filtres, grille d'agents, colonne, Design, Code)

Lignes ≤ 300 car., mots-clés en tête. Champ, routage, fils, cache, bulles : conversation.md. Sous-agents, testeur, tableau : equipe.md. Lancement et consignes : agents.md.

## Structure et navigation
- **Salon** : onglet `salon` de la fiche projet, premier et par défaut si `claudeAvailable()` : `page.defaultTab()` partout, jamais `'overview'`. `src/features/projects/salon.ts` (`sl-`, `css/salon.css`, `data-sl`).
- Salon = présentation en discussion des données existantes (`team.exchanges`, tableau d'équipe, `workspace.reply`/`startAgent`, `sessions.copyAct`), sans détail technique.
- Prénoms : `persona(nom)` (principal = Moka, explorateur = Filou, relecteur = Réglisse, testeur = Griffe…).
- « Attend ta réponse » = dernier paragraphe de l'agent contenant « ? » (heuristique).
- Fiche d'un agent au clic (pastille, prénom, mention, ligne « En ce moment ») : `data-sl="who"`, `data-who` = `main` ou id du sous-agent ; `profHTML`, positions lues au clic (le rendu suivant remplace l'élément).
- Modèle/effort du champ : mêmes réglages que l'onglet Claude Code (`drafts.ofSession`/`defaults`, Auto par `autopick`), envoyés par `tune` de `workspace.startAgent`/`reply`.
- Ouvrir un fil depuis ailleurs : `salon.openThread(pid, session)` (navigation fournie par `salon.init` dans `page.init`).
- **Salon plein écran** (28 nov. 2026, « garde que la lounge, sur tout l’écran ») : `page.mount` pose `body.lounge`, ne rend que `.pj-lounge > .sl-box` (ni `.toolbar` ni `.pj-head`) ; `renderMain` (`app.ts`) retire la classe.
- Plein écran, suite : au-dessus de 900 px la barre de l'app s'efface (`css/salon.css`, fin) et `.sl-side` fait office de barre ; projet en tête (`.sl-proj`, `data-pj="proj-menu"` → `projectMenu` de `page.ts`), `body.no-side` replie `.sl-side`.
- Refusés le 28 nov. 2026 : fil d'Ariane en haut, fonds gris, bulles étroites (messages pleine largeur sous `.pj-lounge`).
- Plus de rangée d'onglets : `HIDDEN_TABS` (`salon`, `sessions`, `tasks`, `flux`) restent des adresses, le reste est sous « Outils » (`moreTabs`, `data-pj="tabs-more"`).
- Pièges de classes : `.sl-new` = entrée des blocs du fil (le bouton « Nouveau fil » = `.sl-add`) ; `.sl-bar` = jauge de consommation (la barre du fil = `.sl-top`) ; `.sl-q` pris (composeur) d'où `.sl-ask-`.
- Pleine hauteur : `.todo.pj` → `.pj-in` → `.pj-body` en colonnes flex (fin de `css/app.css`), `.pj-body > .sl-box { flex: 1 0 0 }` dans `css/salon.css` (plus de `calc(100dvh - …)` au-dessus de 720 px).
- Badge serveur de l'en-tête : `serverBadge` de `page.ts` (`infra.knownServers`) ; pont de capture : `globalThis.__fakeServer = 1`.

## Salon unique et grille d'agents (ex-Espace agents)
- **Salon unique, tous projets, avec filtres** (demande du 30 nov. 2026) : `salon.ts` exporte `setScope(pid|'')`, `openAll(mode)`, `current()` → `{pid,id,all}`, type `Mode`. Scope '' = liste mêlée À toi / Au travail / Prêts à publier / Récents ; l'ancien « un Salon par projet » n'existe plus.
- Filtre `scope` (`studio.salon.scope`) : plus de puces projets dans la colonne (doublon de la barre d'onglets du haut, déc. 2026) ; le scope se règle par la barre/les onglets (`setScope`) et ⌥0…⌥9. Filtres de fils `.sl-ft` : onglets texte sans bordure, une ligne. `select(pid, id)` active le projet du fil cliqué. « Nouveau fil » (`newThread`, ⌥N) : sans question si filtré, sinon menu « Nouveau fil dans… » (1…9).
- **Nom affiché « Agents »** (7 déc. 2026, ex-« Salon »/« Lounge ») : onglet, ligne latérale, palette, titres ; le code garde `salon`/`sl-`. Icône `agentIcon(key)` (`kit.ts`, styles `agi-` dans `css/rail.css`) au rail (zone pilot) et sur `.side-salon-top`. Ne pas confondre avec la vue `agents` = « Automatisations ».
- Rail et barre du haut (`app.ts`, 10 déc. 2026) : la zone Agents du rail ouvre le Salon tel qu’on l’a laissé (`salon.scopeOf()`), « Tous » de la barre du haut = `setScope('')`, un onglet de projet = Salon filtré (`openSideRow` → `salon.setScope`). `openThread`, `prefill` et `showPreview` recadrent le filtre sur le projet du fil.
- **Espace agents supprimé comme vue ; grille dans le Salon** (demande du 30 nov. 2026) : plus de vue `workspace` (absente de `VIEWS`, `app.ts`) ; `workspace.ts` n'est que la grille, `mount(box, {layout, auto})` posée par `syncMode` si `Mode` ≠ '1' (2, 4, Auto ; ⌘1/2/4, `studio.salon.mode`).
- ⇧⌘A (clé `SC.workspace` de `app.ts`) et la palette « Agents en grille » appellent `openSalonGrid()` = `setScope('')` + `openAll('4')`. Piège de nom : `data-act="workspace"` / `workspaceMenu` = menu du logo Studio, sans rapport avec la grille.
- Grille : 1 à 8 vues (`LAYOUTS` 1/2/3/4/6/8), chacune suit un agent (`Pane` = `{project, session, run?, sub?}`, `studio.workspace`) ; la liste de fils est celle du Salon. Touches hors champ : 1-8, C, F, X, L, R, D (diffuser), T (tableau), P (publier la copie).
- Auto (`st.auto`, `autoShow`) : chaque agent au travail reçoit une vue, 4 au plus ; une vue fermée à la main (`closePane`) reste dans `st.dismissed` tant que l'agent travaille. Disposition choisie à la main (`pickLayout`) = `st.cap` : Auto ne dépasse plus.
- Chaque vue : bandeau de la copie (`copyStrip`, gestes `copyAct` de `sessions.ts`) ; sous-agents lus par `Pane.sub` (`project subagent`, lecture seule) ; tableau d'équipe en onglets « Échanges » / « Fichiers » (`team.ts`, `tm-`).
- Fil d'une vue : `feedBlocks`/`syncFeed` (`sessions.ts`), envoi par `agent start`, `interrupt` sur ⇧⌘↵. Écouteurs sur `.aw-root`, jamais sur `#main` (partagé). CSS `aw-` : `css/workspace.css`, `.aw-embed` dans `salon.css`.
- Pièges : L cycle 1/2/3/4/6/8 sans resynchroniser les boutons de mode ; une vue sauvegardée `workspace` retombe sur l'accueil (`start`) ; `news.ts` pointe encore `{type:'workspace'}` (lien mort) ; `workspace.css` garde des règles `.aw-side`/`.mini` sans HTML.
- Barre latérale : l'utilisateur « déteste » le trait d'accent à gauche d'une ligne choisie (`inset 2px 0 0`) : fond plein `--active`, partout dans l'app.
- Mobile ≤ 719 px, Salon plein écran (`.pj-lounge`) : liste OU conversation, classe `sl-threads` sur `.sl-box` (posée au 1er montage sauf fil demandé : `asked` dans `openThread`/`prefill`), retour par `.sl-back` ; grille `sl-multi` exclue. Hors `.pj-lounge` : `.sl-side` max-height 60dvh, liste min 140px. Captures : la vue s'appelle `projets` (pas `projects`) ; pont multi-projets = copie de `scripts/shot-pont.js` hors dépôt.
- Message vocal, téléphone : micro `voice.micHTML` dans `.sl-comp-row` ; `dictate(…, onDone)` envoie à la 2e touche. Sous 720 px + `pointer: coarse` : cibles 40-44 px, Envoyer/Forcer en icônes, menus `flex: 1 1 0` (sinon Envoyer passe à la ligne), jetons `--t-*` +1 px (app.css). `.fab-mic` masqué si `.sl-box`.
- Captures iPhone : `shot.ts --mobile --size 393x852` (tactile, ×3). Piège : Chromium a `SpeechRecognition` sans préfixe, un faux doit remplacer les deux noms.

## Colonne de droite et onglets
- Bouton « Équipe » : au large masque la colonne (`sl-now-off`, retenu), à l'étroit l'ouvre par-dessus (`sl-now-open`).
- Colonne sans onglets (`colHTML`) : `.sl-team` (`nowHTML`) en haut, `.sl-tech` (`techHTML`, suivi technique sobre, classes `.lv-*` de pulse.css, `st-*`) dessous, au moins 30 % ; chacune défile seule.
- Piège : `.sl-now h4` écrase le retrait des titres de section, d'où `.sl-now .sl-tech h4`. `targetOf` retire le `cd <dossier> &&` de tête des commandes Bash (`noCd`).
- Squelette `skelHTML` pendant `opening` ou sans `d`, puis `sl-reveal` rejoue l'entrée une fois (`data-skel` sur l'aside) ; seul le chrono tourne (`syncClock`/`tickClocks`).
- Champ : `fly()` dans `send` (fantôme du texte, flèche, halo ; rien si `calm()`), voile `.sl-drop` sous `at-drop`, raccourcis `.sl-keys` masqués quand `.sl-hint` parle.
- Sans clignotement : `morphIfChanged` (`ui/kit.ts`) met `[data-sl-now]` à jour sur place (clés `data-who`/`data-k`) au lieu de `innerHTML` (sinon pastilles `.lv-dot` et visages relancent leurs animations) ; `paintIfChanged` pour le reste.
- Fils par urgence : `laneOf` (`ask`, `work`, `ready`, `done`) et `subLine` (action en cours, lue dans `S.detail`).
- Plan de l'équipe dans le fil : `planHTML` (clé `plan`, sans chrono pour un agent au travail, sinon redessiné chaque seconde).
- Colonne Équipe masquée par défaut (`TEAM_OFF` : `null` ou `'1'` = masquée, `'0'` = affichée) ; la consommation est en pied de `.sl-side` (`[data-sl-cons]`).
- **Colonne à onglets** (28 nov. 2026, option C) : `colTab` = `'team'|'code'|'look'|'mon'` (`studio.salon.colTab`, `keepTab`) ; `tabsHTML` peint `[data-sl-ctabs]` (onglets, pastilles d'équipe hors Team, bouton `data-sl="wide"`).
- Onglet « Serveur » (`mon`, seulement si le projet a un serveur) : `monitor.ts` interroge `agent server monitor` toutes les 3 s (Monitor.swift) et peint des courbes SVG (`.mn-`, fin de `salon.css`) ; case « Serveur uniquement » = `monitor.vpsOnly(pid)` (`studio.vpsOnly`), `machineOptions` retire alors « Sur le Mac ».
- Onglets, suite : `[data-sl-team]` l'équipe, `[data-sl-design]` `design.paint(…, only)` avec `only` = `'code'|'look'`, peint seulement colonne visible (`teamShown`). `showCol(r)` ouvre la colonne (overlay `sl-now-open` sous 1100 px).
- `wide` → `.sl-box.sl-wide` : colonne en absolu par-dessus la discussion (clic sur un fichier de l'arbre, Échap ferme). Largeur `--sl-rw` (`studio.salon.colw`, 300-720, poignée `.sl-colgrip`). Plus de volet Design au centre.
- Tablette/téléphone : écran logique fixe (`SCREEN` dans `design.ts`, 390×844 / 820×1180) réduit par `--dz-k` (`fit()` + ResizeObserver sur `.sl-design`, jamais agrandi), dans `.dz-fit`.
- **Poignées de redimensionnement** : `src/ui/grip.ts` (`grip(el,{axis,get,set,done,reset,sign})` + `stored`/`store` localStorage) ; aussi pour les deux terminaux (`.tmd-vgrip`, `studio.term.split`). Pendant un geste `body.grip-x/y` coupe les clics des iframes (`app.css`).

## Vue Design et onglet Code
- Vue Design : `design.ts` (`dz-`, styles dans `salon.css`), captures de `shotsOf` et aperçu du site local (`project local`) dans un cadre ; `frame-src` de `index.html` et `framable` de `Shell.swift` n'admettent que localhost.
- Design : largeur par `data-size` (un repeint rechargerait le cadre). Taille `duo` (défaut) : deux cadres, ordinateur 1280×800 (`DUO_DESK`) + téléphone ; chaque `.dz-fit[data-dev]` porte son `--dz-k` (`fitDuo` choisit `data-dir` row/col) ; entrer/sortir du duo repeint.
- Design retient l'onglet `studio.design.tab` et la largeur `studio.design.size` ; onglet jamais choisi → `shown` = site s'il tourne, sinon captures. `paint(…, work)` (`<fil>:1|0`) recharge les cadres quand l'équipe du fil s'arrête (`lastWork`).
- Piège : `.dz-fit` réduit doit avoir `justify-items: start`, sinon Chromium centre l'appareil plus large et le décale.
- Cadre `sandbox` : popups (ouvertes hors de Studio par `createWebViewWith`), `alert`/`confirm` et téléchargements permis, sinon liens `_blank` et connexions OAuth cassent la page.
- Frise des pastilles (onglets Code/Aperçu) : `.cv-strip` passe à la ligne, pastilles tronquées, une par ligne sous 520 px (`@container cv`) ; `.sl-now .lv` écrase `.cv-who` : préfixer `.cv-strip`.
- Capture Design : l'onglet Aperçu ne s'ouvre qu'au clic (`[data-sl=ctab][data-v=look]`, puis `[data-dz=size][data-v=…]`), pas par localStorage ; envelopper le pont de `shot-pont.js` pour répondre `project local` → `{live:{url:'http://localhost:N/',status:'running'}}` + petit serveur local.
- Onglet Code : `codeview.ts` (`cv-`, styles en fin de `salon.css`) ; `salon.ts` `codeIn()` lui passe copie, `stripHTML` (bande d'activité, une puce par agent), `live` (fichiers en cours d'écriture, point vert),
- (suite) contenus des Write pour les fichiers non suivis (absents du patch de `project diff`) et une signature des écritures.
- Code : relu au plus toutes les 1,5 s, `branch` si plus rien de non commité. Arbre à gauche / diff à droite (`.cv-body`), arbre au-dessus sous 720 px par requête de conteneur `cv`.
- Piège : un `overflow: hidden` sur la carte fichier casse son en-tête `sticky` (d'où `overflow: clip`). Capture : pont avec `project diff` simulé (copie de `scripts/shot-pont.js`).

## Suivi en direct, activité, suppression groupée (venus d'agents.md)
- **Suivi en direct d'une session** : `src/features/projects/pulse.ts` (`paintPulse`, appelé par `showDetail` dans `.ss-pulse`, styles `.lv-*` dans `css/pulse.css`) : bande d'état sobre (verbe + cible, chrono, compteurs, frise, derniers fichiers), `paintIfChanged`, seul `.lv-clock` tourne.
- Pulse refusé le 20 nov. 2026 : version « dopamine » (orbes, rubans, confettis), « trop enfantin ». Idem l'Activité de l'aperçu projet (`activityHTML`, `dashboard` dans `page.ts`, `css/activity.css`, `ac-`) : « trop IA, surtout les box et les icônes » → tableau typographique sans cartes ni icônes.
- Activité : séries sur un même axe de 30 jours, couleur du projet pour les commits seulement ; `data-ch` (commits, tokens, tasks, ci) = accroches de `dashboard()`.
- Lignes +/− : `ClaudeSessions.lineDelta` (`Sessions.swift`) donne `add`/`del` par action et `lines` par session ; dans `Agents.swift` (agents sur serveur) `actions` n'a que des chaînes, `add`/`del` y sont du texte.
- **Suppression groupée** (`sessions.ts`) : conversations par `cleanUp` (`data-ag="clean"`), copies par `cleanTrees` (`data-ag="clean-trees"`, ne propose que `treeIdle`) ; une copie se supprime par l'action `agent` `discard`.
- Bureau (fusionné dans l'onglet colonne `team`, plus d'onglet `office`) : `officeOf()`/`officeIn()` dans salon.ts traduisent le fil en `OfficeState` pour `office.ts` (canvas 2D, 8 sous-agents max) ; `.sl-ccol` défile scène + membres + journal `.sl-ojr` (rendu par `colHTML`). Piège : ne pas fixer la hauteur de l'hôte `.sl-office`, le canvas se dimensionne seul.
- Bureau plein écran (jeu, bouton `data-sl="play"` de l’onglet team) : module à part `office-play.ts` (open/update/close/isOpen), surcouche sur `body`, CSS `.op-` dans `css/office-play.css` ; salon.ts → `playOf`/`openPlay`, `send(texte, free)` ; `office.mount` opts `fill/pad/spots/onSpot/selected/api`.
- Bureau plein écran, pièges : clavier en capture sur `window` (chiffres lus par `e.code` pour l’AZERTY, Tab laissé natif, ← → = membre suivant) ; `PlayOut.send` rend faux si le Salon est `busy` ou sur un fil `run:` : le champ garde alors le texte.
- Bureau plein écran, données agents : `playOf` remplit `PlayMember` (modèle, tokens, fichiers +/−, mission, compte rendu, `trail` de `PlayStep`) ; `learn()` garde 216 étapes en mémoire par fil (`hist`), panneaux D/J/I/P/C = `Side`. Chronos `.op-clock` remplis par `ticks()`, sans repeindre.
- Bureau plein écran, Discussion (onglet D, ouvert par défaut) : `PlayIn.chat` = HTML d’`itemsOf` via `chatOf` (mémo sur les références `d`/board) ; `chatAct` gère copy/quote/choice ici, les autres `data-sl` sont masqués en CSS (morts hors du Salon). Débordement x : pistes `minmax(0,1fr)` sous `.op-side-b`.
- Avancement des agents dans le fil : `typing()` ajoute `.sl-trail` (sous-agents au travail via `subNow`, sinon 3 étapes précédentes, classe `past`) ; `subNow` montre l’outil, sinon le début du dernier texte du sous-agent.
- Bureau isométrique : `X(u,v)`/`Y(u,v,z)` projettent, `cube()` et `plane('top'|'fv'|'fu')` dessinent ; décor fixe peint dans `bg` par `paintBg()` (à chaque taille), tri par `u+v`. Places : constantes `COFFEE`, `LAB`, `SOFA`…, allées `CL`/`CR` dans `route()` ; vitesse `SPEED` (dalles/s). Noms et bulles dans `texts()`, écartés anti-chevauchement.
- Barre d'onglets de la colonne : `.sl-ctabs-row` défile seule, `.sl-cfaces` (visages) masqués sur `team` et sous 380 px (requête de conteneur).
- Bureau sans carte : `.of-box` n'a ni bordure ni fond ; la scène logique `W=390,H=268` (marges `OX`/`OY` serrées) remplit la largeur de la colonne. Agrandir les marges = pièce qui paraît « cloisonnée ».
- Modes du Salon : ⌥⌘1/2/4 (⌘1…⌘9 sont pris par la barre de projets).
- **Salon simplifié (7 déc. 2026, « à la openbot.run mais en mieux »)** : modes 1/2/4/Auto et vue technique dans le bouton « Affichage » (`data-sl="view"` → `viewMenu`, plus de segment) ; archiver, supprimer, VPS, consommation dans le pied replié `<details data-sl-x>` « Plus » ; nom de projet sous un fil seulement si la liste mêle plusieurs projets.
- Saisie : « Forcer » et la ligne « En file, part à la fin du tour · ⇧⌘↵ » ne paraissent que si un agent travaille et du texte attend ; ouverture d'un fil ancrée en bas sans animation (`snapUntil`/`snapWait`, borne 8 s).
- Fond du Salon plus sombre que l'app (6 déc. 2026) : variables `--frame`, `--bg`, `--surface`, `--border` redéfinies sous `:root[data-theme="dark"] body.lounge` (`css/salon.css`), thème sombre seulement.
- **Clignotements du fil** : un nœud recréé ou déplacé rejoue ses animations (chats, pastilles). `syncFeed` morphe sur place les blocs `.sl-feed` (`morphInto`, kit.ts), retire les périmés avant de placer ; clés stables (`board|auteur|hash`, `report|id`) ; liste, en-tête, filtres en `morphIfChanged`.
- **Mesure des clignotements** : pont à heure figée (`__pontNow`, shot-pont.js) ; compter `animationstart` sur `document` pendant ~9 s après l'installation : 0 attendu, même fil qui grossit.
- Étapes d’outils du fil : `actHTML`/`stepsHTML` (`.sl-tools`, `.sl-tool`, repliées au-delà de 4, diff `diffHTML` fermé). Piège : `.sl-step` et `.diff` sont déjà pris. Blocs de code et Copier : `src/ui/codeblock.ts` + `css/codeblock.css` (`[data-cb=copy]`, `data-copy`). Limite du fil : `FEED_MAX` 300, à garder égale côté Swift et server.
- **Pas fini / prêt à publier** : `laneOf` → 'ready' seulement si `unfinished(t)` vide (dernier run ni error ni stopped ; dernier marqueur du texte = « Commit: », pas « Inachevé : » ; sans marqueur, suspect seulement si Edit/Write visible). Sinon carte orange « pas fini » + « Publier quand même » (`resultHTML`).
- **Onglet Pages** (`art`, `src/features/projects/artifacts.ts`, CSS `af-`) : pages claude.ai du fil (`Detail.artifacts` lues par Sessions.swift + `AgentRun.artifacts`), montré seulement s'il y en a. Pas d'iframe : claude.ai envoie `frame-ancestors 'self'` → Ouvrir / Copier le lien.
