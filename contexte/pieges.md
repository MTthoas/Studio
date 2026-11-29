# Pièges (bulle Seatbelt, vie privée, garde des agents, Swift/JSON, iframe, garde-fous des ponts)

Contexte des agents : agents.md. Tests et outils dans la bulle : tests.md.

## Bulle Seatbelt des agents
- **Un agent lancé par Studio est confiné** : `--restricted`, et sur le Mac une bulle Seatbelt (`native/Shared/AgentSandbox.swift`, `sandbox-exec -p`, réglage `terminal` coché à l'origine) : écriture limitée à sa copie, au `.git` du dépôt et aux caches.
- Lecture fermée sous `/Users` et `/Volumes` sauf le projet et une liste blanche d'outils (`tools`/`toolFiles`/`caches` dans `build` : config git/gh/npm, gestionnaires de node, dossier de `claude`, dossiers du PATH réglé ; jamais `.zshrc` ni les clés SSH).
- Données de Studio, autres projets et autres sessions illisibles. Les dossiers au-dessus du projet ne sont ouverts qu'en `file-read-metadata` (git et node font des `realpath`).
- Dans la bulle, mode Modifier = terminal complet (`git`, `gh`, `npm`…), consigne `shellPrompt`, et `--permission-mode bypassPermissions` au lieu de `dontAsk` : Claude Code protège tout chemin sous `.claude/` (donc les copies `.claude/worktrees/…`) et y refuse Edit/Write en dontAsk même autorisés ;
- (suite) c'est la bulle qui borne l'écriture.
- Sans bulle (décoché, profil refusé, serveur), seules les commandes de la liste avec « Commandes ». Il ne peut pas toucher à l'app installée.
- Une commande qui échoue sur « Operation not permitted » bute sur la bulle : élargir le profil dans `AgentSandbox.build`, jamais retirer la bulle.
- Le dossier principal du projet est fermé en écriture : un `git stash`/`pull` y échoue à moitié (« unable to unlink… Operation not permitted »), d'où la consigne de `shellPrompt` de le dire d'emblée et de laisser l'utilisateur lancer la commande.
- Serveur depuis la bulle : `~/.ssh` est illisible, mais l'agent SSH de macOS (`SSH_AUTH_SOCK`) l'est ; `defaults read app.carnet.notes …` ne l'est plus (règle `user-preference-read` de `AgentSandbox.privacy`) : demander hôte, `user` et port à l'utilisateur.
- Tester SSH : `ssh -o BatchMode=yes -o UserKnownHostsFile=/tmp/kh -l <user> <hôte>` (pas de `timeout` sur macOS). Diagnostic machine : demander le résultat de `studio version` ; signaler dans le compte rendu ce qui n'a pas pu être exécuté.
- **Vie privée des agents** : dans la bulle, `AgentSandbox.privacy` ferme Apple Events, caméra, micro, localisation, presse-papiers (`com.apple.pasteboard.1`) et préférences/caches des apps d'activité ;
- (suite) `cfprefsd` (`defaults read`) ignore les règles de fichiers, d'où les règles `user-preference-read`.
- Chaque règle est validée seule par `sandbox-exec` (une bulle imbriquée ne se teste pas depuis la bulle d'un agent : `sandbox_apply: Operation not permitted`) ; un profil modifié ne se teste que depuis l'app.
- Hors serveur, `AgentPermissions.privateReads` passe `--disallowedTools Read(//…/**)` (dossiers personnels, autres projets, sauf un dossier qui contient le projet). `AgentTuning.env` coupe télémétrie et rapports d'erreur de Claude Code.

## Garde des agents
- **Garde des agents** (`native/Shared/AgentGuard.swift`, `src/features/projects/guard.ts`, `css/guard.css`) : tout agent local avec Bash reçoit par `--settings` un hook PreToolUse (curl vers un serveur de l'app sur 127.0.0.1).
- Suppression ou installation (tri par expressions, `AgentGuard.risk`) : attend « Autoriser » + Touch ID ou mot de passe (`agent guard`, `agent guardAnswer`, signal `window.carnet.agentGuard`) ; refus au bout de 9 min ou si l'app ne répond pas (code 2).
- Exception voulue par l'utilisateur : une suppression dont chaque chemin, écrit en clair, tombe dans le dossier de travail (mode Modifier : copie + copies des autres dépôts, `roots` de `settings`) passe sans question (`AgentGuard.local`) ; hors bulle les installations demandent toujours.
- `AgentGuard.local` : découpe shell maison, `cd` suivis, liens résolus, `.git` et racine exclus ; variable, `~`, `sudo`, `xargs`, `-exec`, `<<` → on redemande.
- Le tri ignore les données (`strip`/`scanned` : corps des `<<` et contenu des guillemets, sauf `$(`) tant qu'aucun interpréteur (`runsText` : sh, python, ssh…) n'est dans la ligne ; sinon un message écrit au tableau par `cat <<'EOF'` citant « npm install » ou « rm » demandait Touch ID.
- Tri sur le texte de la commande seulement : la borne dure reste la bulle (écriture fermée partout sauf copie, `.git`, caches, `/tmp`, `/var/folders`, `/dev`). Une bulle ne s'imbrique pas (`sandbox-exec` y échoue).
- **`operand`** : `rm lien` (sans `/` final) résout le dossier parent, pas le lien lui-même (`node_modules` pointe hors de la copie) ; sinon la suppression d'un lien dans la copie redemandait à tort.
- **Garde en bulle** : dans la bulle (`shell` dans `Agents.swift`, `bubble` de `AgentGuard.settings`) toute suppression passe sans demande sauf ce qui sort du Mac (`AgentGuard.leavesMachine` : branche distante, GitHub, DELETE, Docker, rsync) ; hors bulle, seul `local` dispense.
- Garde en bulle, installations : ce qui reste dans la copie passe (`contained`/`installContained` : ci, install d'un paquet de package.json/lock, npx d'un binaire local, pip -r) ; paquet nouveau, -g, registre, brew, sudo, curl|sh redemandent. Suppression et installation jugées séparément (`deleteRisk`, `installRisk`).
- Une confirmation vaut 30 min pour la même commande du même projet (`approved`, `remember`), sauf sortie du Mac, sudo, `git push --force` (détecté, pas `--force-with-lease`). Le texte `guardPrompt` d'`Agents.swift` doit suivre ces règles.

## Swift, JSON, web
- **Swift, effacer un `Data?` (`resetBytes`)** : `x?.resetBytes(in: 0..<(x?.count ?? 0))` est refusé en `-O` (#ExclusivityViolation, build Mac cassé) ; lire la taille avant (`if let n = x?.count { x?.resetBytes(in: 0..<n) }`, cf. `wipe` dans `SSHKeys.importKey`).
- (suite) Vérifier : `STUDIO_ARCHS=arm64 ./native/build-mac.sh`.
- **Réponse du Mac non JSON = app plantée** : `JSONSerialization.data(withJSONObject:)` lève une exception Objective-C (que `try?` n'attrape pas) sur un `ArraySlice` (`.suffix`/`.prefix` non convertis par `Array(…)`), une `Date`,
- (suite) un tuple… `answer`/`reply` (`Shell.swift`) vérifient `isValidJSONObject` d'abord ; garder des types JSON purs.
- **Cadres (iframe)** : deux autorisations : `frame-src` dans `index.html`, et côté natif `framable` dans `Shell.swift` (sinon `decidePolicyFor` ouvre l'adresse dans le navigateur et le cadre reste vide).
- L'aperçu est rendu à chaque frappe, ce qui recharge tout cadre placé dans une note : on l'ouvre donc dans une fenêtre (`modal`).
- **Dépendances** : `lib/` et `core/` n'importent jamais `features/` ni `integrations/`.
- **Updater, « plus récente »** : une Release n'est proposée que si son commit diffère de celui de l'app **et** qu'elle a été publiée après le build. Une app reconstruite aujourd'hui depuis de vieilles sources se croit donc à jour.

## Garde-fous des ponts (site, mobile)
- **Site en local** : la page n'envoie qu'un emplacement relatif, que `Sites.candidates` doit retrouver lui-même ; jamais de chemin ni de commande. Ajouter un emplacement ou framework : `places` et `frameworks`.
- (suite) `project.local` reste hors de `REMOTE_ALLOWED` (un script `dev` exécute le code du projet).
- **Mobile** : mêmes règles (emplacement et appareil retrouvés par le Mac ; `project.mobile` hors de `REMOTE_ALLOWED`). `adb shell` recolle ses arguments en une ligne sur l'appareil : tout texte venu de la page y passe par le filtre `link` et entre apostrophes.
- `Mobile.swift` s'essaie sans l'app : un `main` de quelques lignes avec des bouchons pour `Sites` (`find`, `searchPath`, `clean`, `descendants`), `ProjectFolders` et `Notifier`, compilé par `swiftc -parse-as-library` ; `xcrun simctl` fonctionne depuis la bulle d'un agent.
- Non essayés faute d'outils sur le Mac de développement : Android (adb, emulator), Flutter, build Xcode de bout en bout.
