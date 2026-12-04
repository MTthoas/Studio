# Tester le dépôt (typecheck, build, check, captures, bulle des agents)

À lire par le sous-agent testeur. Piège de la bulle : pieges.md. CI : natif.md.

## Commandes
- Ordre à lancer (testeur, demande du 30 nov. 2026 : il signale OK/KO en 20 lignes et ne corrige rien) : `npx tsc --noEmit -p .`, `npm run -s build`, `npm run -s check`, `swiftc -typecheck -parse-as-library native/Shared/*.swift` (~2 min, seulement si `native/` a changé).
- `npm run typecheck` : `tsc -p .` et `tsc -p src/sw` ; `npm run build` : esbuild `src/` → `dist/` ; `npm run check` : vérifs du dépôt (`scripts/check.ts`, reste à la CI : le dire dans le compte rendu).
- `npm run verify` : types, build, cache hors ligne, aucun secret (ce que lance la CI) ; un en-tête `BEGIN … PRIVATE KEY` d'un bloc le fait échouer.
- Swift : `swiftc -parse-as-library -typecheck native/Shared/*.swift native/macOS/*.swift` vérifie les types de tout le pont (sans `-parse-as-library`, le `@main` de `main.swift` échoue). Build complet : `STUDIO_ARCHS=arm64 ./native/build-mac.sh`.
- `npm test` : scripts/*.test.ts (porter, notes-blocks, notes-tree, notes-menus), node + `node:assert/strict`, s'arrête au premier assert. Notes : Markdown↔blocs, opérations d'arbre (tree.ts), live/stripRange/linkFor.
- Tests unitaires purs (`src/lib/vt.ts` etc.) : `node fichier.ts` qui importe le module (Node lit le TypeScript).

## Dans la bulle d'un agent
- `node` est dans `/usr/local/bin`, hors du `PATH` : `PATH=/usr/local/bin:$PATH npm run verify` (ou `export PATH=/usr/local/bin:$PATH`). Ne jamais conclure « pas de node » sans ce chemin.
- `node_modules` est un lien vers le stock partagé (projets.md). Copie sans lien (app antérieure à `linkDependencies`) : `npm ci` dans la copie (4 paquets, 1 s, confirmation de l'utilisateur).
- Edit/Write peuvent être refusés tant que l'app installée est antérieure au passage en bypassPermissions : écrire alors par le terminal (la bulle borne l'écriture à la copie).
- Les agents lancés du Dock n'ont que `/usr/bin:/bin:/usr/sbin:/sbin` : l'app ajoute `Sites.searchPath()` (Homebrew, /usr/local/bin, ~/.local/bin, volta, bun, pnpm ; `Agents.swift`) et la consigne `shellPrompt` dit de chercher avant de dire qu'un outil manque.

## Captures (`scripts/shot.ts`)
- **Voir un rendu** : `node scripts/build.ts --test` puis `node scripts/shot.ts étape…` (`view=`, `click=<sélecteur ou texte>`, `js=`, `wait=`, `shot=<nom>`) écrit des PNG dans `/tmp/studio-shots`, à ouvrir avec Read. Regarder ses captures avant de rendre un travail d'interface.
- Sans dépendance : un Chromium du Mac (Brave, Chrome…) piloté sans fenêtre par DevTools, `--no-sandbox` dans la bulle. `window.__studio` (build de test) expose les modules : `news.open()`, `agentGuard.render([...])`, `app.setView`.
- Pas de pont natif dans ce build : `--pont scripts/shot-pont.js` simule l'app Mac (fonction `(msg) => réponse` injectée avant le chargement ; projet fictif, sessions, agent en cours avec trois sous-agents, tableau d'équipe).
- (suite) Les demandes non simulées sont listées en fin de course : les compléter là.
- Il faut alors créer un projet dans la page : `js=(async()=>{const s=window.__studio;const n=await s.store.createNote({title:'Atelier',body:'```projet\nnom: Atelier\ndépôts: demo/atelier (app)\n```\n'});await s.app.setView({type:'projets',project:n.id,tab:'overview'})})()`.
- Variantes : `tab:'sessions'`, ou `tab:'salon'` pour le Salon (grille d'agents dedans ; plus de vue `workspace`) ; `wait=3000` avant la capture ; `--size 1280x1500` pour voir le bas d'une page.
- Limites d'abonnement simulées : copier le pont dans /tmp et y changer la réponse de `claude limits`. GitHub simulé : `js=` avec `__studio.vault.create('…')` puis `vault.setSecret('github','x')`, et `window.fetch` remplacé pour `https://api.github.com` (sinon « Le coffre est fermé »).
- **Tiroir de terminaux** : `shot-pont.js` simule `project term` (3 terminaux, un en échec) ; drapeaux `__termNone`, `__termFail`, `__termListFail` (états vide et erreur) ; ouvrir par `js=__studio.terminal.show(window.__pid)`.
- Piège vu en capture : un préfixe CSS de deux lettres peut exister déjà (`.ac` = menu d'autocomplétion dans `app.css`, d'où `.ac-wrap` pour l'Activité) : chercher la classe nue avant de la choisir.
- Le pont ne simule pas `agent tuning` ni plusieurs projets : pour du multi-projets ou des réglages, copier `shot-pont.js` hors dépôt (dans /tmp) et y ajouter une variante.
- Captures du site : voir site.md (Brave, `[data-reveal]`).
- **Maquette HTML hors app** : la copier dans `dist-test/` (ignoré) puis `shot.ts "js=location.href='/x.html'" wait=1200 shot=…` ; `zoom` sur body pour grossir. Le `--screenshot` direct de Brave bloque dans la bulle. Rendre `face()` sous Node : simuler `document` (motion.ts le lit à l'import).
