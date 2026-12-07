<div align="center">

<img src="icons/icon.svg" alt="Icône de Studio" width="96" height="96">

# Studio

**Notes, tâches, projets et agents IA au même endroit — chiffrés, sur tes appareils, sans serveur.**

[![Build](https://github.com/MTthoas/Studio/actions/workflows/build.yml/badge.svg)](https://github.com/MTthoas/Studio/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/MTthoas/Studio?label=release)](https://github.com/MTthoas/Studio/releases/latest)
[![Licence : AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-blue)](LICENSE)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Plateformes](https://img.shields.io/badge/plateformes-web%20·%20macOS%20·%20iOS-lightgrey)

[Démarrer](#démarrage-rapide) · [Fonctionnalités](#fonctionnalités) · [Sécurité](#sécurité-et-vie-privée) · [Développement](#développement) · [Contribuer](#contribuer)

</div>

---

Studio est un carnet de notes Markdown reliées entre elles, qui réunit aussi tes tâches, tes tickets Linear, tes dépôts GitHub et tes agents Claude Code. Tout est stocké sur tes appareils : pas de compte, pas de backend, aucune dépendance à l'exécution.

- **Écrire** — des notes en texte simple, reliées comme un wiki personnel (`[[liens]]`, `#tags`, graphe).
- **Centraliser** — tâches, tickets Linear, pull requests et CI GitHub à côté de tes notes.
- **Automatiser** — décris une routine une fois ; l'IA l'exécute à heure fixe ou à chaque événement, avec ton accord pour toute écriture.
- **Discuter** — le bouton **Claude** de la fiche d'un projet : une conversation bornée à ce projet. Claude n'y lit que ses notes, tâches, dépôts et tickets Linear, et demande ton accord avant toute écriture. Il n'y a volontairement pas de Claude global (barre latérale, accueil), pour qu'aucune donnée d'un projet client ne se mélange aux autres. Les conversations restent sur l'appareil, chiffrées avec le reste.
- **Piloter** — confie une consigne à Claude Code dans une copie isolée du dépôt, relis, publie en pull request.
- **Se souvenir** — le **Journal** garde chaque demande faite à Claude Code (dans tous tes projets, terminal compris) et à l'IA de Studio, rangée par journée, avec le résumé de chaque journée écrit par l'IA. Il recopie les journaux de Claude Code avant qu'ils ne soient effacés (30 jours), dans la base locale chiffrée.

## Sommaire

- [Démarrage rapide](#démarrage-rapide)
- [Fonctionnalités](#fonctionnalités)
  - [Notes et blocs spéciaux](#notes-et-blocs-spéciaux)
  - [Tâches](#tâches)
  - [Projets](#projets)
  - [Agents Claude Code](#agents-claude-code)
  - [Serveurs et pilotage à distance](#serveurs-et-pilotage-à-distance)
  - [Automatisations](#automatisations)
  - [Intelligence artificielle](#intelligence-artificielle)
  - [Synchronisation entre appareils](#synchronisation-entre-appareils)
- [Sécurité et vie privée](#sécurité-et-vie-privée)
- [Développement](#développement)
- [Contribuer](#contribuer)
- [Licence](#licence)

## Démarrage rapide

| Plateforme | Prérequis | Installation |
| --- | --- | --- |
| **Web** | Node.js ≥ 22.18 | `npm install && npm run serve` |
| **Mac** | macOS 13+ (rien d'autre) | `curl -fsSL https://mtthoas.github.io/Studio/install.sh \| sh` dans le Terminal ([détails](#mac)) ; depuis les sources : `./native/build-mac.sh --install` (outils en ligne de commande d'Apple) |
| **iPhone / iPad** | iOS 16+, Xcode avec la plateforme iOS | `./native/iphone.sh` ; sans Mac ni câble : [l'app web](https://mtthoas.github.io/Studio/app/) dans Safari → Partager → Sur l'écran d'accueil |

### Web

```bash
npm install          # TypeScript et esbuild (outils de développement uniquement)
npm run serve        # build en continu + http://localhost:8000
```

Les modules JavaScript et le chiffrement demandent `http://localhost` ou HTTPS : ouvrir `index.html` directement ne suffit pas.

L'app s'installe comme une application à part entière et fonctionne hors ligne :

- **Safari** : Fichier → « Ajouter au Dock ». **Chrome** : ⋮ → « Installer Studio ».
- Clic droit sur l'icône du Dock : Capture rapide, Nouvelle note, Aujourd'hui.

### Mac

**Le plus simple, en trente secondes, sans rien installer d'autre :**

1. Ouvre le **Terminal** : ⌘ Espace, tape « Terminal », Entrée.
2. Colle cette ligne, puis Entrée :

   ```bash
   curl -fsSL https://mtthoas.github.io/Studio/install.sh | sh
   ```

3. Studio s'ouvre. Il est rangé dans `/Applications` (ou `~/Applications` si ton compte n'est pas administrateur) et apparaît dans le Launchpad.

Pour **mettre à jour**, relance la même ligne : elle remplace l'app par la dernière version publiée et garde tes données. Le script ([`site/install.sh`](site/install.sh), à lire avant si tu préfères) télécharge `Studio-macOS.zip` depuis les [Releases](https://github.com/MTthoas/Studio/releases/latest), vérifie que c'est bien une app Studio intacte (identifiant et signature), puis l'installe. L'app (binaire universel Apple Silicon et Intel, ~1 Mo) embarque ses fichiers : rien n'est mis en ligne, aucun serveur.

**Pourquoi pas un simple téléchargement du zip ?** Tant que l'app publiée n'est pas notarisée par Apple (voir [Signature et notarisation](#signature-et-notarisation)), macOS refuse d'ouvrir une app téléchargée avec un navigateur et affiche « Apple n'a pas pu vérifier que Studio ne contenait pas de logiciel malveillant ». L'app n'est pas en cause : macOS bloque toute app qui n'est pas passée par Apple. Un fichier récupéré par `curl` n'est pas mis en quarantaine, d'où la commande ci-dessus. Si tu as déjà téléchargé le zip :

- tente d'ouvrir l'app une fois, puis Réglages Système → Confidentialité et sécurité → tout en bas, « Ouvrir quand même » ;
- ou lève la quarantaine : `xattr -dr com.apple.quarantine /Applications/Studio.app`.

**Pour les agents Claude Code**, installe aussi [Claude Code](https://docs.anthropic.com/claude-code) et connecte-toi une fois (`claude` dans le Terminal). Le reste de l'app s'en passe.

**Depuis les sources** (développeurs, outils en ligne de commande d'Apple : `xcode-select --install`) :

```bash
git clone https://github.com/MTthoas/Studio.git && cd Studio
./native/build-mac.sh --install
```

Chaque push produit aussi l'app dans l'onglet *Actions* de GitHub, et chaque version est publiée dans les *Releases*.

### iPhone / iPad

1. Installe Xcode (App Store) et la plateforme iOS (Xcode → Settings → Components).
2. Ajoute ton identifiant Apple dans Xcode → Settings → Accounts.
3. Branche l'iPhone, puis lance `./native/iphone.sh` : l'app est compilée et installée sans ouvrir Xcode.

Avec un identifiant Apple gratuit, Apple impose de réinstaller l'app tous les 7 jours. Les deux apps se relient ensuite par Réglages → Appareils.

#### iPhone sans Mac ni Xcode (SideStore)

Chaque Release contient `Studio-iOS.ipa` (non signée) et une source SideStore, `apps.json`. [SideStore](https://sidestore.io) signe l'app sur l'iPhone avec ton identifiant Apple gratuit, puis la met à jour et la renouvelle tous les 7 jours en Wi-Fi, sans ordinateur.

1. Une seule fois, iPhone branché en USB à un ordinateur : installe SideStore avec [iloader](https://github.com/nab138/iloader) (il crée aussi le fichier de jumelage). Un identifiant Apple secondaire est conseillé : SideStore passe par un serveur « anisette » tiers.
2. Sur l'iPhone : Réglages → Confidentialité et sécurité → Mode développeur, puis installe LocalDevVPN (App Store).
3. Dans SideStore → Sources → + : `https://github.com/MTthoas/Studio/releases/latest/download/apps.json`, puis installe Studio.
4. Tous les 5-6 jours : LocalDevVPN activé, SideStore → My Apps → Refresh All. Les nouvelles versions apparaissent dans le même onglet.

### Commande `studio`

```bash
ln -sf "$PWD/bin/studio" ~/.local/bin/studio   # une seule fois (un dossier présent dans le PATH)

studio           # ouvre l'app Mac (la construit et l'installe si elle manque)
studio web       # version web en local, reconstruite à chaque modification
studio update    # récupère la dernière version de main sur GitHub, reconstruit l'app Mac et la réinstalle
studio version   # compare l'app installée, le dossier local et GitHub
studio serveur   # service autonome sur un serveur Linux : app web et agents, sans Mac (voir « Service autonome »)
studio help      # aide
```

`studio update` avance d'abord la branche `main` du dossier jusqu'à GitHub (avance simple : tes modifications locales sont gardées, rien n'est fusionné ni écrasé), puis construit. Sur une autre branche, ou si l'avance est impossible, il construit ce qui est là et le signale. `studio update --local` construit tel quel, sans rien récupérer. En cas de doute sur ce qui est installé, `studio version` affiche le commit de l'app, celui du dossier et celui de GitHub, et dit quoi faire s'ils diffèrent.

**Mises à jour** — la version web se met à jour seule à chaque ouverture. L'app Mac, qui embarque ses fichiers, se met à jour toute seule : elle lit la dernière [Release](https://github.com/MTthoas/Studio/releases/latest) du dépôt (au lancement puis toutes les 6 heures), télécharge `Studio-macOS.zip` en arrière-plan et vérifie le paquet (même identifiant, signature intacte). Une fenêtre propose alors de relancer ; sinon la nouvelle version s'installe quand tu quittes l'app. Les deux automatismes (chercher, installer) se désactivent dans Réglages → **Mises à jour** : rien n'est alors téléchargé ni installé sans ton clic. Après une mise à jour, Studio présente ce qui change, une nouveauté après l'autre. Toutes restent sur la page **Nouveautés** (sous « Plus », ou menu Studio → Nouveautés) : la dernière en détail, les précédentes en mosaïque par semaine, avec une recherche ; une carte ouvre sa fiche, ← et → passent aux voisines. L'app n'étant pas signée par un compte développeur Apple, macOS peut redemander certains accords (trousseau, micro) après une mise à jour. `studio update` reste la voie pour installer ce que tu as modifié en local, et pour rattraper une app installée avant cette fonction : elle n'a pas encore l'entrée **Mises à jour** du menu Studio (le bouton **Studio ▾** de la barre latérale).

## Fonctionnalités

Dans l'app, la page **Aide** (touche `?`) explique la prise en main en cartes courtes, et l'accueil propose des **premiers pas** qui se cochent d'eux-mêmes.

### Notes et blocs spéciaux

Les notes sont du Markdown : `[[Titre]]` crée un lien (chaque note montre qui la cite, le graphe dessine l'ensemble), `#tag` range la note sans dossier, et une capture sans tag arrive dans la boîte de réception. Chaque note garde son historique de versions, et peut être **éphémère** : elle s'efface seule à la date choisie. Une note peut avoir des **sous-notes** (menu ⋯ → « Nouvelle sous-note » ou « Ranger sous une note… ») : elles s'affichent en arbre dans la section **Arborescence** de la barre latérale, sous leur note parente et dans son fil d'Ariane.

| Écriture | Effet |
| --- | --- |
| `` `= 1200 * 12` `` | Calcul dans le texte |
| `[timer 25m]` | Minuteur dans la note |
| ` ```sql ` / ` ```schema ` | Diagramme entité-association ; export SQL, Mermaid, SVG |
| ` ```agent ` | Automatisation IA (outils : `notes`, `linear`, `github`, `agents` ; `projet:` pour son périmètre, Général sinon), lançable ou planifiée |
| ` ```linear ` | Liste d'issues Linear filtrée (assigné, état, équipe…) |
| ` ```commandes ` | Commandes enregistrées : une par ligne, `# description` au-dessus, `## Section` pour grouper, `\` pour continuer ; un clic les copie, la palette (⌘K) les retrouve |
| ` ```projet ` | Déclare un [projet](#projets) |

Sur iPhone, le bouton micro transforme ta voix en note ; la transcription est faite sur l'appareil.

### Tâches

La page **Tâches** (`⇧⌘T`) réunit une liste dédiée — « Appeler Paul demain » crée une tâche avec échéance — et les cases à cocher de toutes les notes. Les tâches sont stockées dans une note Markdown « Tâches » : chiffrées, synchronisées et versionnées comme le reste.

- **Liste ou Kanban** (À faire, En cours, Terminées) : glisser-déposer, ou boutons ‹ › au clavier et au doigt. Une tâche en cours s'écrit `- [/]`.
- **Linear** : la même page montre tes tickets et chacune de tes vues Linear enregistrées ; déplacer une carte change l'état du ticket dans Linear.
- **Filtre par projet**, en liste comme en Kanban.

### Projets

Un **projet** réunit son dossier sur le Mac, son ou ses dépôts GitHub, son projet Linear, ses tâches et ses notes. C'est une note qui contient un bloc :

````markdown
```projet
nom: Studio
dépôts: MTthoas/Studio (app), MTthoas/studio-site (site), MTthoas/studio-api (api)
linear: Studio
site: https://studio.exemple.com
icône: rocket
couleur: violet
```
````

**Plusieurs dépôts** : un projet peut réunir l'app, son site, son API… Chaque dépôt a un **rôle** (`app`, `site`, `api`, `mobile`, `docs`, `infra`, `lib`, `autre`), écrit entre parenthèses ou deviné de son nom (`…-site`, `…-api`, `…-ios`). Le premier est le principal. La vue d'ensemble montre une carte par dépôt (rôle, CI de la branche principale, PR ouvertes, dernière version) ; on y ajoute un dépôt, change son rôle, le passe en principal ou le retire. Le flux et les PR sont affichés pour chaque dépôt, et la publication d'un agent vise le dépôt du dossier choisi sur le Mac.

Une note ou une tâche y appartient avec le tag `#projet/studio` — posé par le bouton **Projet** de l'éditeur, le menu d'une tâche, « Ranger une note existante… » de l'onglet Notes, ou en créant depuis la page du projet. Une sous-note suit le projet de sa note parente, sans tag. Chaque projet a ses onglets, aussi listés dans la barre latérale :

| Onglet | Ce qu'on y trouve |
| --- | --- |
| **Vue d'ensemble** | Une carte par onglet, des graphiques (commits par jour, tokens Claude Code par jour, santé de la CI, avancement des tâches), une barre de consigne rapide et les agents en cours |
| **Claude Code** | Les agents et les sessions menées dans le dossier, en direct : ce qu'elles font, fichiers modifiés, tokens consommés. Chaque conversation porte un nom court qui la résume (rédigé par l'IA branchée dans Studio, remis à jour quand elle avance), apparaît dans la barre latérale et le fil d'Ariane, et peut être arrêtée ou supprimée (son journal part à la corbeille du Mac). Sous la consigne, ce qu'il reste de ton abonnement Claude en pourcentage (session de 5 heures, semaine) et le délai avant réinitialisation |
| **Code** | Dossier local, branches locales (avance / retard), PR et activité, **revue IA** des changements en cours ou de la branche ; ouverture dans VS Code, le Finder ou le Terminal |
| **Flux** | Le parcours de chaque branche façon gitflow : en cours → PR ouverte → prête à fusionner → fusionnée → publiée (Release), avec CI et revues ; au-dessus, l'état de chaque workflow GitHub Actions (dernière exécution, branche, durée, précédentes), relu toutes les 30 s tant qu'une exécution tourne ; **Relancer** sur une exécution en échec ou annulée relance ses jobs en échec (même commit ; jeton avec le droit Actions en écriture). Le bouton graphe d'un workflow (déplié pour le premier) montre ses **jobs en graphe**, en direct (relu toutes les 5 s pendant l'exécution) : dépendances lues dans le fichier du workflow, état, durée, attente d'un runner, étape en cours ; un clic sur un job affiche ses étapes et le lien vers ses logs. Dessous, l'**historique** : réussite, durée médiane, attente du runner, et la durée des 20 dernières exécutions (cliquer une barre l'affiche dans le graphe) |
| **Serveur** | L'état du VPS ou de la VM du projet, joint en SSH, et ses agents |
| **Docker** | Les conteneurs du projet sur ce Mac (en cours ou arrêtés, ports cliquables, ceux lancés par un agent) et ses images (app Mac) ; ceux du serveur sont dans l'onglet Serveur |
| **Tâches · Notes** | Ce qui est tagué `#projet/<nom>`. L'onglet Notes commence par la note du projet, puis ses sous-notes et les notes taguées ; en dessous, les notes que la note du projet cite ou qui la citent (`[[Titre]]`), avec « Ranger ici » |
| **Site** | Le site du projet : lancé **en local** depuis le Mac (adresse, pages vues, requêtes), **construit** (`build` et ses variantes `build:prod`…, notification à la fin), et vérifié **en ligne** (code, temps de réponse) |
| **Mobile** | L'app mobile du projet (Expo, React Native, Flutter, Capacitor, Xcode, Gradle) : lancée sur un **simulateur iOS** ou un **émulateur Android** du Mac, avec l'**écran de l'appareil** en direct et ses réglages de test. L'onglet n'apparaît que si le projet a une app mobile |

**Icône et couleur** : chaque projet a une icône dessinée (vingt-six au choix : code, app, fusée, appareil photo, vidéo, boutique, café, chat…) qui joue un petit geste au survol. Elle est devinée du nom du projet ; un clic sur l'icône, en tête de la page du projet, ouvre le choix de l'icône et de la couleur, écrits dans le bloc (`icône: camera`, `couleur: violet`).

**Projets de réseaux sociaux** (`type: social`, et facultativement `tiktok: @compte`) : choisis « Réseaux sociaux » à la création. Ces projets n'ont ni dépôt ni dossier ; leurs onglets sont **Recos photo**, Agents, Tâches et Notes.

- **Recos photo** (app Mac pour Claude Code ; Claude, OpenAI ou un modèle local qui lit les images ailleurs) : glisse jusqu'à 8 photos (ou ⌘V), dis pour quoi elles sont, et Praline, la stratège du projet, les classe pour TikTok. Chaque photo est notée de 0 à 100 sur quatre signaux (accroche dans la première seconde, lisibilité en 9:16, sujet clair, originalité), avec ses pièges (texte sous les boutons, sujet trop petit). Pour la photo choisie : un aperçu 9:16 avec les zones que cachent les boutons et la légende de TikTok (un glisser recadre la photo), le texte à l'écran, la légende et 3 à 5 hashtags, le genre de son à choisir, le moment de publication et un plan pour chaque format (vidéo faite des photos, carrousel, photo seule). On lui pose ensuite des questions dans le même fil. L'onglet **Publier** télécharge l'image 9:16 recadrée (texte écrit dessus ou non), copie le plan, ou l'enregistre en note du projet. Les notes sont des estimations relatives aux photos envoyées, jamais des prévisions de vues ; sans statistiques du compte, le moment de publication est un repère général. Rien n'est publié sur TikTok depuis Studio.
- Les photos sont réduites à 1 280 px avant l'envoi et gardées avec leur séance dans la base locale (chiffrée avec le reste quand le coffre est ouvert). Avec Claude Code, elles partent dans le message lui-même : Claude Code reste sans aucun outil et ne lit aucun fichier.
- Le **dossier local** est choisi dans le sélecteur de macOS et reste dans les réglages de l'app Mac : il n'est jamais écrit dans une note ni synchronisé. L'app n'en lit l'état Git qu'en lecture seule.
- **Revue IA** : le diff est lu en local, montré, puis envoyé à l'IA branchée seulement après ton clic ; la revue peut être enregistrée comme note du projet.
- **Sessions** : l'app Mac lit les journaux locaux de Claude Code (`~/.claude/projects/…`), en lecture seule ; rien ne quitte la machine.
- **Site en local** (app Mac) : l'onglet Site cherche un site dans le dossier du projet (racine, `site/`, `web/`, `docs/`, `dist/`…). Un dossier avec un `index.html` est servi par Studio lui-même, sur `127.0.0.1` uniquement, avec le compte des pages vues, des requêtes et des données servies. Un projet Next.js, Astro, Vite, Nuxt ou SvelteKit est lancé avec son script (`npm run dev`, ou pnpm, yarn, bun selon le fichier de verrou) : Studio affiche l'adresse annoncée et la sortie du serveur. Tout s'arrête d'un clic, et à la fermeture de l'app. Le suivi du site en production (monitoring, consommation, visiteurs) viendra avec le serveur du projet.
- **Mobile** (app Mac) : l'onglet Mobile cherche une app dans le dossier du projet (racine, `mobile/`, `app/`, `ios/`, `android/`, `apps/mobile/`…) et la lance sur l'appareil choisi : `expo start --ios`, `react-native run-ios`, `flutter run` (avec **Recharger** à chaud), `cap run`, un build Xcode suivi de son installation sur le simulateur, ou `./gradlew installDebug` ; une notification annonce la fin d'un build natif. La liste des appareils réunit les simulateurs iOS (Xcode) et les émulateurs Android (SDK dans `~/Library/Android/sdk` ou `ANDROID_HOME`) : Studio les démarre, les éteint, et montre l'écran de celui qui est choisi, rafraîchi toutes les deux secondes. À côté, ce qu'on vérifie sans cesse : apparence **claire ou sombre**, **taille du texte** (jusqu'aux tailles d'accessibilité), **barre d'état de démonstration** (9:41, réseau et batterie pleins), **lien profond** à ouvrir (`monapp://ecran`), **capture** en pleine définition sur le Bureau. Comme pour le site, la page ne transmet ni chemin ni commande, et rien de cela ne se pilote à distance. Les agents Claude Code lancés dans un dépôt qui contient une app mobile reçoivent une consigne en plus : penser zones sûres, clavier, mode sombre et grandes tailles de texte, et regarder l'écran du simulateur démarré (`xcrun simctl io booted screenshot`) plutôt que lancer un build natif.
- **Docker** (app Mac, lecture seule) : Studio lit le moteur Docker par sa socket (Docker Desktop, OrbStack, Colima, Rancher Desktop), sans lancer `docker` ni aucun shell, et ne peut ni lancer, ni arrêter, ni supprimer quoi que ce soit. Un conteneur appartient au projet quand il a été lancé par Docker Compose ou un devcontainer depuis le dossier d'un de ses dépôts, ou depuis la copie isolée d'un agent (marqué « agent »), ou qu'il en monte un dossier ; une image, quand un de ses conteneurs l'utilise ou que Compose l'a construite pour lui. L'onglet se relit toutes les 5 secondes, la vue d'ensemble a sa carte, et l'**accueil** liste les conteneurs en cours du Mac avec leur projet.

### Agents Claude Code

Dans l'onglet **Claude Code** d'un projet, tu écris une consigne, Claude Code travaille dans le dépôt, et tu suis tout en direct (app Mac).

- **Modifier** : l'agent travaille dans une **copie isolée** du dépôt (worktree Git dans `.claude/worktrees/`, exclue de `git status`). Ton dossier n'est jamais touché. Ensuite : **Revue** IA, **VS Code**, **Publier** ou **Supprimer**.
- **Plusieurs dépôts** (l'app, son site, son API…) : l'agent les voit tous. Chaque dépôt a son dossier sur le Mac, affiché sur sa carte avec un bouton **Changer**. Studio retrouve seul les clones rangés à côté du dossier du projet (d'après leur remote GitHub) ; pour les autres, **Cloner** ou **Choisir son dossier** depuis la carte. En mode Modifier, chaque dépôt reçoit sa copie isolée, du même nom ; **Publier** pousse la même branche et ouvre une pull request dans chaque dépôt modifié, les PR se citant entre elles.
- **Étapes** : le panneau range les copies par étape, chacune de sa couleur — **au travail** (ambre), **à publier** (orange), **PR ouverte** (bleu), **fusionné** (violet) — avec un bandeau de compteurs en tête ; les sessions et la barre latérale reprennent la même couleur, et ce qui est livré s’efface.
- **Analyser** : lecture seule, Claude Code explore et propose.
- **À voix haute** : le bouton micro, à côté de **Lancer** ou de **Envoyer**, dicte la consigne ou la réponse dans le champ (à la suite du texte déjà écrit) ; un second clic termine, tu relis et tu envoies. La transcription est faite sur l'appareil (app Mac ou iPhone).
- **Notes et tâches** : joins des notes du projet à une consigne (« Joindre des notes » : une fenêtre avec filtre et « Tout cocher »), ou confie directement une note (bouton **Claude Code** de l'éditeur, onglet Notes) ou une tâche (onglet Tâches). Dans l'onglet **Notes** du projet, coche plusieurs notes puis envoie-les d'un clic à Claude Code (une consigne, ou un agent par note) ou à la page Claude, qui ne lit que les notes jointes.
- **Branche mère et sous-branches** : quand plusieurs agents partent ensemble en mode Modifier (« 3× … », un par note ou un par ligne), Studio crée une **branche mère** et chaque agent travaille sur sa **sous-branche**, partie de la mère. Dans « Copies des agents », le groupe s'affiche ensemble : compare les agents (Revue, VS Code), puis **Fusionner dans la mère** commite le travail retenu et le fusionne dans la mère (en cas de conflit, rien n'est fusionné et les fichiers en cause sont indiqués). On publie ensuite la mère, en une seule PR. Chaque agent sait qu'il travaille en parallèle d'autres sur la même demande.
- **Plusieurs agents d'un coup** : commence la consigne par **« 3× »** (ou « x3 », « 3 agents : ») pour confier le même travail à 3 agents, aussi depuis la grille des Agents ; ou la liste « Un agent » du formulaire répartit la consigne en **un agent par note** jointe ou **un agent par ligne** ; Studio demande confirmation, puis les lance en parallèle, chacun dans sa copie isolée (huit à la fois au plus). Ce qui n'a pas pu partir reste dans la consigne.
- **Sessions** : toutes les sessions Claude Code du projet, y compris celles lancées hors de Studio, avec leur fil, les fichiers touchés et les tokens ; chacune peut être **reprise**, ou **supprimée** depuis la liste (corbeille de la ligne, ou **Faire le ménage** pour en supprimer plusieurs d'un coup ; les journaux partent dans la corbeille du Mac). Les cartes des agents terminés se retirent d'une croix.
- **Sous-agents automatiques** : pour une même consigne, Claude Code confie de lui-même des parties du travail à des sous-agents (exploration du code, parties indépendantes, relecture), qui tournent en parallèle et lui rendent un résumé. Le bouton **Sous-agents** de la consigne ouvre le réglage, propre à chaque projet : les couper, laisser Studio **créer les spécialistes utiles selon la consigne** (explorateur pour une demande large, relecteur dès qu'elle a plusieurs parties, testeur, rédacteur, intégrateur ; ils restent dans l'équipe du projet, modifiables), combien tournent ensemble (4 par défaut), leur modèle par défaut, et tes **spécialistes** (nom, rôle, consigne, modèle, lecture seule ou outils de l'agent ; des modèles prêts : explorateur, relecteur, testeur, rédacteur). Un sous-agent a les droits de l'agent, pas plus : même copie, mêmes outils, même bulle ; il ne délègue pas à son tour.
- **Fils des sous-agents** : les tâches que Claude délègue pendant une conversation apparaissent dans son en-tête. Un clic ouvre le fil du sous-agent (lecture seule), le fil d'Ariane suit (… › conversation › sous-agent), on passe d'un sous-agent à l'autre, et **Épingler** le garde dans la barre latérale, sous sa conversation.

**Publier** transforme une copie en pull request, en un clic. Studio propose le message de commit au format [Conventional Commits](https://www.conventionalcommits.org/fr/) (`feat`, `fix`, `chore`…), rédigé par l'IA d'après la consigne, le compte rendu de l'agent et le diff, dans le style des commits récents, puis un nom de branche assorti (`feat/…`). Un orchestrateur enchaîne ensuite seul :

1. la mise à jour de la copie sur la dernière version de la branche principale distante, sans commit de fusion ;
2. en cas de conflit, la reprise de la session de l'agent qui a écrit la copie pour qu'il le résolve (deux essais) ;
3. la vérification qu'aucun marqueur de conflit ne reste ;
4. un seul commit, puis le push (`--force-with-lease`) et l'ouverture de la pull request.

Si l'agent ne parvient pas à résoudre, la publication s'arrête et te donne la liste des fichiers en conflit. Une seule tâche tourne à la fois par copie, et elle continue même si la fenêtre de publication est fermée. Le jeton GitHub a besoin de « Pull requests : lecture et écriture » pour ouvrir la PR ; sans ce droit, Studio ouvre la page de la PR sur GitHub, déjà remplie.

**Déjà livré, plus reproposé** : Studio relit le dépôt distant (au plus toutes les 90 s, et à la fin de chaque discussion avec un agent) et reconnaît une branche fusionnée dans la branche principale, qu'elle l'ait été par merge, rebase ou squash. Une copie fusionnée sans nouveau travail n'est plus proposée à la publication : elle repart d'elle-même de la dernière version de la branche principale, sur une nouvelle branche. Une même discussion peut ainsi livrer **plusieurs branches** ; **Nouvelle branche** fait la même chose sans attendre la fusion (la branche poussée garde sa PR). Les branches livrées par chaque copie s'affichent sous elle, fusionnées ou en attente.

**Messages en attente** : pendant qu'un agent travaille, tu peux continuer à lui écrire. Tes messages s'affichent « en attente » dans le fil (tu peux en retirer un) et lui sont remis ensemble, en une seule consigne, dès qu'il a fini son tour : dans l'ordre, chacun délimité, avec la règle « le plus récent l'emporte » s'ils se contredisent. Studio ne coupe jamais l'agent de lui-même : pour être lu tout de suite, clique sur **Intervenir** (`⌘⇧↩`) au lieu de « Mettre en attente » ; le tour en cours est arrêté, l'agent lit ton message (avec ceux déjà en attente), puis reprend dans la même conversation et la même copie. S'il s'est arrêté ou a échoué, les messages restent en attente jusqu'à ce que tu cliques sur **Envoyer maintenant** ou que tu répondes.

**Mémoire du dépôt** : chaque agent lit d'abord `contexte.md`, à la racine du dépôt, au lieu de réexplorer le code : où se trouve chaque chose, les conventions, les pièges déjà rencontrés. En mode Modifier, il y ajoute à la fin de son travail ce qu'il a appris de durable, et le crée s'il manque ; le fichier part avec ses changements, dans la même pull request. Les deux consignes se modifient ou se vident dans Réglages → Consignes et contexte.

**Garde-fous** : `--restricted` (fichiers confinés au dossier de travail), `--permission-mode dontAsk` (tout ce qui n'est pas listé est refusé, sans question) et une liste explicite d'outils (lecture, écriture). Sur le Mac, chaque agent tourne dans une **bulle macOS** (Seatbelt, avec tout ce qu'il lance) : il n'écrit que dans sa copie, le `.git` de son dépôt et les caches des outils, et ne peut lire ni tes notes, ni les données de Studio, ni les autres projets, ni les autres sessions. Dans cette bulle, il a en mode Modifier le terminal complet (`git`, `gh`, `npm`…). Sans bulle (réglage **Terminal isolé** décoché, ou agent sur un serveur), aucune commande ne s'exécute, sauf si tu coches **Commandes** au lancement. Pas de réglages, hooks ni serveurs MCP de l'utilisateur ; huit agents au plus, 90 minutes au plus.

**Autorisations** — Réglages → **Autorisations des agents** (app Mac) règle ce que les agents ont le droit de faire, et montre les outils que reçoit Claude Code dans chaque mode :

- **Commandes** : celles que permet la case **Commandes**, une par ligne, au format des règles de Claude Code (`npm run *`, `cargo test *`, `npm ci`…). Par défaut `npm test` et `npm run …`. L'agent reçoit la liste dans sa consigne ; une commande hors liste est refusée, et le nombre d'actions refusées s'affiche sous son fil, avec un lien vers ce réglage. Claude Code laisse toujours passer de lui-même quelques commandes en lecture seule (`ls`, `whoami`…). Une réponse dans la discussion garde les commandes du tour précédent.
- **Toutes les commandes** (terminal sans restriction) et **Aussi en mode Analyser** (qui travaille dans le dossier du projet, pas dans une copie) : désactivés par défaut, avec un avertissement.
- **Web** : recherche et lecture de pages (`WebSearch`, `WebFetch`), désactivé par défaut.
- **Navigateur** : l'agent pilote un navigateur ([Playwright MCP](https://github.com/microsoft/playwright-mcp), lancé par `npx`, sans fenêtre, profil vide à chaque lancement) pour ouvrir des pages, cliquer, remplir des formulaires et faire des captures, sur les seuls sites listés (une origine par ligne : `exemple.fr`, `http://localhost:5173`). Désactivé par défaut, sur le Mac seulement ; il faut Node.js et Google Chrome. Le même navigateur sert à l'IA de Studio quel que soit son fournisseur (Claude, OpenAI, modèle local) : page Claude, « Demander à l'IA » (case **Navigateur**) et automatisations avec `outils: navigateur` (`native/Shared/Browser.swift`, client MCP sur stdio).
- **Notes et tâches du projet** : activé par défaut. L'agent peut ajouter des tâches et des notes au projet d'où il est lancé : il les écrit à la fin de son compte rendu, dans un bloc `studio-tâches` (une tâche par ligne, échéance facultative comme « demain » ou `@2026-12-01`) ou `studio-note Titre`, et Studio les crée quand il a fini, avec le tag du projet. Les blocs sont retirés du compte rendu, la carte de l'agent dit ce qui a été ajouté, et rien d'existant n'est modifié ni supprimé. Au plus 20 tâches et 5 notes par tour. Cela ne donne aucun outil de plus à Claude Code. Si la note « Tâches » est verrouillée, elles attendent son déverrouillage.
- **Dossiers des outils** : ajoutés en tête du `PATH` des agents. Ouvert depuis le Dock, Studio n'a qu'un PATH minimal : un agent ne trouverait pas `cargo` ni les outils de Homebrew.

Ces réglages restent sur le Mac. Un appareil lié ne peut ni les lire ni les modifier, ni demander les commandes ; un agent lancé sur un serveur n'a jamais de commandes.

#### Agents : tous les projets, côte à côte et en grille

Il n'y a **qu'une page Agents**, pour tous les projets (barre latérale → **Agents**). Un clic sur un projet de la barre latérale ouvre cette même page **filtrée** sur lui ; l'onglet Agents d'un projet est le même composant, filtré sur ce projet. L'ancien Espace agents n'est plus une vue à part.

- **À gauche, la liste** des fils de **tous** les projets, groupés par urgence : **À toi**, **Au travail**, **Prêts à publier**, **Récents**. Chaque fil porte la pastille de couleur de son projet et son nom en sous-ligne. Au-dessus, des puces de filtre : **Tous**, puis un projet chacune (⌥0 à ⌥9) ; le fil choisi est retenu pour chaque filtre.
- **Le centre a quatre modes**, en haut à droite : **1** un fil (⌘1), **2** deux fils côte à côte (⌘2), **4** grille de quatre (⌘4), **Auto**, qui ouvre d'office les agents qui travaillent. **⇧⌘A** et la palette (« Agents en grille ») ouvrent les Agents en grille de quatre. Chaque vue suit un agent en direct (fil, actions, réponses) et a son propre champ pour lui répondre : ⌘↵ envoie, ⇧⌘↵ interrompt le tour en cours. Une vue vide lance un nouvel agent dans le projet choisi (Modifier ou Analyser) ; un clic sur un fil de la liste l'ouvre dans la vue choisie.
- **Nouveau fil** (⌥N) demande le projet quand le filtre est « Tous » (1 à 9 au clavier, Entrée pour celui par défaut) ; filtré sur un projet, il y crée directement le fil. Une action sur un fil (archiver, renommer, publier…) vaut toujours pour le projet du fil, pas pour le filtre.
- **Rafraîchissement** : le fil affiché se relit vite ; les autres projets plus lentement (agents ~10 s, conversations ~45 s, copies ~60 s), trois lectures au plus à la fois.
- **Les sous-agents y travaillent sous tes yeux** : sous l'en-tête d'une vue, la bande **Équipe** liste les sous-agents de la conversation (état, dernière action, fichiers et lignes +/−) ; un clic ouvre un sous-agent dans sa propre vue, en lecture seule, et le mode Auto lui en donne une tant qu'il travaille. Chaque modification de fichier apparaît dans le fil sous forme de diff, au moment où elle est faite.
- **Échanges** (bouton tableau d'une vue, ou T) : le fil de ce que les agents se disent, dans l'ordre : consignes que l'agent principal donne à ses sous-agents, comptes rendus qu'ils lui rendent, messages du tableau d'équipe (« explorateur → principal »), et tes propres consignes à l'équipe. L'onglet Fichiers garde le tableau brut.
- **Diffuser** envoie la même consigne à plusieurs vues à la fois : une réponse pour chaque agent affiché, un nouvel agent pour chaque vue vide cochée.
- **Clavier**, dans la grille et hors champ de saisie : 1–8 choisit une vue, C crée un agent, R répond, F agrandit la vue, X la vide, D diffuse, T ouvre les échanges, P publie. Dans la liste : / cherche, ⌥↑ / ⌥↓ fil précédent ou suivant.

Le mode, le filtre et ce que montre chaque vue sont gardés sur l'appareil.

#### La page Agents en détail

La page **Agents** est la face d'un projet (app Mac) et occupe tout l'écran : les conversations Claude Code du projet, présentées comme une discussion de groupe plutôt que comme un fil technique. La liste des fils tient lieu de barre latérale, avec le projet en tête (un clic pour en changer) ; il n'y a plus de rangée d'onglets, les autres vues du projet sont sous **Outils** (« … »).

- **Des prénoms** : l'agent principal s'appelle Moka, l'explorateur Filou, le relecteur Réglisse, le testeur Griffe… Chaque message porte son auteur, son rôle, l'heure, et « @Prénom » quand il s'adresse à quelqu'un.
- **Ce qu'un humain dirait** : qui confie quoi à qui, les comptes rendus (repliés), la question qui t'attend, et à la fin la carte du résultat avec **Publier la PR**. Les outils, fichiers lus et commandes restent derrière **Vue technique**.
- **Une seule page Agents, un filtre par projet** (voir plus haut) ; les agents ne se parlent qu’au sein d’une même consigne : rien ne passe d’un projet à l’autre.
- **Fils par urgence** : ceux qui t'attendent, puis ceux au travail (avec l'action en cours), ceux prêts à publier, les terminés.
- **Plan de l'équipe** dans le fil : une ligne par sous-agent, ce qu'il fait, ce qui est fini. La colonne Équipe se rouvre d'un clic sur les chats.
- **Colonne de droite** : trois onglets, **Team** (qui fait quoi), **Code** et **Aperçu**, avec les avatars de l'équipe toujours visibles dans l'en-tête ; la discussion garde toute la largeur et la colonne s'élargit à la poignée. **Aperçu** montre les captures d'écran des agents (← → pour passer de l'une à l'autre) et le site local du projet, sur ordinateur et téléphone à la fois ou à la seule largeur d'un ordinateur, d'une tablette ou d'un téléphone ; il se recharge quand l'équipe du fil termine. **Code** montre une puce par agent (étape, chrono) et, comme les « Files changed » de GitHub, l'arbre des fichiers modifiés (point vert sur ceux en cours d'écriture) et les modifications de la copie en direct : un bloc repliable par fichier, numéros de ligne, ajouts en vert, retraits en rouge. Un clic sur un fichier, ou le bouton d'agrandissement, ouvre la colonne par-dessus la discussion (Échap la referme). L'onglet et la largeur sont retenus.
- **Le champ** : `@` écrit à un agent, `[[` lie une note du projet (son contenu part chiffré avec le message), `/` lance une commande ; ↑ dans un champ vide reprend le dernier message. Au survol d'un message : copier, citer, garder en note du projet.
- **Skills** : une note portant `#skill` est un savoir-faire réutilisable (marche à suivre, conventions). `/` puis son titre le joint au message ; « Nouveau skill » et « Gérer les skills » sont dans le même menu. Les skills du dossier `.claude/skills` de Claude Code ne sont pas chargés : les agents de Studio démarrent sans les réglages de l'utilisateur.
- **Serveurs** : quand le projet a un serveur, un nouveau fil choisit où l'équipe travaille (ce Mac ou le serveur).
- **Choix du modèle** : avec « Auto », l'orchestrateur range la consigne dans un niveau (léger, courant, profond, interface) et prend le modèle de ce niveau ; un clic sur la pastille « Auto » règle le modèle de chaque niveau (Claude, Fable, modèle local Ollama…). Une interface complexe part sur le modèle du niveau « Interface », et un spécialiste **designer** rejoint l'équipe.

#### Planification

**Planification** (barre latérale, app Mac) est une file d'attente de consignes pour les agents Claude Code :

- **Quand** : maintenant, à une date et une heure, de façon récurrente (`jours ouvrés 18h`, `tous les jours 2h`, `toutes les 2h` ; pas moins de 15 minutes), ou **à la réouverture de la fenêtre de 5 h** de ton abonnement.
- **Fenêtre épuisée** : les consignes attendent et repartent seules à la réouverture. Il faut pour cela que Studio connaisse tes limites (Réglages → IA → **Afficher mes limites**) ; sinon elles partent sans attendre.
- **Réserve de journée** (Règles) : entre 9 h et 19 h, Studio te garde 30 % de la fenêtre ; une consigne planifiée attend plutôt que d'entamer cette part. Réglable, désactivable.
- **Garde-fous** : deux lancements au plus par passe, jamais deux fois le même créneau, pas de réessai en boucle, un seul rattrapage pour une récurrente, et une récurrente ne se relance pas par-dessus sa propre exécution. Une consigne datée dont l'heure est passée de plus de 12 h ne part pas.

Comme les automatisations, la planification tourne tant que l'application est ouverte.

#### Jauge d'usage

En bas de la barre latérale, une jauge montre en permanence l'usage de l'IA : fenêtre de 5 h et semaine de l'abonnement Claude Code, tokens du mois face au budget pour les clés API Claude et OpenAI, modèle local chargé. Un clic ouvre le détail de toutes les sources. Chaque fournisseur est un « lecteur » de [`src/integrations/quota.ts`](src/integrations/quota.ts) (`register`) : en ajouter un ne demande rien d'autre.

Le rail de gauche compte deux zones de plus : **Tableau de bord** (vue d'ensemble : agents en cours, projets, activité) et **Utilisation** (jetons et appels par modèle et par jour, sur 7, 30 ou 90 jours). La barre du haut, sur toutes les pages, montre la charge CPU et GPU de la machine qui exécute les agents : le Mac, ou le serveur quand l'app passe par le service autonome.

### Serveurs et pilotage à distance

**Serveur** (VPS, VM) : relie un hôte SSH (alias de `~/.ssh/config` ou `utilisateur@hôte`), l'utilisateur au besoin (champ **Utilisateur**, prioritaire sur le `User` de `~/.ssh/config`) et le dossier du projet sur ce serveur. Studio affiche son état (charge, mémoire, disque, dépôt, Claude Code), ouvre un terminal SSH, et y lance des agents Claude Code avec les mêmes garde-fous. Connexion par clé uniquement (`BatchMode`), au choix :

- **ta configuration SSH** (`~/.ssh/config`, agent SSH), dont Studio ne voit rien ;
- **une clé gardée par Studio**, créée dans l'app (Ed25519) ou importée d'un fichier : la clé privée est chiffrée dans le trousseau macOS de ce Mac (jamais synchronisée), ne passe jamais par la page ni par le disque en clair, et n'est chargée que dans un agent SSH privé à Studio, le temps que l'app est ouverte. Elle seule est proposée au serveur. Studio affiche la commande qui installe sa clé publique sur le serveur. Après chaque reconstruction de l'app, macOS redemande une fois l'accès à la clé.

Un serveur jamais vu n'est accepté qu'après confirmation de son empreinte, ajoutée alors à `~/.ssh/known_hosts` ; une empreinte changée est refusée.

**Plusieurs serveurs par projet** (production, préproduction…) : chacun a son nom, sa connexion, ses extensions et son onglet ; **Ajouter un serveur** en relie un de plus, et le choix de machine d'une consigne propose chacun d'eux. **Tester la connexion**, dans le formulaire, essaie les champs saisis avant d'enregistrer : connexion SSH, empreinte (à confirmer sur place), clé acceptée, dossier du projet, Git et Claude Code.

**Fiche Machine** : Studio lit le serveur comme on le ferait dans une console, sans rien y installer. Emplacement (ville, pays et région d'après les métadonnées de l'hébergeur : Hetzner, AWS, Google Cloud, Azure, DigitalOcean, Scaleway, Vultr, Oracle ; fuseau, adresse publique), puissance (vCPU, cœurs et modèle du processeur, fréquence, cache, mémoire et swap, disques SSD ou NVMe, débit de la carte réseau) et capacités (volumes et leur remplissage, virtualisation, jeux d'instructions, carte graphique, sudo, logiciels installés). **Localiser l'adresse IP** demande, sur un clic seulement, à ipinfo.io où se trouve l'adresse publique : la requête part du serveur.

**Extensions du serveur**, à cocher une par une : **Docker** (conteneurs, projets Compose, processeur et mémoire, journaux ; démarrer, arrêter, redémarrer) et **Kubernetes** (`kubectl`, `k3s` ou `microk8s` : nœuds, déploiements, pods, journaux ; redémarrage d'un déploiement, suppression d'un pod). Chaque action demande confirmation. Depuis un appareil lié, on ne fait que lire leur état.

Les commandes distantes sont fixes et protégées, et la configuration reste dans l'app Mac.

**À distance** : depuis l'iPhone (ou un autre ordinateur) lié au Mac, tu suis les agents, lances une consigne, reprends ou arrêtes une session — via la liaison chiffrée de bout en bout. Sur le Mac, chaque appareil doit être autorisé (Réglages → Appareils → « Peut piloter Claude Code sur ce Mac ») ; seules ces actions passent, jamais les commandes ni la publication, et chacune est signalée sur le Mac. Studio doit rester ouvert sur le Mac.

#### Service autonome (VPS, sans Mac)

`studio serveur` ([`server/studio-server.ts`](server/studio-server.ts), Node ≥ 22.18, aucune dépendance) sert l'app web depuis un serveur Linux et y lance lui-même les agents Claude Code : ni app ni Mac allumé. Il n'écoute que sur `127.0.0.1` ; on le publie sur son réseau privé avec `tailscale serve --bg 8787` (HTTPS, tailnet seulement, jamais `tailscale funnel`). L'installation complète (compte dédié, unité systemd durcie) est en tête de [`server/studio-server.service`](server/studio-server.service).

- **Appairage** : un navigateur inconnu n'obtient que la page d'appairage. Le code (20 caractères, usage unique, 15 minutes, 5 essais) s'affiche dans le terminal du serveur ou par `studio serveur code`. Le navigateur reçoit un cookie `HttpOnly`, `Secure`, `SameSite=Strict`, dont le serveur ne garde que l'empreinte. `studio serveur devices` liste les appareils, `studio serveur revoke <id>|all` les révoque.
- **Identité Tailscale** : `STUDIO_USERS=toi@exemple.fr` n'accepte que ces comptes du tailnet (en-tête posé par `tailscale serve`), en plus de l'appairage. `STUDIO_HOSTS` fixe les noms d'hôte acceptés.
- **Garde-fous** : refus de tourner en root, contrôle de l'hôte et de l'origine sur chaque requête, journal sans consigne ni jeton, état en `700`/`600` dans `~/.studio-server`. Les agents n'ont pas Bash, pas d'outils web sans `--web`, et ne lisent ni l'état du service, ni `~/.ssh`, ni les jetons. Sous Linux il n'y a pas de bulle : le cloisonnement vient du compte dédié et de l'unité systemd.
- **Dépôts** : chaque projet est cloné (dépôt GitHub de sa pile) ou créé sous `~/studio` (`STUDIO_ROOT`). Réglages : `STUDIO_PORT`, `STUDIO_STATE`, `STUDIO_NAME`, `STUDIO_MAX` (agents simultanés, 4 par défaut).
- **Limites** : seules les actions d'un appareil lié passent (suivre, lancer, reprendre, arrêter) ; pas encore de publication (commit, PR) ni d'images depuis cette page. Notes et projets vivent dans le navigateur, sur l'origine du serveur : vides à la première visite, à ramener par la synchronisation habituelle (« Synchronisation entre appareils », non essayée depuis cette origine). Tailscale voit les métadonnées de connexion, pas le contenu.

### Automatisations

Une **automatisation** est une consigne en langage naturel, écrite dans une note, que l'IA exécute avec des outils — lire et ranger les notes, créer des tâches, lire l'activité Linear et GitHub, ouvrir des tickets.

````markdown
```agent
nom: Tri des captures
outils: notes
déclencheur: capture
---
Range la capture sous les bons tags
et ajoute les actions à mes tâches.
```
````

- **Quand** : à la demande, à heure fixe (`planning: jours ouvrés 9h`, `vendredi 17h`, `toutes les 2h`), ou à chaque événement (`déclencheur: capture`, `linear`, `github`, `tâche`).
- **Sûreté** : toute écriture est soumise à ton accord ; le contenu des notes et des événements est transmis comme donnée, jamais comme consigne.
- **Page Automatisations** : modèles prêts à l'emploi (revue du matin, tri des captures, notifications Linear changées en tâches, veille GitHub, bilan de la semaine), pause, et journal des exécutions.

Les automatisations planifiées tournent tant que l'application est ouverte, avec un rattrapage unique au retour.

### Intelligence artificielle

Studio se branche sur **Claude**, **OpenAI** ou un **modèle local** : les appels partent directement de l'app vers le fournisseur, avec ta clé. Réglages → IA affiche la consommation des clés API — tokens du mois par fournisseur et par modèle, et ce qu'il reste sur le budget mensuel que tu fixes.
**Claude Code, avec ton abonnement et sans clé API** — sur Mac, Studio peut passer par le Claude Code installé sur la machine : Réglages → Intelligence artificielle → carte **Claude Code**. Studio le détecte, guide l'installation et la connexion si besoin, puis un clic sur **Utiliser Claude Code** en fait le fournisseur par défaut.

- Dans ce rôle, Claude Code tourne **sans ses propres outils** (`--tools ""`), sans serveur MCP, sans tes réglages ni tes hooks, sans session enregistrée, dans un dossier vide propre à Studio. Il ne lance aucune commande et ne lit aucun fichier.
- Les automatisations gardent leurs outils (ranger une note, créer une tâche…) : Claude Code renvoie les appels sous forme structurée, Studio les exécute, avec ton accord pour toute modification.
- La consommation passe par les limites de ton abonnement : elle est comptée à part du budget des clés API.
- **Utilisation de l'abonnement** : les tokens consommés par Claude Code sur ce Mac (5 dernières heures, aujourd'hui, 7 jours, par modèle), lus dans ses journaux locaux, toutes sessions confondues. Sur demande (**Afficher mes limites**), la part utilisée de la session de 5 heures et de la semaine, comme `/usage` : Studio lit alors la connexion de Claude Code dans le trousseau (macOS demande ton accord) et interroge `api.anthropic.com`, en lecture seule. Le jeton ne quitte jamais l'app native et n'est jamais renouvelé par Studio. Une fois activée, la part restante s'affiche aussi sous la consigne de l'onglet **Claude Code** de chaque projet, y compris depuis un appareil autorisé à piloter le Mac (il ne reçoit que les pourcentages).

**Consignes et contexte** — Réglages → Consignes et contexte réunit tout ce que Studio envoie à l'IA en plus de ta demande, avec une estimation en tokens :

- **Agents Claude Code** : les blocs ajoutés à leur consigne (cadre, mode Modifier ou Analyser, mémoire du dépôt, économie de contexte, façon de travailler, tes propres consignes), le seuil à partir duquel le contexte est résumé, et les appels accessoires. Gardés sur le Mac, ils valent pour tous les agents, y compris ceux lancés depuis un appareil lié.
- **Automatisations** : les blocs de la consigne système (rôle, compte rendu, sous-agent, règles), le nombre d'étapes au plus, la taille du résultat d'un sous-agent, le cache de prompt.
- **Tâches de fond** : le modèle léger des noms de conversation, messages de commit et résumés du journal, leurs consignes, celle de la revue de code.
- **Contexte envoyé** : la taille maximale des notes jointes, du diff, des demandes d'une journée.

Chaque consigne peut être rétablie à son texte d'origine, et tout d'un coup.

#### Modèles locaux

**Modèles** (barre latérale, app Mac) installe et lance des modèles ouverts avec [Ollama](https://ollama.com), sans terminal :

- **Catalogue** : Qwen, Llama, Mistral, Gemma, gpt-oss, DeepSeek… avec leurs tailles. Chaque taille dit si elle tournera bien sur la machine (mémoire, carte graphique), et lesquels savent appeler des outils. Tout autre modèle d'Ollama ou de Hugging Face s'installe par son nom.
- **Installation en un clic**, avec progression, débit et temps restant ; elle continue si tu changes de vue, et une notification annonce la fin. Si Ollama manque, Studio l'installe (sur le Mac : l'app officielle, signature vérifiée par macOS avant toute copie).
- **Serveurs** : les serveurs SSH de tes projets apparaissent à côté de « Ce Mac ». Studio y installe Ollama (script officiel, avec root ou sudo sans mot de passe) et y déploie les mêmes modèles. Tout passe par SSH : Ollama n'écoute que sur le serveur lui-même, aucun port n'est ouvert.
- **Utiliser** : un modèle installé devient l'IA de Studio en un clic (automatisations, panneau IA des notes, page Claude), ou s'essaie dans une conversation qui n'est pas gardée. Les requêtes passent par l'app Mac : pas d'`OLLAMA_ORIGINS` à régler.

Un modèle sur ton Mac ne fait rien sortir de ta machine. Un modèle sur un serveur reçoit tes demandes par SSH : choisis un serveur à toi. Depuis un iPhone lié, un modèle géré par Studio n'est pas joignable (le pont `models` reste sur le Mac).


#### Boutiques (Shopify, publicité Meta, marketing)

**Boutiques** (barre latérale, app Mac) relie des boutiques Shopify à tes projets : une boutique par projet (`shopify: nom.myshopify.com` dans le bloc projet, `meta: act_…` pour son compte publicitaire), autant de boutiques que tu veux. Le projet gagne un onglet **Boutique**.

- **Connexion** : directement dans **Boutiques** (ou Réglages → Boutiques). Le formulaire demande l'adresse `nom.myshopify.com`, les accès, et le projet de la boutique (Studio peut en créer un à son nom) ; une boutique ajoutée sans projet s'y rattache d'un clic. Pour Shopify, une app créée dans l'admin de la boutique (jeton `shpat_`) ou dans le Dev Dashboard (identifiant et secret) ; pour Meta, un jeton d'accès à ton compte publicitaire. Les identifiants restent dans le coffre.
- **Chiffres** : ventes, commandes, panier moyen, conversion, produits les plus vendus, canaux, par jour et face à la période précédente.
- **Commandes, produits, clients, réductions** : expédier avec un numéro de suivi, noter une commande, modifier une fiche, un prix, un stock, créer un code de réduction. Chaque écriture se confirme.
- **Publicité** : campagnes Meta, dépense, clics, achats, ROAS, par emplacement ; pause et budget. Une campagne se compose depuis un produit et se crée toujours **en pause** : c'est toi qui l'actives. Facebook Marketplace n'a pas d'API pour publier une annonce : Studio le propose comme emplacement de publicité (avec le fil), prépare le texte de l'annonce à copier, et le catalogue passe par le canal « Facebook & Instagram » de Shopify.
- **Marketing** : fiches produit, annonces Marketplace, textes de publicité, e-mails, écrits par un modèle local d'Ollama (Studio conseille le mieux adapté à ta machine) ; le résultat s'applique à la fiche après relecture.
- **Notes** : un bloc ` ```shopify ` affiche les chiffres dans une note (`ventes 30j par jour`, `commandes à expédier`, `stock < 5`, `produit: handle`, `pub 7j`, `objectif 5000`…), et l'onglet Boutique liste les notes du projet. L'IA (outil `boutique`) lit la boutique du projet et propose des modifications, toujours soumises à ton accord ; elle peut mettre une publicité en pause, jamais en lancer.

Seule l'app Mac parle à Shopify et à Meta ; rien ne passe par un serveur de Studio.

### Synchronisation entre appareils

Réglages → Appareils → « Lier un appareil ». Un secret de 128 bits passe d'un écran à l'autre (QR code ou copier-coller via le presse-papiers universel). Il chiffre une courte poignée de main relayée par `ntfy.sh` — qui ne voit que du chiffré, non stocké — puis les notes passent en direct entre appareils (WebRTC), et en temps réel tant que les deux sont ouverts.

- Une note modifiée des deux côtés garde la version perdante dans l'historique.
- Sans réseau : « Paquet chiffré », à envoyer par AirDrop, Messages…

## Sécurité et vie privée

| Sujet | Garantie |
| --- | --- |
| **Stockage** | Tout vit sur l'appareil, dans IndexedDB. Aucun compte, aucun serveur, aucune télémétrie. |
| **Coffre** | Une clé maîtresse aléatoire de 256 bits chiffre (AES-GCM) chaque enregistrement — notes, historique — ainsi que les clés API et les appareils liés. |
| **Déverrouillage** | Mot de passe (PBKDF2, 600 000 itérations), jamais stocké ; en option, passkey Face ID / Touch ID dans un navigateur (WebAuthn, extension PRF) ou, dans les apps natives, secret aléatoire du trousseau que la biométrie libère. Verrouillage automatique après inactivité. |
| **Réseau** | La politique de sécurité (CSP) de `index.html` n'autorise que `api.anthropic.com`, `api.openai.com`, `api.linear.app`, `api.github.com`, `ntfy.sh`, `localhost`, et les domaines des extensions (`api.spotify.com`, `accounts.spotify.com`, `*.app.n8n.cloud`, `api.figma.com`), contactés seulement si tu les actives. Une clé ne peut donc pas partir ailleurs, même en cas de faille. Aucune image distante n'est chargée. Seul cadre permis : l'aperçu Figma (`embed.figma.com`), ouvert à la demande. |
| **IA** | Les notes sont **fermées à l'IA à l'origine** (Réglages → IA → « Notes lisibles par l'IA ») : tant que c'est coupé, ni contenu ni titre ne part. Une fois activé, seules les notes que tu lies à une demande partent ; celles taguées `#privé`, jamais. Une note chiffrée n'est jamais lue d'office (notes du projet, contextes IA, « Tout cocher ») : elle part seulement si tu la lies toi-même, une fois déverrouillée, et la reverrouiller la détache. Les notes liées à un agent Claude Code voyagent **scellées** (AES-256-GCM, clé à usage unique) : le Mac ne les déchiffre qu'au lancement de cet agent, et ni la consigne gardée, ni les files d'attente, ni les appareils liés n'en voient le clair. Limite à connaître : une fois lues par l'agent, elles figurent dans le journal que Claude Code tient sur le Mac. Chaque exécution travaille dans un périmètre, un projet ou Général, et ses outils ne voient que les données de celui-ci (`integrations/scope.ts`). Linear n'est lisible que depuis un projet relié à un projet Linear (nom exact), jamais en Général. Toute action d'écriture d'un agent (créer une note, une issue…) demande ton accord. |
| **Synchronisation** | Chiffrée de bout en bout ; le relais ne voit que du chiffré. |
| **Sauvegarde** | L'export JSON est chiffré par mot de passe quand le coffre est actif. |

Le coffre s'active dans Réglages → Sécurité (`⌘,`).

> [!IMPORTANT]
> Les données vivent dans IndexedDB (base `carnet`). Vider les données du site efface les notes : l'export JSON (palette → « Exporter tout en JSON ») sert de sauvegarde.

Pour signaler une faille, contacte le mainteneur en privé via [GitHub](https://github.com/MTthoas) plutôt que d'ouvrir une issue publique.

## Développement

### Scripts

| Commande | Rôle |
| --- | --- |
| `npm run serve` | Build en continu et serveur local sur `http://localhost:8000` |
| `npm run watch` | Build en continu, sans serveur |
| `npm run build` | Compile `src/` dans `dist/` : un seul `app.js` minifié, CSS minifié, service worker avec la liste des fichiers et une version de cache calculée sur leur contenu |
| `npm run typecheck` | Vérifie les types (TypeScript strict, sans aucun `any` implicite) |
| `npm run check` | Vérifie le build : fichiers cités présents, cache hors ligne complet, aucune clé d'API dans le dépôt |
| `npm run verify` | Les trois à la suite (ce que lance la CI) |
| `npm run site` | Sert le site vitrine (`site/`) sur `http://localhost:4321` |

Les seules dépendances sont TypeScript et esbuild, pour le développement. Les scripts de `scripts/` sont du TypeScript exécuté directement par Node.

### Architecture

```
index.html, manifest.webmanifest   page et installation (copiés dans dist/ au build)
css/app.css                        styles, thèmes clair et sombre (importe css/*.css : news, pulse, activity, team, noteseal, sky, attach, stack, motion, commerce/)
src/                               TypeScript strict
  app.ts            interface : vues, éditeur, palette, raccourcis (point d'entrée)
  boot.ts           thème appliqué avant le premier affichage
  types.ts          types du domaine : Note, Version, vues, API de l'application
  env.d.ts          pont vers l'app native (Touch ID, notes vocales, notifications)
  core/             données et sécurité — aucun code d'interface
    store.ts          notes, index des liens et tags, versions, import/export, fusion entre appareils
    db.ts             IndexedDB, chiffrement transparent des enregistrements
    crypto.ts         AES-GCM, PBKDF2, HKDF
    vault.ts          coffre : clé maîtresse, mot de passe, passkey, biométrie, secrets
    biometric.ts      pont vers Touch ID / Face ID de l'app native
    events.ts         bus d'événements : les sources annoncent, les automatisations s'abonnent
    native.ts         pont générique vers l'app native (inactif dans un navigateur)
    update.ts         mise à jour automatique de l'app Mac depuis les Releases du dépôt
  features/         pages et fonctions de l'app
    home.ts           accueil
    chat.ts           page Claude : conversation avec les outils de l'IA, ouverte depuis un projet et bornée à lui
    workspace.ts      grille d'agents embarquée dans la page Agents (côte à côte, grille de quatre, Auto)
    models.ts         Modèles locaux : machines, modèles installés, catalogue (modelcatalog.ts), essai
    commerce/         Boutiques : page.ts (onglet et vue), shop*.ts (Shopify), ads.ts (Meta), marketing*.ts (modèle local), fence.ts (bloc de note)
    social/           projets de réseaux sociaux : recos.ts (onglet Recos photo : classement, aperçu 9:16, légende, image à publier)
    tasks.ts          tâches, sous-tâches, échéances, tickets Linear
    board.ts          Kanban générique (glisser-déposer, clavier, tactile)
    voice.ts          notes vocales (transcription sur l'appareil)
    terminal.ts       tiroir de terminaux du projet (onglets, scinder, ports, « Envoyer à Moka », échec → Moka)
    commands.ts       bloc ```commandes (commandes enregistrées à copier) et leur recherche dans la palette
    hub.ts            réglages, coffre, agents, blocs spéciaux, liaison d'appareils
    projects/         model.ts (bloc ```projet, tags), page.ts (cockpit), flux.ts,
                      review.ts (revue IA), sessions.ts (agents Claude Code, publication), notepick.ts (choix des notes à joindre),
                      subagents.ts (équipe de sous-agents du projet), autoteam.ts (spécialistes créés selon la consigne),
                      team.ts (bande Équipe, diffs en direct, fil Échanges),
                      items.ts (notes et tâches créées par les agents), site.ts (site du projet lancé en local), mobile.ts (app mobile, simulateurs, écran en direct), stack.ts (architecture, API, données, tests, environnements), attach.ts (images jointes aux consignes), docker.ts (conteneurs et images)
    news.ts           page Nouveautés (bento de la dernière, mosaïque par semaine, recherche), fiches après une mise à jour, fenêtre « mise à jour prête »
    permissions.ts    réglages des autorisations des agents Claude Code (commandes, web, notes et tâches, PATH), gardés sur le Mac
    automations.ts, help.ts, onboarding.ts
  integrations/     services extérieurs, appelés directement depuis l'app
    ai.ts             Claude, OpenAI, modèle local : boucle d'agent et outils ; `vision` pour les demandes avec photos
    noteseal.ts       notes liées à un agent Claude Code : scellées avant de partir vers le Mac
    scope.ts          périmètres de l'IA : ce que ses outils voient d'un projet (ou de Général)
    usage.ts          consommation de l'IA : tokens par mois, fournisseur et modèle
    tuning.ts         consignes et limites de contexte de l'IA, modifiables dans les réglages
    link.ts           liaison et synchronisation entre appareils (WebRTC)
    remote.ts         pont vers les agents Claude Code, sur le Mac ou via un Mac lié
    linear/           api.ts (GraphQL typé), page.ts, render.ts, notifications.ts
    github/           api.ts (actualité des dépôts), page.ts
  lib/              outils sans état : markdown, calc, schema, graph, qr, fuzzy, diff, zip, vt (émulateur de terminal)
  plugins/          registre d'extensions, plugins maison (GitHub, Linear) et optionnels (Spotify, n8n, Figma)
  ui/               kit.ts (icônes, menus, fenêtres), caret.ts (curseur), chart.ts (graphiques),
                    sky.ts (ciel du fond), motion.ts (transitions et animations d'interface),
                    projicons.ts (icônes des projets, animées, et leur sélecteur),
                    termview.ts (écran de terminal : rendu de lib/vt.ts, clavier, sélection)
  sw/sw.ts          service worker (compilé avec les types « worker »)
native/             apps Mac et iPhone (Swift) et leurs scripts de build
  Shared/
    Shell.swift         coquille commune : app web embarquée, servie par le schéma interne carnet://
    Biometrics.swift    Touch ID / Face ID et trousseau pour le coffre
    Dictation.swift     notes vocales, transcrites sur l'appareil
    Notify.swift        notifications système et pastille de l'icône
    ClaudeCode.swift    Claude Code comme moteur d'IA (sans outils)
    ClaudeUsage.swift   utilisation de l'abonnement Claude
    Updater.swift       mise à jour de l'app Mac depuis les Releases
    Projects.swift      dossiers de projet, état Git, copies isolées
    Agents.swift        agents Claude Code et leurs garde-fous
    Orchestrator.swift  publication : mise à jour, conflits, commit, push
    Sessions.swift      lecture des sessions Claude Code locales
    Servers.swift       serveurs joints en SSH : options, port, empreinte de l'hôte
    Terminals.swift     terminaux de projet : shell local ou SSH dans un pty, intégration shell, reprise
    SSHKeys.swift       clés SSH de Studio : trousseau, agent SSH privé
    ServerExtensions.swift  extensions du serveur : Docker, Kubernetes
    Sites.swift         site d'un projet en local : détection, serveur de fichiers, script dev, builds notifiés
    Mobile.swift        app mobile d'un projet : détection, simulateurs et émulateurs, lancement, écran, réglages de test
    Stack.swift         cockpit d'un projet : analyse des dépôts (paquets, routes, schémas, variables attendues, tests), scripts du package.json lancés et suivis
    Docker.swift        conteneurs et images Docker du Mac (lecture seule, par la socket du moteur)
    Models.swift        Ollama sur le Mac ou sur un serveur (par SSH) : état, installation, modèles, chat
  macOS/, iOS/        points d'entrée de chaque plateforme
site/               site vitrine de Studio : HTML, CSS et JS statiques, sans build ni dépendance
scripts/            build.ts (esbuild), check.ts et site.ts, exécutés directement par Node
bin/studio          commande de lancement
contexte.md         mémoire du dépôt pour les agents : lue en premier, tenue à jour par eux
```

**Règles**

- `lib/` et `core/` n'importent jamais `features/` ni `integrations/` ; seules les pages touchent à l'interface.
- Toute donnée venue de l'extérieur (sauvegarde, autre appareil, API) est validée avant usage.
- Un élément d'interface manquant lève une erreur explicite (`need()`) plutôt qu'un plantage obscur.
- Côté natif : les liens externes s'ouvrent dans le navigateur, les exports passent par les panneaux du système, et la page ne fournit jamais de chemin de fichier à l'app.

### Plugins

Les fonctions de Studio se branchent sur un registre d'extensions ([`src/plugins/registry.ts`](src/plugins/registry.ts)). GitHub et Linear y sont enregistrés comme plugins maison ([`src/plugins/builtin.ts`](src/plugins/builtin.ts)) ; les plugins **optionnels** s'activent dans Réglages → Extensions et ne tournent que tant que Studio est ouvert, sans aucun serveur :

- **Shopify**, **Meta Ads** et **Kubernetes** : éteintes par défaut comme les autres. Éteintes, Boutiques, la publicité et les sections Kubernetes d'un serveur n'apparaissent nulle part (barre latérale, palette, onglet de projet, réglages, outils de l'IA) ; aucune donnée n'est effacée, les rallumer les fait revenir. Meta Ads demande Shopify.
- **Spotify** ([`src/plugins/spotify.ts`](src/plugins/spotify.ts)) : titre en cours, commandes de lecture et volume (curseur, son coupé) en bas de la barre latérale, et dans la palette. Connexion OAuth PKCE avec ta propre app Spotify (Client ID seul, aucun secret) ; les commandes demandent Spotify Premium.
- **n8n** ([`src/plugins/n8n.ts`](src/plugins/n8n.ts)) : envoie captures, tâches terminées, nouveautés Linear et GitHub, ou la note ouverte, à un webhook n8n (n8n Cloud ou n8n local).
- **Figma** ([`src/plugins/figma.ts`](src/plugins/figma.ts)) : un bloc ` ```figma ` (une adresse par ligne) affiche les maquettes, prototypes et tableaux FigJam en grand dans Studio (consultation, pas édition) ; la page d'un projet liste les fichiers Figma cités dans ses notes. Un jeton personnel facultatif (lecture seule) ajoute leur nom, leur dernière modification et les commentaires ouverts.

Un plugin est un objet `Plugin` : il déclare ses réglages (`settings`, la page se construit dessus ; `secret: true` range la valeur dans le coffre), les domaines qu'il contacte (`hosts`), et ce qu'il ajoute : bloc de barre latérale (`sidebar`), commandes de palette (`commands`), panneaux de projet, actions (`data-plug="<id>:<action>"`), abonnement aux événements de Studio et minuteries (`start`). Il ne reçoit que son `PluginAPI` : ses propres réglages et secrets, jamais le coffre. Pour en ajouter un : un fichier dans `src/plugins/`, un `registry.register(…)` dans `builtin.ts`, et ses domaines dans `connect-src` (`index.html`). Prochaine étape : des plugins chargés hors du dépôt, isolés et soumis à permissions.

### Intégration continue et versions

La CI ([`.github/workflows/build.yml`](.github/workflows/build.yml)) tourne à chaque pull request et à chaque push sur `main` :

| Job | Rôle |
| --- | --- |
| **Vérifications** | Types TypeScript stricts, build, cache hors ligne complet, aucune clé d'API dans le code |
| **Apps Mac et iPhone** | Sur un seul runner macOS : construit `Studio.app` et vérifie sa signature (notarisée si les secrets Apple existent), puis compile l'app iPhone pour l'appareil, sans signature (`Studio-iOS.ipa`) |
| **Publication** | Sur `main` et sur les tags `v…` : crée la Release (Mac, web, `Studio-iOS.ipa`, source SideStore `apps.json`) et publie le paquet |

Une pull request ne compile les apps natives que si elle touche à `native/`, au workflow, aux dépendances ou aux scripts de build, et alors pour Apple Silicon seulement (`STUDIO_ARCHS=arm64`) : une PR qui ne change que l'app web est vérifiée en une vingtaine de secondes. Le build complet (binaire universel, signature, publication) se fait une seule fois, sur `main`, après la fusion.

Chaque push sur `main` publie une Release `v1.0.<n>` avec `Studio-macOS.zip` et `Studio-web.zip`, ainsi que le paquet `@mtthoas/studio` (l'app web compilée) dans GitHub Packages. Un tag `v…` fait de même avec son propre nom.

### Signature et notarisation

Par défaut, l'app est signée « ad hoc » : elle fonctionne, mais macOS refuse de l'ouvrir après un téléchargement par navigateur. Pour que le zip des Releases s'ouvre d'un double-clic, il faut un compte [Apple Developer Program](https://developer.apple.com/programs/) (payant) et cinq secrets dans le dépôt (Settings → Secrets and variables → Actions). La CI signe et notarise alors chaque version publiée ; sans eux, rien ne change.

| Secret | Contenu |
| --- | --- |
| `MACOS_CERTIFICATE` | Le certificat **Developer ID Application** et sa clé privée, exportés en `.p12` depuis Trousseaux d'accès, puis encodés : `base64 -i certificat.p12 \| pbcopy` |
| `MACOS_CERTIFICATE_PWD` | Le mot de passe choisi à l'export du `.p12` |
| `APPLE_ID` | L'adresse du compte Apple Developer |
| `APPLE_TEAM_ID` | L'identifiant d'équipe (10 caractères, visible dans le compte développeur, rubrique Membership) |
| `APPLE_APP_PASSWORD` | Un mot de passe d'app créé sur [account.apple.com](https://account.apple.com) (Connexion et sécurité → Mots de passe pour app) |

En local, `SIGN_IDENTITY="Developer ID Application: … (ÉQUIPE)" ./native/build-mac.sh` signe de la même façon (droits dans [`native/macOS/Studio.entitlements`](native/macOS/Studio.entitlements)). Sans cette variable, la signature reste locale.

### Héberger la version web

Sers le dossier `dist/` produit par `npm run build` (ou le contenu de `Studio-web.zip`) sur n'importe quel hébergement statique en HTTPS, GitHub Pages par exemple. Tous les chemins sont relatifs : l'app fonctionne dans un sous-dossier. La version du cache hors ligne change d'elle-même à chaque build.

### Site vitrine

Le dossier `site/` contient la page de présentation de Studio : des fichiers statiques, sans build, sans bibliothèque ni script extérieur, avec sa propre politique de sécurité (aucune requête sortante). Les polices sont servies depuis le dossier lui-même (`site/fonts/`, avec leur licence). `npm run site` le sert en local ; dans l'app Mac, l'onglet **Site** du projet le lance d'un clic.

Il est publié sur **GitHub Pages** ([mtthoas.github.io/Studio](https://mtthoas.github.io/Studio/)) par [`.github/workflows/pages.yml`](.github/workflows/pages.yml), avec l'app web construite dans `app/` ([mtthoas.github.io/Studio/app](https://mtthoas.github.io/Studio/app/), installable sur iPhone depuis Safari) : chaque push sur `main` qui touche `site/` ou l'app envoie le dossier tel quel (ou à la main : Actions → Site → Run workflow). À faire une seule fois dans le dépôt : Settings → Pages → Source « GitHub Actions ». Tous les chemins sont relatifs, le site fonctionne donc aussi dans un sous-dossier ou sur un autre hébergement statique.

## Contribuer

Les pull requests sont bienvenues.

1. Crée une branche depuis `main` (`feat/…`, `fix/…`, `chore/…`).
2. Vérifie que `npm run verify` passe.
3. Ouvre une pull request vers `main` et coche la case de l'accord de contribution.

Le détail et l'accord de contribution sont dans [CONTRIBUTING.md](CONTRIBUTING.md). Seul le mainteneur fusionne les pull requests ([`CODEOWNERS`](.github/CODEOWNERS)).

## Licence

Copyright © 2026 Matthias ([@MTthoas](https://github.com/MTthoas)). Studio est un logiciel libre publié sous **[GNU AGPL-3.0](LICENSE)**.

- Tu peux utiliser, étudier, modifier et redistribuer Studio, gratuitement.
- Si tu distribues une version modifiée, ou si tu la proposes comme service en ligne, tu dois publier son code source complet sous la même licence. Impossible donc d'en faire un produit fermé.
- Le propriétaire peut proposer Studio sous d'autres licences (double licence, par exemple pour un usage commercial fermé) : contact via GitHub.
- Les versions publiées avant le passage à l'AGPL restent disponibles sous licence MIT.
