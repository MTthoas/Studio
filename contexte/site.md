# Site vitrine (`site/`, maquette, direction visuelle, refus)

L'app elle-même : interface.md. Captures de l'app : tests.md.

## Structure
- **Site vitrine** : `site/` (statique, sans build, sans bibliothèque, CSP sans style ni script en ligne et sans autre domaine : pas d'attribut `style=""`, les effets passent par des classes et `style.setProperty`). Ni dans `dist/` ni dans l'app.
- `npm run site` le sert ; `.github/workflows/pages.yml` le publie sur GitHub Pages (sous `/Studio/` : garder tous ses chemins relatifs). Chiffres et promesses reprennent le README, à garder alignés.
- Bilingue : `index.html` en anglais (base), `fr.html` en français, mêmes `data-*` à garder alignés ; lien `a.lang` dans la nav, choix en `localStorage studio.site.lang` (redirection dans `boot.js`), chaînes de `site.js` dans `TXT` par langue.
- Fichiers : `index.html`, `fr.html`, `site.css`, `site.js`, `sea.js`, `boot.js` (chargé en tête, pose `js` et `calm` avant le premier affichage), `maquette.css`, `fonts/` (Inter, copie de `fonts/`, et JetBrains Mono ; licence `fonts/OFL.txt`).
- **`site-v1/`** (racine, ni publié ni servi par `npm run site`) : version d'avant le « très clean », gardée à la demande de l'utilisateur : mer en grain (shader `sea.js`, logo en balise sur l'horizon), scène 3D des agents épinglée au défilement, GSAP et Lenis (`vendor/`).
- (suite) À supprimer seulement s'il le demande. Voir : `python3 -m http.server 4322 -d site-v1`.

## Maquette (répliques de l'app)
- **Écrans de l'app** : jamais inventés (un faux tableau de bord a été jugé « un mensonge »).
- (suite) Ce sont des répliques `.studio` dans `site/maquette.css` : jetons, dimensions, classes recopiés de `css/app.css`, structure des vues (`src/app.ts`, `features/home.ts`, `tasks.ts`, `board.ts`, `projects/sessions.ts`), icônes de `src/ui/kit.ts` en `<symbol id="s-…">` ;
- (suite) à réaligner quand l'app change.
- Schémas (`.wt`, `.link`, `.code`) dessinés avec les jetons du site, pas comme des écrans. Tout imbriqué sous `:is(.studio, #studio-scope)` pour battre `site.css`, qui partage des noms (`.btn`, `.seg`, `.bar`, `.kb`) ;
- (suite) teintes par `.h-*` (CSP), thème sombre par `.studio.dark`, pas de contrôles réels (`span`, `i.cb`).
- Répliques dessinées à taille réelle puis réduites par `[data-fit]` (`zoom` posé par `site.js` ; `data-fit="920"` = largeur de référence d'un recadrage). Recadrages : `.solo` (920 px), `.no-side` (liste + note, 1040 px), `.short`/`.tall`, `.frag` (morceau sans cadre, cases du bento `.cell .piece`).
- Une automatisation affiche son `planning` tel qu'écrit (`jours ouvrés 8h30`), comme `agents()` dans `home.ts`. Aucune vraie capture dans le dépôt.
- **Héros et Salon** (`site/maquette.css`, fin) : le héros = l'Accueil avec le rail seul (`.railed`, pas de seconde barre comme `body.side-none`) ; `#agents` montre le Salon (`.studio.dark.lounge.tall`), états par `[data-pill][data-s]` via `:has()` ; chats en `<symbol id="s-cat-…">`.
- (suite) `#ecrire` et `#taches` gardent l'ancienne coque (sans rail).
- Réaligner une réplique : `node scripts/build.ts --test` puis `node scripts/shot.ts --pont scripts/shot-pont.js` donne l'écran réel à recopier.
- **Captures du site** : pas de Chrome sur ce Mac, c'est Brave (`/Applications/Brave Browser.app`) ; `--headless --screenshot` y reste bloqué, passer par DevTools comme `scripts/shot.ts`. Les `[data-reveal]` n'apparaissent qu'après défilement : faire défiler avant de capturer une section.
- **Vérifier à l'œil** : Chromium sans interface piloté par DevTools, plusieurs largeurs et défilements, états sans script et « réduire les animations ». Conseil : montrer une direction (une capture du héros) avant de construire toute la page ; « abysse » a été refusée en entier une fois finie.

## Direction visuelle (tranchée le 15 nov. 2026)
- **Verdict** : « très clean, pas du tout artistique, vraiment site de présentation de techos », « moins de 3D mais toujours de la 3D », « garde la couleur sombre et les couleurs de mon appli », « inspire-toi de Linear mais ne copie pas ».
- Donc : jetons sombres de l'app (seul `--text-3` un peu relevé), un seul accent (vermillon, par petites touches), teintes de l'app là où l'app les met (pastilles d'étape), pas d'autre décor que la mer, ni dégradé ni halo sur les composants.
- Très peu de filets : l'espace sépare les sections, les bordures restent aux composants.
- (suite) Langue du produit : liens `.wl` soulignés de vermillon comme les `[[liens]]`, titres de marge `## …` (`.rail`), curseur vermillon `.caret` en fin de titre, prix en pastille de calcul, pied de page en barre d'état.
- **Fond** (`site/sea.js`, `.sea > canvas[data-sea="hero|end"]`) : mer en grain, remise à la demande (« plus profonde, avec un effet de halo et le logo au loin »). Shader WebGL `FRAG` : caméra basse, horizon haut, logo petit avec halo chaud serré et voile froid large, reflet court.
- `SCENES` règle place (`top` en pixels pour le héros) et taille. Sans WebGL, le dégradé CSS de `.sea` reste seul. Piège GLSL : `half` est un mot réservé.
- **3D, deux touches et pas plus** : l'écran du héros (`[data-unfold]`), penché à l'ouverture, redressé au défilement (`site.js` ne pose que `--tilt`, de 1 à 0 ; angle dans `site.css`) ; le schéma des agents (`.wt` : dossier, copie isolée, pull request, trois plans CSS fixes).
- (suite) Rien d'épinglé ni piloté image par image.
- **Mouvement** : entrée du héros et `[data-reveal]` en CSS ; conversation rejouée dans la réplique (`[data-seq]`, `[data-step]`, `data-type`, `data-loop`), chaque `data-stage` allume une étape de la marge (`[data-stages]` dans `[data-stage-host]`) et règle `[data-pill]`.
- (suite) Sans script ou en `calm`, tout est affiché.
- **Démonstrations vraies** : éditeur Markdown vivant (`[data-pad-src]` → `render`, calque `[data-pad-hl]`, sorties `.o-*`, calcul par `calc` sans `eval`) ;
- (suite) coffre `[data-vault]` : WebCrypto avec les réglages de `src/core/crypto.ts` (PBKDF2-SHA-256 600 000 itérations, AES-256-GCM, IV 12 octets), à réaligner si l'app change ; commandes `[data-copy]`.
- **Refusés, à ne pas refaire** : le minimal (le « très clean » n'y revient pas : il garde écrans de l'app, démonstrations, un peu de 3D) ; le « SaaS » à halos orange/violet et texte en dégradé ; l'éditorial clair (papier, serif) ; le signet rouge en bandeau.
- Refusé aussi : le fintech sombre citron, « trop IA » (badge-pastille, héros centré en deux tons, grille pointillée et halo, bandeau de logos, compteurs, bento à halo, sur-titres, FAQ accordéon, encadré d'appel final).
- Refusé le 15 nov. 2026 : « abysse » (fond sous-marin en shader, plancton, verre dépoli, lueurs cyan, logo et icône redessinés en lumière), « horrible » : pas d'ambiance, pas d'univers, pas de logo retouché. Essayés puis remplacés : pages Markdown défilantes, planète à orbites.
