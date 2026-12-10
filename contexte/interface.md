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
- **Trois barres, trois questions** (refonte du 10 déc. 2026, « je me perds » ; « la double sidebar et la topbar c’est bien ») : barre du haut = quel projet (`projbar.ts`), `#rail` = quelle activité, `#sidebar` = quel élément. Grille rail | barre | liste | contenu (`css/rail.css`).
- Rail en icônes seules (10 déc. 2026, « sans texte, uniquement avec logo » ; `--rail-w: 52px`) : logo (menu Studio), zones, mise à jour, coffre, Réglages. Nom en bulle au survol : `data-tip` + `::after` (`css/rail.css`), pas de `title`. Plus de recherche au rail : elle est dans la barre du haut.
- Zones `ZONES` (`app.ts`) : `home` Accueil, `pilot` Agents, `proj` Projet, `write` Notes, puis `stats` Activité, `more` Plus. `zoneOf(vue)` prend la vue entière : un projet sur l’onglet `salon` = `pilot`, sur une autre page ou sans projet = `proj`. `planner`, `claude` = `pilot` ; `tasks`, `trash`, `graph` = `write`.
- Barre latérale par zone (`renderSidebar`) : `write` = Nouvelle note, Notes + arborescence, Journal, Tâches, Tags, puis « Ranger » (Graphe, Éphémères, Corbeille) ; `proj` = pages du projet par famille (`projectsPage.sideTabs`, serveurs sous Serveur, terminaux), ou liste des projets sans projet choisi ; `more` = `MORE_CATS`.
- Zones sans barre (`side: false`, `body.side-none`) : Accueil, Agents (le Salon apporte sa liste de fils ; Planification s’ouvre par l’horloge `.sl-sched` de cette liste et revient par `data-act="to-agents"`), Activité, Réglages.
- `pickZone(k, ancre)` : Agents et Projet gardent le projet en cours (`contextProject`) ; Projet rouvre la dernière page du projet (`projTab`, `studio.proj.tab`) ; Activité la dernière de ses deux pages (`statsLast`). « Plus » n’est pas une page : menu `plusItems` ; la zone affichée est toujours celle de la vue (plus de `zonePick`).
- Activité : `dashboard` et `usage` reçoivent `statsCrumb` à la place du fil d’Ariane (sélecteur `.tb-seg`, `data-view`).
- Icône Agents = tête de chat (10 déc. 2026, « enlève le robot et mets un chat ») : `agentIcon(clé)` (`kit.ts`), silhouette `CAT_HEAD` de `catface.ts`, styles `agi-` dans `css/rail.css` ; aussi dans la barre d’onglets du téléphone.
- En-têtes (`.toolbar`, `.list-head`) sans filet, titre `.crumb-cur` en 600 (`css/rail.css`). Re-cliquer la zone ouverte replie/rouvre la barre (`ui.side`). Sous 900 px, rail + barre = un seul tiroir.
- Projet = pastille (projets.md). `.side-item::before` est pris par l'animation de sélection de `css/motion.css`. Les fils d'un projet ne sont plus dans la barre latérale : ils sont dans le Salon, les agents au travail en pastille verte au rail et dans la barre du haut.
- Jauge CPU/GPU de la barre du haut : `.pb-sys` (`projbar.ts` `paintSys`, `css/projbar.css`), lue par `integrations/sysmon.ts` via le pont `system.stats` (Swift `SystemStats.swift`, service `systemStats`, Mac lié `REMOTE_ALLOWED`) ; masquée sans machine. Icône Agents : `agentIcon(clé)` (`kit.ts`), une clé par emplacement.
- `ui.moreOpen` et `data-act="more-views"` ne servent plus. Piège : `data-act="more"` est déjà le menu « Plus d'actions » d'une note.
- **Couleurs** : icônes neutres au repos (`css/sidebar.css`), blanches au survol/sélection (plus de teinte par zone, `SIDE_HUE` retiré) ; seule l'icône Agents du rail est violette quand sa zone est choisie.
- Le vert est réservé aux compteurs d'agents au travail (25 nov. 2026, « couleurs mal pensées »).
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
- Barre de projets (`src/features/projbar.ts`, `css/projbar.css`) : « Tous » en tête (`data-pb-act="all"` → `openAllProjects` : fils de tous les projets, ou liste des projets en zone Projet), puis 8 projets récents en onglets glissables, ⌘1…⌘9, ⌃Tab ; à droite la recherche `.pb-open` (seule entrée, ⌘K) et CPU/GPU.
- Clic sur un onglet = `openProjectHere` : en zone Projet, la même page pour ce projet ; ailleurs, ses fils (Salon filtré).
- Téléphone, barre d'onglets : `.tabbar` (≤ 640 px) insérée à l'init dans `src/app.ts` (`TABS`, `tabbarHTML`, `syncTabbar` appelé par `renderSidebar` et `toggleSidebar`) ; Agents ouvre le Salon « Tous » via `openSideRow`, Menu = `data-act="sidebar"`. Cachée si `body.pane-main` ou fil du Salon ouvert ; `#app` réserve `--tabbar-h`.
- Téléphone, tailles : `@media (max-width: 719px) and (pointer: coarse)` (app.css et salon.css) monte `--t-1..4`, `.icon-btn` 40, `.btn` 40, `.side-item` et `.sl-row` 44-48 ; CPU/GPU de la barre de projets masqués ≤ 640 px.
