# Intégrations (quota, plugins, IA et périmètres, modèles locaux, boutiques, GitHub)

Notes lues par l'IA : notes.md. Autorisations des agents : agents.md.

## Jauge d'usage
- **Jauge d'usage** (bas de la barre latérale, partout) : `src/integrations/quota.ts` = registre de lecteurs par fournisseur (`register`, `sources()`, `refresh`, `onChange`, `fiveHour()`) ↔ `src/features/usagebar.ts` (`ub-`, `css/usage.css`, `data-ub`).
- Quota : `resetsAt` en ms alors que le natif rend des secondes ; `cc.usage()` gardé 5 min car il relit les journaux. `html()` ne rend que `#usage-side` ; le détail est un popover attaché à `document.body` (il survit aux rendus de la barre).
- Les limites de l'abonnement restent un opt-in (`quota.limits('enable')` sur clic seulement) ; `claude limits` avec `op` vide ne lit qu'un drapeau.
- Barre : `lines()` rend une carte par source (deux au plus), titrée par `provider()` (« Claude », « OpenAI »… : « 5 h » seul ne disait pas d'où il venait), compteur principal (`best()`), jauge, libellé et `resets()`.
- Puis une ligne `.ub-mod` par modèle entamé (`seven_day_opus|sonnet|fable`, clés dans `fetch` de `ClaudeUsage.swift`) : Opus/Sonnet seulement entamées, Fable dès qu'Anthropic la renvoie, même à 0 % (abonnements éligibles seulement). Le lecteur `local` rend null sans modèle chargé ou choisi.
- Clé non documentée : `seven_day_fable`, sinon `seven_day_overage_included` rangée sous ce nom (hypothèse non vérifiée sur une vraie réponse). Libellés aussi dans `LIMS` (`sessions.ts`) et `CC_WINDOWS` (`hub.ts`).
- Tokens des agents : Claude Code écrit une réponse sur plusieurs lignes JSONL (même `message.id`), seule la dernière a le vrai `output_tokens` ; `Sessions.swift`/`server/sessions.ts` gardent le max par champ (`usage`), comme `ClaudeUsage.swift`. Jamais « première ligne vue ».
- Graphique projet (`agent daily`) et Journal : `dayTokens` en jour local (clés de `chart.lastDays`), sous-agents compris (`sideFiles`). Wrapper : `recordCc` (`ai.ts`) compte chaque modèle de `modelUsage` du résultat de `claude -p`, pas seulement le principal.
- Origine d'une ligne JSONL : champ `entrypoint` (`sdk-cli` = agents Studio, `cli`/vide = terminal, autre = IDE). `ClaudeUsage.swift` `local()` renvoie `days` (jour|src|modèle) et `slots` (10 min, 7 j) ; page Utilisation, fenêtre : `usage.events` (`carnet.ai.usage.events`) + `quota.samples` (`studio.usage.limitSamples`, relevés des limites).
- claude.ai, appli et autres machines : invisibles en tokens, seulement dans le `pct` officiel des limites (courbe sous l'histogramme de la fenêtre).
- Piège : `#sidebar` est en `overflow: hidden` et `css/sidebar.css` (bloc « Ouverture et fermeture ») force `min-width: var(--side-w)` sur chaque enfant direct, plus fort que `#usage-side { min-width: 0 }`.
- Un enfant direct avec marges latérales doit retrancher ses marges (règle `:is(#usage-side, .side-foot)`), sinon il dépasse à droite, coupé.

## Extensions et plugins
- **Extensions éteintes par défaut** : `shopify`, `meta` (`needs: 'shopify'`), `kube`, `spotify`, `n8n`, `figma` dans `src/plugins/builtin.ts` ; tester par `registry.active('<id>')` (`switched(id)` = l'interrupteur seul).
- Boutiques suit tout seul : `shopify.supported()` et `meta.supported()` incluent l'extension, donc `commerce.available()` aussi ; `meta.whyNot()` donne le message. Kubernetes : `infra.ts` (champ caché `keepkube` garde `kube` sur le serveur quand l'extension est éteinte).
- Un plugin ne peut pas encore déclarer de vue : celle de Boutiques est câblée dans `app.ts`.
- **Plugins** : `src/plugins/registry.ts` (types `Plugin`, `PluginAPI`, activation, cycle de vie, clics `data-plug="<id>:<action>"`), enregistrés dans `builtin.ts`. Optionnels : `spotify.ts`, `n8n.ts`, `figma.ts`.
- Un plugin peut rendre des blocs ```<langage> (`fences`, appelés par `hub.fenceFor` après les blocs maison). Réglages (onglet `extensions`) générés par `src/features/plugins.ts`.
- Barre latérale : `#plug-side`, redessiné seul par `registry.refresh()` ; chaque plugin y enveloppe son widget dans une `.plug-card` (`css/app.css`, près de `.side-foot`). Événements délégués depuis `app.ts` : clic `data-plug`, formulaire `data-plug-form`, `change` `data-plug-change` (curseurs).
- **Spotify, autorisations** : le jeton garde ses `scope` ; ajouter un scope à `SCOPE` n'affecte pas les connexions existantes, d'où les tests du type `canVolume` et l'invitation à se reconnecter.
- **Pas de serveur ni de lien entrant** : le schéma `carnet` n'est pas déclaré au système, un retour OAuth ne peut pas rouvrir l'app (Spotify passe par une adresse locale à recopier).
- (suite) Un domaine choisi par l'utilisateur (n8n auto-hébergé) reste bloqué par la CSP tant qu'il n'est pas dans `connect-src`.

## IA : périmètres, modèles locaux, réseau
- **Périmètres de l'IA** (cloisonnement par projet) : `src/integrations/scope.ts`. Toute exécution reçoit `ctx.scope` (projet ou `GENERAL`) ; `toolset` (`ai.ts`) filtre chaque outil avec `noteIn`/`taskIn`/`repoIn`/`needLinear`.
- Linear n'existe qu'avec un projet dont le champ `linear:` désigne un projet Linear au nom exact (`projectByName`). Les automatisations prennent leur périmètre avec `projet:` ; les événements portent une `origin` (`core/events.ts`), `hub.onEvent` ne les livre qu'au bon périmètre.
- Règle : tout nouvel outil ou source de données pour l'IA doit passer par ce filtre.
- **Modèles locaux** (vue `models`, Mac seulement, `models.available()`) : `src/features/models.ts` (cibles « Ce Mac » + serveurs de `infra.knownServers`, clics `data-ml`, écouteurs sur `.ml-root`, styles `.ml-*` en fin de `css/app.css`),
- (suite) catalogue à la main `modelcatalog.ts` (tailles approximatives, `tools`).
- **Catalogue, traduction** : kind `translate` (TranslateGemma officiel, Hunyuan-MT 1.5 via le dépôt communautaire `MedAIBase/…`, + Gemma 4, Mistral Small 3.2, Qwen 3.5, Aya). Ids à namespace permis (`/`, majuscules) ; `entryOf` compare sans casse. Capture : pont /tmp avec une réponse `models status`.
- Pont `type: "models"` → `Models.shared.handle` (`native/Shared/Models.swift`) : tout par `curl` vers `127.0.0.1:11434` de la cible (local, ou SSH via `Servers.launch`), jamais d'URLSession ni de tunnel ; `pull` et `install` = tâches en mémoire relues par `jobs`.
- (suite) Hors de `REMOTE_ALLOWED` (installe et exécute).
- L'IA de Studio l'emprunte quand `AiConfig.localVia` vaut `mac` ou `server` (`managedChat` dans `ai.ts`, action `chat`) ; `''` = l'ancienne adresse `localUrl` jointe par la page. Contrat complet en tête de `Models.swift` et dans les types de `models.ts`.
- **« Load failed »** : échec réseau brut de WebKit (CORS, hors ligne, délai). `post` (`ai.ts`) le traduit (`NetworkError`) ; l'autotest de `native/macOS/main.swift` vérifie que `api.anthropic.com` reste joignable depuis la page.

## Boutiques et commerce
- **Boutiques** (Mac seulement, `commerce.available()`) : `src/features/commerce/page.ts` = coquille (onglet `boutique` du projet, montré par `projectsPage.tabsOf(p)` seulement si `p.shopify` ou `p.meta` ;
- (suite) vue `commerce` = toutes les boutiques du coffre, même sans projet, avec le formulaire de `shop-setup.ts`).
- `attach`/`attachMenu` rattachent une boutique à un projet, nouveau ou existant. Sections : `shop-*.ts` (Shopify, `.sh-`), `ads.ts` (Meta, `.ad-`), `marketing*.ts` (Ollama local, `.mk-`), `fence.ts` (bloc de note ```shopify, `.sf-`, se remplit par `data-sf-key`).
- API : `src/integrations/shopify/api.ts`, `meta/api.ts` ; outils IA `shopify/tools.ts` (clé d'outil `boutique`, bornés à la boutique du projet du périmètre). Réglages : onglet `commerce` de `hub.ts` (`shop.settings` + `ads.settings`).
- (suite) Identifiants : `vault.secret('shopify')` (liste) et `vault.secret('meta')`.
- Tout appel passe par `native.call('commerce', 'shopify'|'meta'|'status')` (`native/Shared/Commerce.swift`) : ni CORS ni `connect-src`. Changement de section : évènements `commerce:go` / `commerce:open`.
- **Commerce, limites** : Marketplace n'a pas d'API de publication (emplacement de pub seulement, jamais seul) ; une campagne Meta se crée toujours en `PAUSED`, l'IA n'a aucun outil pour activer ou créer une pub.
- Rien n'a encore tourné sur une vraie boutique : requêtes GraphQL (2026-04) et Marketing API (v25.0) à vérifier au premier essai.

## GitHub
- **Lecture** : tout passe par `api` (`src/integrations/github/api.ts`), qui partage les requêtes simultanées, resert 20 s puis revalide par ETag (`forget(repo)` force) : pas de `fetch` à côté, jamais de modification en place des données rendues (partagées).
- `flow()` porte aussi les workflows Actions (`Flow.actions`, du même `/actions/runs`), affichés par `actionsHTML` (`flux.ts`) ; `flux.mount` relit toutes les 30 s tant qu'une exécution tourne (un nouvel appel remplace la boucle) ;
- (suite) « Relancer » (`data-fx-rerun`) → `github.rerun` (écriture, droit Actions du jeton).
- **404, pas 403** : GitHub répond 404 pour un dépôt que le jeton ne voit pas (jeton à accès précis créé pour d'autres dépôts), pour l'API comme pour `git push` (« Repository not found »).
- (suite) Les refus passent par `refusal` (`GitHubError` avec `status` et `repo`, `github/api.ts`) et `gitError` (`Projects.swift`).
- Le push utilise les identifiants Git du Mac, la PR le jeton de Studio : l'un peut passer sans l'autre.

## Ollama pour les agents (venu d'agents.md)
- **Modèle Ollama pour les agents** : valeur `ollama/<nom>` (`LOCAL_PREFIX`, `isLocal`, `validModel` dans `drafts.ts` ; `MODEL_RE` reste réservé aux modèles Claude, sous-agents compris). Liste « Modèles locaux (Ollama) » de `modelOptions` par `loadLocalModels` (`sessions.ts`, op `status`, 5 min).
- Ollama dans le Salon : `setTune` appelle `loadLocalModels(onChange)` (sessions.ts) pour repeindre `.sl-comp select[name=model]` ; tout choix de modèle/effort du Salon devient aussi le défaut du projet (`setDefaults(c, pid)`, `prefs.projects` de `drafts.ts`, repli sur le dernier choix global), même dans un fil. Pont de capture : `models status` rend 2 modèles fictifs.
- **does not support tools**, Ollama sans outils (traduction…) : discussion seule. `Models.lacksTools` (/api/show) → `chatOnly` d'Agents.swift : `--tools ""`, `--system-prompt` court, ni équipe ni navigateur. Page : `noTools` (drafts.ts, champ `tools` de `models status`, sinon catalogue) étiquette « discussion », force le mode Analyser, exclu d'Auto.
- Ollama côté Mac : `Agents.localEnv` branche Claude Code sur `127.0.0.1:11434` de la machine de l'agent (Mac ou serveur), alias tous renvoyés vers ce modèle ; effort non envoyé.
