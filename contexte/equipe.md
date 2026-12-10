# Équipe : sous-agents, testeur, tableau d'équipe, groupes, orchestration

Consignes et lancement : agents.md. Interface (Salon, grille) : salon.md. Commandes du testeur : tests.md.

## Sous-agents
- **Sous-agents et `claude -p`** : un sous-agent en tâche de fond garde le processus ouvert après le compte rendu (plusieurs `result`, agent « occupé ») ; `AgentTeam.env` pose `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` et `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1`.
- Sous-agents, flux : un message de sous-agent porte `parent_tool_use_id` (`ingest` n'en garde que les outils). Doc : `code.claude.com/docs/en/sub-agents.md` et `cli-reference.md`.
- **Sous-agents d'une consigne** (outil `Agent`) : réglage par projet dans `drafts.ts` (`team(pid)`, `setTeam(pid, t)`, localStorage `studio.cc.subagents.<pid>`, ancien réglage global = valeur d'origine) ;
- (suite) fenêtre `[data-ag-sub]` dans `src/features/projects/subagents.ts` (`edit`, `label`, `body`, `PRESETS`).
- `body(pid, consigne, mode, commands)` part en `subagents` avec chaque `agent start` ; avec `Team.auto` (vrai à l'origine), `autoteam.pick` (`autoteam.ts`, heuristique locale : longueur, parties, mots-clés) ajoute les spécialistes de `PRESETS` (`Member.auto`, toast `lastCreated()`).
- Côté Mac, `AgentTeam` (`Agents.swift`) revalide, ajoute `Agent` à `--tools`, passe les spécialistes par `--agents`, la consigne par `prompt(edit:)`, les bornes par `env` ; `teams` garde le réglage d'une conversation pour ses messages en attente. Jamais pour l'orchestrateur (`internal`).

## Tableau d'équipe, groupes
- **Tableau d'équipe** (`AgentBoard`, `Agents.swift`) : `<dépôt>/.git/studio-equipe/<copie, ou groupe pour ses agents et sa mère>/`, un Markdown par auteur (`principal.md`, `agent-N.md`, `<sous-agent>.md`, `utilisateur.md`) contre les écritures concurrentes.
- Tableau : créé par `Agents.start` en mode Modifier sur ce Mac si l'agent a des sous-agents ou est d'un groupe ; consigne d'orchestration (plan, fichiers réservés, contrats, vagues) dans `AgentBoard.prompt`. Hors bulle : `--add-dir`.
- Tableau, pont : `agent board` (lecture, ou `note` → `utilisateur.md`), affiché par la grille du Salon (`toggleBoard`, touche T). Entrée `- [HH:MM] → destinataire : texte` ; `AgentBoard.read` produit `messages` (`at`, `from`, `to`, `text`) pour « Échanges ».
- **Groupes d'agents (branche mère)** : plusieurs agents en mode Modifier envoient `group` (`newGroup`, `studio-<sujet>-<MMJJ>-<HHMM>-<3 car.>`), `slot`, `of` à `agent start`.
- (suite) `Agents.start`, `ProjectFolders.groupMother` / `createWorktree(from:)` créent la copie mère puis `<groupe>-aN` depuis elle ; `groupPrompt` prévient du parallélisme.
- `agent mergechild` (`ProjectFolders.mergeChild`) commite la copie de l'agent puis `merge --no-ff` dans la mère, dans chaque dépôt ; conflit → `merge --abort` et fichiers renvoyés.
- Groupes, page : `groupOfCopy` range en familles (`listHTML`, `.ag-family`) ; pas de Publier/PR pour les agents d'un groupe (on publie la mère) ; fusions faites dans `studio.cc.mergedkids`. Pas de groupe pour un agent sur serveur.

## Testeur et orchestration (demande du 30 nov. 2026)
- **Testeur dédié qui signale sans corriger** (demande du 30 nov. 2026) : `AgentTeam.testerName = "testeur"` ; `testerLine` (`Agents.swift`) = « ne corrige rien, OK/KO, 20 lignes au plus », prime sur le rôle du preset. `Agents.start` : testeur effectif si `hasTester` et (`tests` ou bulle).
- **Tous les sous-agents ont Bash** (demande du 11 déc. 2026, annule celle du 30 nov.) : `AgentTeam.json` n'interdit plus que `Artifact` ; `otherLine` : vérifier sa part (typage, build ciblé, capture), suite complète au testeur. Sans shell, `shown(tester)` retire le testeur de `--agents` et de la consigne.
- `autoteam.pick(prompt, mode, commands)` ajoute `testeur` en dernier d'office en mode Modifier si `commands` ; `subagents.body(pid, texte, mode, commands)`, 4e argument = `body.tests` (`sessions.ts` ; `workspace.ts` ne le passe pas : défaut vrai).
- Sans Bash (case « Commandes » décochée, pas de bulle) : pas de testeur, `AgentBoard.prompt` dit « teste toi-même » ; la consigne `tests` d'`AgentTuning` n'est ajoutée que si `!tester`.
- **Orchestration** (`AgentBoard.prompt`) : 1 petite demande seul, sinon plan et contrats dans `principal.md` ; 2 lancer ensemble les indépendants ; 3 avec testeur : réconcilier, un seul passage du testeur sur un brief court (but, `git diff --name-only`, commandes, format) ; corriger soi-même.
- Brief du testeur (étape 3) : ne pas lancer les tests soi-même. Ancienne étape 3 (tester et relire soi-même) = seulement sans testeur.
- Explorateur sur Sonnet (choix du 6 déc. 2026, Haiku jugé trop juste) : `PRESETS` et ajout d'office dans `body()` (`subagents.ts`, niveau `standard` du routage). Un explorateur déjà enregistré dans un projet garde son modèle.
- **« Commit: » = prêt à publier** : consigne `edit` (`AgentTuning`) et étape 3 d'`AgentBoard` : sans tout fini et vérifié, dernière ligne « Inachevé : ce qui manque ». Le Salon (`unfinished`, salon.ts) refuse alors la carte « prêt à publier ».
