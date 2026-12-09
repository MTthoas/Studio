# Natif, build et CI (coquille Swift, pont, terminaux, mises à jour, trousseau, appairage)

Journaux de Claude Code (`ClaudeSessions.dirs`) : agents.md. Tests : tests.md.

## Pont et origine
- **Pont web ↔ natif** : `native.call(type, action, …)` (`src/core/native.ts`) ; côté Swift, `userContentController` de `native/Shared/Shell.swift` aiguille selon `type` et répond par `window.carnet.reply`.
- (suite) La page sait où elle tourne par `document.documentElement.dataset.native` (`mac`, `ios`, absent en navigateur).
- **Origine du pont** : `ShellCoordinator.trusted` (`Shell.swift`) ignore tout message qui ne vient pas du cadre principal de `carnet://app` (le pont est installé dans tous les cadres, Figma compris).
- `data:` n'est jamais permis dans la fenêtre principale (pas de CSP) ; un cadre ne charge jamais `carnet://`.
- Un `agent start` d'un appareil lié porte `remote: true` (posé par `onRpc` de `link.ts`) : `Agents.start` (`fromLink`, `Queued.remote` pour les messages en attente) lui retire Bash, bulle ou pas.
- **Appairage** (`link.ts`) : une invitation non acceptée expire après `INVITE_TTL` (15 min) ; un appareil lié est figé sur son `id` ; s'il a perdu son identité (stockage effacé), il doit être lié à nouveau.
- Pont `link.ts` durci : `hello` (clé d'appairage) = clé ECDH éphémère `ek` ; offre/réponse/`bye` scellés par la clé de session (`setPeer`), jamais par la clé d'appairage. `Device.host` : l'invitant valide le code à 6 chiffres (`approve`, événement `verify`). Ancien format sans `ek` : à relier.
- **Anciens noms gardés exprès** : bundle `app.carnet.notes`, schéma `carnet://`, pont `window.carnet`, base IndexedDB `carnet`. Les renommer ferait perdre les données des apps installées.

## Terminaux
- **Terminaux de projet (tiroir)** : `src/features/terminal.ts` + `css/terminal.css` (préfixe `tmd-`, car `tm-` est pris par `team.css` ; états `tmd-st-*`, car `.run` est global dans `app.css`), monté une fois hors de `#main`.
- Pont `project term` (ops `targets/open/list/write/resize/close/replay`, hors `REMOTE_ALLOWED`), poussées par `window.carnet.term` ; ⌘W passe d'abord par `window.carnet.termClose()` (`main.swift`).
- ⌘J ouvre le tiroir seulement dans l'app Mac sur une page de projet, sinon il reste à la capture (choix de l'utilisateur, 28 nov. 2026 : ne pas changer). Salon : `salon.prefill`/`threadOfCopy`/`onTerminal`. Aperçu d'un port : `design.preview()`.
- Une app Mac plus ancienne que le tiroir répond « Action inconnue. » : `call` le remplace par « Mets à jour l’app Studio pour Mac… ».
- **Émulateur** : `src/lib/vt.ts` = modèle pur (sans DOM, testable sous Node : `node fichier.ts` qui l'importe) ; `src/ui/termview.ts` (`TermView`, préfixe `tv-`, couleurs `--tm-*` dans `css/termview.css`) n'en est que le rendu et la saisie.
- `encodeKey` rend null pour le texte imprimable et pour Option seule (qui compose `{ [ | @ ~` en AZERTY), qui passe alors par l'`input` du textarea caché.
- **Terminals.swift (shell local)** : lancé par `fork` pris via `dlsym` + `setsid` + `TIOCSCTTY`, car `posix_spawn` ne donne pas le terminal de contrôle sur macOS. Occupé/premier plan par `sysctl` `e_tpgid`, car `tcgetpgrp(master)` rend EPERM.
- `integration()` écrit un ZDOTDIR zsh et un rcfile bash (OSC 133 A/C/D, OSC 7) dans `Application Support/Studio/shell-integration` : changer leur contenu exige de monter `integrationVersion`. `emit` est branché une seule fois par `wireTerminals()` (`Shell.swift`).

## Mises à jour, fermeture, trousseau
- **Mises à jour de l'app Mac** : `src/core/update.ts` (état, automatismes) ↔ `native/Shared/Updater.swift` (Releases GitHub, téléchargement, remplacement). Onglet `tabUpdate` (`hub.ts`) ; fenêtre « version prête » et nouveautés dans `src/features/news.ts`.
- **Fermeture** : l'app répond « plus tard » à la demande de quitter (enregistrement en cours, 2 s au plus), puis installe un paquet déjà téléchargé (`applyOnQuit`). Tout script qui remplace l'app doit attendre la vraie fin du processus.
- **Trousseau et signature ad hoc** : une signature `--sign -` change à chaque build et annule les « Toujours autoriser ». D'où le certificat autosigné « Studio Local » (`local_identity` dans `build-mac.sh`, créé une fois dans le trousseau de session, jamais en CI ni avec `STUDIO_ADHOC=1`).
- `resignLocally` (`Updater.swift`) re-signe avec lui une Release ad hoc quand l'app en cours l'utilise.
- **Touch ID à l'ouverture du coffre** : `gate` (`hub.ts`) ne la lance que fenêtre au premier plan (`whenInFront`) ; le verrouillage automatique tombe souvent app en arrière-plan.
- **Éléments du trousseau d'autres outils** (jeton de Claude Code) : se lisent par `/usr/bin/security`, déjà autorisé, pas par `SecItemCopyMatching` (voir `keychainItem`, `ClaudeUsage.swift`).
- **Commande `studio`** : `bin/studio` (sh POSIX) appelle `native/build-mac.sh`, qui appelle `native/copy-web.sh` (build web puis copie dans l'app).

## Build, versions, CI, signature, installeur

- **Essai de l'app en bulle** : `STUDIO_ADHOC=1 native/build-mac.sh` compile dans la copie ; `native/try-mac.sh [s]` la lance avec un faux `$HOME` (`CFFIXED_USER_HOME`), sans toucher aux vraies données (bulle : `~/Library` fermé). Pas de pilotage de l'interface ni de binaire `claude`.
- L'app Mac embarque ses fichiers web : un changement dans `src/` n'y apparaît qu'après reconstruction (`studio update`) ou installation d'une Release.
- `native/build-mac.sh` inscrit `StudioCommit` et `StudioBuilt` dans l'`Info.plist` ; l'updater et `studio version` s'en servent.
- `studio update` avance d'abord `main` jusqu'à GitHub (avance simple), puis construit ; `studio update --local` construit tel quel ; `studio version` compare app installée, dossier et GitHub.
- Les pull requests sont fusionnées sur GitHub : le dossier local ne les reçoit pas tout seul.
- **CI** : supprimée (plus de runners GitHub, l'attente macOS était trop longue). Plus de Release automatique sur `main` : l'updater Mac reste sur la dernière Release publiée tant qu'aucune n'est faite à la main.
- Étape « Ce que la PR touche » : toute nouvelle source dont dépend le natif doit entrer dans son expression. `native/build-mac.sh` compile les architectures de `STUDIO_ARCHS` en parallèle (les deux par défaut).
- **Concurrence CI** : main a un seul groupe (un build à la fois, le plus récent remplace celui en attente, jamais d'annulation en cours) ; deux builds main en parallèle publiaient dans le désordre (v1.0.301 après v1.0.302, npm en échec).
- Le job release saute si la dernière Release contient déjà le commit (« Déjà publié ? »). Une PR `closed` lance une exécution vide qui annule son build en cours.
- Un job macOS « cancelled » au bout de 15 min sans étape = runner jamais attribué (capacité GitHub), pas un bug du workflow.
- **Signature de l'app Mac** : ad hoc par défaut ; `SIGN_IDENTITY` (posé par la CI sur un push, si les secrets `MACOS_CERTIFICATE`… existent) fait signer `build-mac.sh` en Developer ID avec hardened runtime et `native/macOS/Studio.entitlements`, puis le job `macos` notarise et agrafe.
- Sous hardened runtime, toute nouvelle ressource protégée (caméra, Apple Events…) demande son droit dans `Studio.entitlements`, sinon elle échoue en silence dans l'app publiée seulement.
- **Installeur** : `site/install.sh`, servi par Pages (`curl … | sh`), prend le zip de la dernière Release sans quarantaine. Tant que l'app n'est pas notarisée, c'est la voie mise en avant (README, site) ; un zip téléchargé au navigateur est bloqué par Gatekeeper.
- **`npm run verify` cherche des secrets** (`SECRET` dans `scripts/check.ts`) : un en-tête `BEGIN … PRIVATE KEY` écrit d'un bloc dans le code le fait échouer (d'où l'en-tête en deux morceaux dans `SSHKeys.generate`).
- iPhone depuis le Mac, IPhoneBuild.swift : actions `update` iphone-info/pick/start/stop ; clone choisi une fois (UserDefaults `studio.iphoneSource`), `git pull --ff-only` seulement sur copie propre puis `native/iphone.sh` ; `studio.iphoneLastInstall` sert au rappel des 7 jours (core/iphone.ts, onglet Mises à jour).
- iphone.sh appareil : UUID extrait par regex de `devicectl list devices` (nom avec espaces) ; état `available (paired)` = jumelé en Wi-Fi, accepté ; exclure `unavailable` (contient « available »). Jumelage sans câble : iOS 27 + Xcode 27 (« Pair Nearby Device ») ; avant, un câble une fois.
- SideStore, IPA : l'ancienne CI (build.yml, supprimée) compilait l'app iPhone pour l'appareil sans signature (Studio-iOS.ipa, MARKETING_VERSION = version de Release, calculée dans le job native) ; scripts/sidestore-source.ts écrit apps.json (permissions relues dans project.yml) ; les deux étaient joints à la Release. Version IPA ≠ source : SideStore refuse.
- Pages, app web iPhone : pages.yml construit dist/ et publie site/ à la racine + dist/ dans `app/` (mtthoas.github.io/Studio/app/) ; chemins tous relatifs (manifest, sw.js), à garder ainsi. Sur iPhone : Safari → Sur l'écran d'accueil, pilote le Mac via le pont lié.
- Service autonome, VPS, `studio serveur` : `server/studio-server.ts` (+ `sessions.ts`, `pair.*`, unité systemd) sert `dist/` sur 127.0.0.1 derrière `tailscale serve`, pose `data-server` sur <html> ; la page passe alors par `src/integrations/server.ts` (`/api/rpc`, cookie `__Host-studio`), aiguillé par `remote.ts`.
- Serveur autonome, piège : il n'implémente que `REMOTE_ALLOWED` (link.ts) ; toute action ajoutée à cette liste doit l'être aussi dans `rpc()` du serveur. Tests : `node scripts/server.test.ts` (hors `npm test`, faux Claude par `STUDIO_CLAUDE`).
