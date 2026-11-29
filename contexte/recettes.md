# Recettes (ajouter une consigne, une autorisation, un plugin, une nouveauté)

- **Ajouter une consigne d'agent** : dans `AgentTuning`, une clé dans `textKeys`, sa valeur dans `defaults`, sa place dans `prompt()` ; puis le champ dans `AGENT_ITEMS` et `AGENT_PROMPT` de `src/features/tuning.ts`.
- **Audit de sécurité avant clone/téléchargement** (30 nov. 2026) : consigne `security` d'`AgentTuning` (`Agents.swift`), posée pour tous les modes après `economy` ; l'agent poste l'audit et un verdict dans le fil avant d'exécuter quoi que ce soit. Vide = pas d'audit ;
- (suite) réglable dans Réglages → Consignes.
- **Ajouter une autorisation d'agent** : une propriété et sa clé (`flags` pour un booléen, avec sa valeur d'origine) dans `AgentPermissions`, son effet dans `tools()` ou `allowed()`, sa valeur d'origine dans `state()` ; puis le champ dans `bodyHTML()` de `src/features/permissions.ts`.
- Autorisation : garder les valeurs d'origine identiques aux garde-fous existants.
- **Ajouter une consigne ou une limite côté web** : une entrée dans `DEFS` de `src/integrations/tuning.ts` suffit, la page de réglages se construit dessus.
- **Ajouter un plugin optionnel** : un fichier `src/plugins/<id>.ts` exportant un `Plugin` (`optional: true`, `settings`, `hosts`, `start`, `sidebar`, `commands`, `actions`), un `registry.register` dans `builtin.ts`,
- (suite) et ses domaines dans `connect-src` de `index.html` (sinon la CSP bloque ses requêtes) ; le README les liste.
- **Vérifier** : `npm run verify` (types, build, cache hors ligne, aucun secret), ce que lance la CI. Détail : tests.md.

## Annoncer une fonction visible (`NEWS`)
- Une entrée en tête de `NEWS` (`src/features/news.ts`, identifiant stable, jamais réutilisé) et le README.
- Ton : notes de version professionnelles, ce qui change pour l'utilisateur, au présent, factuel, un verbe d'action ; ni superlatif, ni slogan, ni « ton/tes/toi », ni jargon interne, ni nom de fichier (sauf `contexte.md` quand c'est le sujet).
- (suite) Chaque point donne un geste concret ou un bénéfice mesurable.
- Structure : `{ id, date: 'AAAA-MM-JJ', icon, hue, mac?, title, lead, bits, where?, visual, go? }`. `title` : nom de la fonction, 30 car. au plus. `lead` : une phrase, 120 au plus. `where` : fil de menus.
- `bits` : 2 à 4 `[icône, mot-clé (22 au plus), précision (100 au plus)]`, une tuile chacun (icône neutre ; `code` entre accents graves).
- `visual` doit montrer le sujet de la nouveauté : `flow` (3 à 4 étapes, en escalier), `chips` (3 à 4 éléments sous l'icône) ou `stack` (2 à 4 lignes d'un panneau d'exemple ; seules les teintes d'état vert, ambre, rouge s'affichent, en point).
- **Page des nouveautés** (28 nov. 2026 : « un onglet news pro digne d’une grande appli moderne », « avec des vrais bentos ») : vue `news` sous « Plus » ; `news.mount`, classes `nw-` et `nwp-`, `css/news.css`.
- Page : la dernière en bento complet sur douze colonnes (`bentoHTML` : en-tête à gauche sur deux rangées, illustration `figHTML`/`sceneHTML` sur papier en grain à droite, une tuile par point selon `LAYOUT`, tuile « Où le trouver » ; signes à taper entre accents graves = touches).
- Page : les précédentes en mosaïque de cartes par semaine (`mosaic` : rangées de deux, 7 et 5, et de trois), avec recherche. Une carte ouvre sa fiche dans la fenêtre `viewer` (même bento, ← →), aussi après une mise à jour. Le schéma s'anime au survol (`.nw-hot`).
- Pièges : un texte avec `code` est traduit avant d'être découpé (`rich` appelle `t()`), donc sa clé de dictionnaire garde les accents graves ; la fenêtre a une hauteur fixe, ses trois premières rangées se partagent la place.
- Historique : avant le 23 nov. 2026, une fiche à la fois en bento sur six colonnes (« des bentos explicatifs bien designés à chaque fois », « l’illustration doit avoir un rapport avec la news ») ; la forme organique tirée de l'`id` (20 nov.) retirée pour cette raison, le papier en grain reste.
- Refusés : les nouveautés « en texte, sans mots-clés ni infos visuelles », puis le carrousel à illustration teintée (dégradé, halos flous, pastilles colorées, titres-slogans), « trop IA ».
- **Conflit sur `NEWS`** (chaque PR ajoute son entrée en tête, les fusions avec `main` s'y heurtent) : garder les entrées des deux côtés, la plus récente en tête, sans en perdre ni dupliquer ; vérifier ensuite que chaque `id` présent sur `origin/main` l'est encore.
