# Interface (i18n, barre latérale et rail, fond, mouvement, CSS, réglages, icônes)

Colonnes et onglets du Salon : salon.md. Goûts de l'utilisateur : voir aussi agents.md (pulse : salon.md).

## Langue et principes
- **Langue (anglais par défaut)** : le code reste en français ; `src/ui/i18n.ts` traduit le DOM à la volée (MutationObserver) depuis `src/ui/i18n/dict-{a,b,c}.ts` (clé = texte d'un nœud entre deux balises ou valeur de title/placeholder/aria-label/alt/data-tip, variables en `{0}`).
- i18n remplace `fr-FR` des dates/nombres par `en-GB`, ne touche ni `.md`, `code`, `pre`, champs, `[contenteditable]`, `[data-no-i18n]`, ni un texte égal à un titre de note (`i18n.guard`). Tout nouveau libellé = une entrée de dictionnaire.
- Piège : comparer un texte déjà posé avec `i18n.t(texte)`, jamais avec le français brut (sinon réécriture à chaque appel). Hors DOM (notifications) : `i18n.t`.
- Réglage `localStorage studio.lang` (Réglages → Apparence, recharge la page) ; la page l'envoie au Mac par le message `lang` (UserDefaults `studio.lang`, menus de `native/macOS/main.swift`).
- **« Au plus simple »** (23 nov. 2026 : « trop de données affichées ») : par défaut une vue montre l'essentiel sur une ligne ; le reste se replie (menu « … », `<details>`, « Plus »), un bloc vide ne s'affiche pas.
- **Goût constant** : sobre, neutre, outil de travail ; ni cartes à icône teintée, ni dégradé, ni halo, ni animation démonstrative.
- Nuance du 23 nov. 2026 (explicite) : « du motion design, beaucoup, pour les interactions » et un fond d'environnement : le mouvement est bienvenu quand il accompagne un geste (transition, glissement, retour d'action), pas en décor gratuit.
- **Textes** : apostrophe typographique `’` dans les chaînes TypeScript, et `esc()` sur toute donnée insérée dans du HTML.

## Barre latérale et rail
- **Menu « Studio ▾ »** (dans la fenêtre) : `src/app.ts`, `workspaceMenu`. À ne pas confondre avec le menu **Studio** de la barre de menus macOS : `buildMenu` dans `native/macOS/main.swift`.
- **Double barre** (25 nov. 2026, « double Sidebar, espace optimisé, minimaliste ») : `#rail` (`index.html`, `renderRail` dans `app.ts`, grille à 4 colonnes rail | barre | liste | contenu dans `css/rail.css`) porte logo (menu Studio), recherche, zones, mise à jour, coffre, Réglages.
- Zones `ZONES` : Accueil, Écrire, Piloter, Plus ; `zoneOf(vue)` via `ZONE_OF`, le reste = Plus. `renderSidebar` ne rend que la zone ouverte (`zone()` = `zonePick`, posé par « Plus » sans changer de vue, vidé par `setView`, sinon `zoneOf`).
- Contenu : « Écrire » = Notes + arborescence, Journal, Éphémères, Tags ; « Piloter » = Salon, Planification, Projets et leurs fils ; « Plus » = Extensions puis `MORE_CATS` en `.side-cat`.
- Chaque zone ouvre sur une ligne `.side-new` (« + Nouvelle note » `data-act="new"`, « + Nouveau projet » `data-act="pj-create"` → `projectsPage.createDialog`), puis des intitulés `.side-cat` (action à droite `.side-cat-act`, ex. « Tous les projets » `data-view="projets"`).
- Projet = pastille (projets.md) ; ses fils/onglet/serveurs dans `.side-kids` (helper `kids()`), arborescence tracée en CSS (`::before` vertical, `::after` coude, fond de sélection décalé) ; `.side-item::before` est pris par l'animation de sélection de `css/motion.css`.
- En-têtes (`.toolbar`, `.list-head`) sans filet, titre `.crumb-cur` en 600 (`css/rail.css`). Zone sans liste (Accueil, Réglages) → `body.side-none`, colonne à 0. Re-cliquer la zone ouverte (`pickZone`) replie/rouvre (`ui.side`). Sous 900 px, rail + barre = un seul tiroir.
- Rail, zones `dash` (Tableau de bord, `features/dashboard.ts`) et `usage` (Utilisation, `features/usagepage.ts`), sans seconde barre ; `renderRail` pose `.sel`/`aria-current` sur les boutons en place (HTML sans `sel`, sinon tout le rail est reconstruit à chaque vue) ; fond choisi en `::before`, groupe `rail` de `motion.ts`.
- Jauge CPU/GPU de la barre du haut : `.pb-sys` (`projbar.ts` `paintSys`, `css/projbar.css`), lue par `integrations/sysmon.ts` via le pont `system.stats` (Swift `SystemStats.swift`, service `systemStats`, Mac lié `REMOTE_ALLOWED`) ; masquée sans machine. Icône Agents : `agentIcon(clé)` (`kit.ts`), une clé par emplacement.
- `ui.moreOpen` et `data-act="more-views"` ne servent plus. Piège : `data-act="more"` est déjà le menu « Plus d'actions » d'une note.
- **Couleurs** : icônes neutres au repos (`css/sidebar.css`), couleur au survol/sélection ; teinte par zone `SIDE_HUE` (`app.ts`, `--ic` sur `.side-item` ; `'accent'` = `var(--accent)`, sinon `--c-<teinte>`) : Accueil accent, Écrire ambre, Piloter violet, reste gris.
- Le vert est réservé aux compteurs d'agents au travail (25 nov. 2026, « couleurs mal pensées »). Icône de Piloter : `star` (`I` de `src/ui/kit.ts` ; `sparkle` y est une bulle de discussion, gardée pour `.side-salon-top`).
- **Salon dans la barre** : `.side-salon-top` toujours en tête de « Piloter », nomme son projet (`.side-ctx`) ; sous chaque projet, ouvert ou non (25 nov. 2026) : ses fils (`.side-talk`, `side-sub2` ; `sessions.sideSessions` = 5 plus récents + au travail, en PR, ouvert ;
- (suite) cache `known`, `preload` au plus toutes les 30 s).
- Sélection du Salon : seulement si le fil retenu (`salon.chosenThread`, jamais vidé) n'est pas listé dans `sideSessions`. Puis l'onglet ouvert sous le projet ouvert.
- **Sections** : `renderSidebar` rend des sections repliables par `sideFold` (classe `open` + `inert`), rejouées après repeint par `setFold` ; `preSelect` marque la ligne dès `pointerdown` ; `setView` n'attend `flushAll` que s'il y a des écritures en attente.
- **Menu des lignes de projet** (projet, conversation, sous-agent, serveur) : « … » `[data-side-more]` au survol ou clic droit → `sideRowMenu` (`app.ts`) ; celui d'une conversation est `sideMenu` (`sessions.ts`, renommer = `titles[id]` avec `n: 1e9`, jamais renommé ensuite par l'IA).
- **CSS de la barre** : `css/sidebar.css`, sélecteurs préfixés `:root #sidebar` (importé avant `app.css`). Sections repliées restent dans le DOM (`inert`, grille 0fr→1fr) pour animer l'ouverture.
- **Clics** : une seule écoute déléguée, `onClick` dans `app.ts`, qui lit `data-act`, `data-open-conn`…
- **Réglages** : `src/features/hub.ts`. `TABS`, `TAB_BODY`, `hub.openConnections('<onglet>')`. Onglets : `coffre`, `ia`, `consignes`, `linear`, `github`, `extensions`, `appareils`, `apparence`, `donnees`, `maj`.

## Fond, mouvement, chat, icônes
- **Fond** : `ui.backdrop` `plain` (uni, défaut voulu : « laisse en uni ») | `sky`, qui ne vaut que si `localStorage studio.backdrop.v3` existe (posé par `setBackdrop`, donc par un choix après le 23 nov. 2026) ; posé en `data-backdrop` par `applyTheme` (`app.ts`) et `boot.ts`.
- Fond : `src/ui/sky.ts` (ciel de pixels → `--sky`), `css/sky.css` (cadre sous `:root:not([data-backdrop="plain"])`, barre latérale toujours sombre et voilée). Refusés le 23 nov. 2026 (« j’aime pas du tout », « remets comme avant ») : paysage « Horizon » et « Mon image » ; ne pas les reproposer.
- **Mouvement** : `src/ui/motion.ts` + `css/motion.css` (`motion.init()` au démarrage, `motion.view(#main, type, projet)` en fin de `render()` ; niveau `full|subtle|off` dans `localStorage studio.motion` → `data-motion`, Réglages → Apparence).
- Attributs `data-mo="in|list|count"`, `data-mo-key` (l'entrée ne se joue que pour une clé nouvelle : les repeints `paintIfChanged` ne doivent rien rejouer).
- `motion.css` redessine les `.sel` (barre latérale, onglets, segments, palette) par pseudo-éléments : ne pas les restyler dans `app.css`. Ne pas envelopper `render()` dans `motion.transition` (callback asynchrone : les appelants qui attendent `setView` casseraient).
- **Fil d'Ariane** : `crumb` dans `app.ts` (passé aux pages via `app.crumb`) ; il porte le chat décoratif `src/ui/cat.ts` (`html(clé)`, `init()` : regard qui suit le pointeur par `--cat-x/--cat-y`, saut au clic, sommeil après 45 s, classes `asleep`/`hop`/`perk`) + `css/cat.css`.
- Chat : SVG en parties animées, coupé sous `data-motion` `subtle`/`off` ; assis sur le filet du bas de `.toolbar`, au bord droit (`.toolbar:has(.crumb-cat)` lui réserve la place). Refusé : chat pendu à gauche par les pattes. En capture : `transform: scale(7);
- (suite) transform-origin: 100% 0` sur `.toolbar`.
- **Icônes** : table en tête de `src/ui/kit.ts` (`icon('nom')`).
- **Rendus périodiques** (barre latérale, liste, `#plug-side`, listes d'agents, notifications) : `paintIfChanged(el, html)` (`kit.ts`) n'écrit que si le HTML change (focus, survol, défilement gardés) ; un `innerHTML` direct force simplement le rendu suivant.
- Clignotement, piège : un bloc redessiné relance ses animations CSS sans fin (pastilles, roues) ; `inPhase` (`motion.ts`, dans `flush`) les recale sur l'horloge du document. Accueil : `home.mount` est rejoué à chaque `store.onChange`, d'où `paintIfChanged` + sections Docker/boutiques gardées dans `slots`.
- **Fluidité** (`motion.ts`) : le scroll ne relit les indicateurs que si la zone défilée en contient un (`tracked`) ; les mutations dans `.sl-feed` (`LIVE`) ne marquent pas `slideDirty`. `store.onChange` repeint barre et liste une fois par image (`sideSoon`, `app.ts`).
- Toute relecture en boucle saute ses appels au Mac quand `document.hidden` (sauf Linear et GitHub, qui nourrissent automatisations et notifications).
- Éditeur : aperçu différé en mode Écrire (`schedulePreview(délai)`), sous-notes et rétroliens refaits seulement quand l'index change (`linksCache`, `app.ts`).
- **Schémas** : `src/lib/diagram.ts` (`fence(lang, code)` → `<figure class="dg">` SVG ou `null`, `css/diagram.css`) rend ```mermaid/```mmd (flowchart, sequence, state) sans dépendance ; fence par défaut de `renderMarkdown` (rien à brancher dans `answerHTML`), aussi par `hub.fenceFor` (notes).
- Schémas : animés au premier rendu seulement (cache, `dg-still`) ; copier une réponse passe par `plainText(md)`, qui rend la source du schéma.
- **CSS** : un fichier par domaine importé en tête de `css/app.css` (groupé par esbuild ; nouveau fichier, ex. `css/commerce/*.css`, = `@import` en tête : `news.css`, `pulse.css`, `activity.css`, `team.css`, `noteseal.css`), `motion.css` toujours en dernier.
- (suite) Pas de classe `run` : elle heurte le toast `.run`.

## Planification (vue `planner`)

- **Fichiers** : `src/features/planner.ts`, préfixe `pl-`, `data-pl`, `css/planner.css`. File de consignes d'agents dans `localStorage['studio.planner']` au format `{jobs, rules}`.
- **Minuteur** : celui de `init()` (60 s), app Mac locale seulement. `add(job)` dépose une consigne depuis une autre vue ; `onChange` notifie. Lance par `workspace.startAgent`.
- **Piège deux fenêtres** : le store est relu de localStorage avant chaque marquage ; le créneau est marqué AVANT l'appel au pont.
- **Créneau** : `nextSlot` = dichotomie sur `ai.lastSlot`.
- **Distinct des automatisations** : celles-ci (`hub.tick`) restent l'IA de Studio avec ses outils de notes.
- Barre de projets (`src/features/projbar.ts`, `css/projbar.css`) : 8 projets récents en onglets glissables (MIME `application/x-studio-tab`), ⌘1…⌘9 (⌘9 = dernier), ⌃Tab/⌃⇧Tab ; ⌘K ouvre la palette (Projets, fils du Salon, Récents).
- Téléphone, barre d'onglets : `.tabbar` (≤ 640 px) insérée à l'init dans `src/app.ts` (`TABS`, `tabbarHTML`, `syncTabbar` appelé par `renderSidebar` et `toggleSidebar`) ; Agents ouvre le Salon « Tous » via `openSideRow`, Menu = `data-act="sidebar"`. Cachée si `body.pane-main` ou fil du Salon ouvert ; `#app` réserve `--tabbar-h`.
- Téléphone, tailles : `@media (max-width: 719px) and (pointer: coarse)` (app.css et salon.css) monte `--t-1..4`, `.icon-btn` 40, `.btn` 40, `.side-item` et `.sl-row` 44-48 ; CPU/GPU de la barre de projets masqués ≤ 640 px.
- Rail : zones avec nom sous l’icône (`.rail-lb`, `--rail-w: 68px`), recherche et pied en icônes seules ; libellé = `ZONES[k].label`.
