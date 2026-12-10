// Studio — coquille native commune à macOS et iOS.
// L'application web est embarquée dans le paquet (dossier « web ») et servie par un schéma interne
// carnet://app : rien n'est téléchargé, aucun serveur, les données restent dans le conteneur de l'app.
import WebKit
#if os(macOS)
import AppKit
#else
import UIKit
#endif

/// Sert les fichiers embarqués. Refuse tout chemin qui sortirait du dossier « web ».
final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: URL
    private static let types: [String: String] = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
        "svg": "image/svg+xml", "png": "image/png", "woff2": "font/woff2", "json": "application/json",
        "webmanifest": "application/manifest+json",
    ]

    init(root: URL) { self.root = root.standardizedFileURL }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: [:])!)
            task.didFinish()
            return
        }
        let mime = Self.types[file.pathExtension.lowercased()] ?? "application/octet-stream"
        let headers = ["Content-Type": mime, "Content-Length": String(data.count), "Cache-Control": "no-store"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

enum Shell {
    static let scheme = "carnet"
    static let start = URL(string: "carnet://app/index.html")!

    static func makeWebView(coordinator: ShellCoordinator, ephemeral: Bool = false) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        let root = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
        cfg.setURLSchemeHandler(AppSchemeHandler(root: root), forURLScheme: scheme)
        if ephemeral { cfg.websiteDataStore = .nonPersistent() }
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        cfg.userContentController.add(coordinator, name: "carnet")
        // Signale à la page qu'elle tourne dans l'app native (avant tout autre script).
        #if os(macOS)
        let platform = "mac"
        #else
        let platform = "ios"
        #endif
        cfg.userContentController.addUserScript(WKUserScript(
            source: "document.documentElement.dataset.native = '\(platform)';",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let web = WKWebView(frame: .zero, configuration: cfg)
        if #available(macOS 13.3, iOS 16.4, *) {
            web.isInspectable = ProcessInfo.processInfo.environment["CARNET_DEBUG"] != nil
        }
        coordinator.web = web
        #if os(macOS)
        // Un agent a envoyé des notes ou des tâches à son projet : la page vient les chercher (agent.items).
        _ = NotificationCenter.default.addObserver(forName: AgentItems.changed, object: nil, queue: .main) { [weak web] _ in
            web?.evaluateJavaScript("window.carnet && window.carnet.agentItems && window.carnet.agentItems()", completionHandler: nil)
        }
        // Un agent attend une confirmation (suppression, installation), ou n'en attend plus : la page relit la liste (agent.guard).
        _ = NotificationCenter.default.addObserver(forName: AgentGuard.changed, object: nil, queue: .main) { [weak web] _ in
            web?.evaluateJavaScript("window.carnet && window.carnet.agentGuard && window.carnet.agentGuard()", completionHandler: nil)
        }
        #endif
        web.navigationDelegate = coordinator
        web.uiDelegate = coordinator
        return web
    }
}

/// Liens, téléchargements, fichiers et messages de la page.
final class ShellCoordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    weak var web: WKWebView?
    var onTheme: ((Bool) -> Void)?
    /** La page a dit sa langue (« en » par défaut, « fr ») : rangée dans UserDefaults studio.lang pour les menus natifs. */
    var onLang: (() -> Void)?
    var onLoad: (() -> Void)?
    private var pending: [WKDownload: URL] = [:]

    // Messages envoyés par la page : window.webkit.messageHandlers.carnet.postMessage({...})
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        // Le pont est installé dans tous les cadres : seule la page de Studio elle-même (carnet://app) y a droit,
        // jamais un cadre intégré (Figma…) ni un document chargé hors de carnet://app.
        guard Self.trusted(message.frameInfo), let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        if type == "theme", let dark = body["dark"] as? Bool { onTheme?(dark) }
        if type == "lang", let l = body["lang"] as? String {
            let v = l == "fr" ? "fr" : "en"
            if UserDefaults.standard.string(forKey: "studio.lang") != v { UserDefaults.standard.set(v, forKey: "studio.lang"); onLang?() }
        }
        if type == "notify", let title = body["title"] as? String {
            Notifier.shared.post(title: String(title.prefix(200)), body: String((body["body"] as? String ?? "").prefix(500)), url: body["url"] as? String)
        }
        if type == "badge", let n = body["count"] as? Int { Notifier.shared.badge(max(0, n)) }
        if type == "bio", let action = body["action"] as? String, let id = body["id"] as? Int { biometric(action, id: id, body: body) }
        if type == "project", let action = body["action"] as? String, let id = body["id"] as? Int { project(action, id: id, body: body) }
        if type == "agent", let action = body["action"] as? String, let id = body["id"] as? Int { agent(action, id: id, body: body) }
        if type == "claude", let action = body["action"] as? String, let id = body["id"] as? Int { claude(action, id: id, body: body) }
        if type == "docker", let action = body["action"] as? String, let id = body["id"] as? Int { docker(action, id: id, body: body) }
        if type == "models", let action = body["action"] as? String, let id = body["id"] as? Int { models(action, id: id, body: body) }
        if type == "system", let action = body["action"] as? String, let id = body["id"] as? Int { system(action, id: id) }
        if type == "commerce", let action = body["action"] as? String, let id = body["id"] as? Int { commerce(action, id: id, body: body) }
        if type == "browser", let action = body["action"] as? String, let id = body["id"] as? Int { browser(action, id: id, body: body) }
        if type == "update", let action = body["action"] as? String, let id = body["id"] as? Int { update(action, id: id) }
        if type == "voice", let action = body["action"] as? String {
            Dictation.shared.send = { [weak self] payload in
                guard let data = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: data, encoding: .utf8) else { return }
                DispatchQueue.main.async { self?.web?.evaluateJavaScript("window.carnet && window.carnet.voice && window.carnet.voice(\(json))", completionHandler: nil) }
            }
            if action == "start" { Dictation.shared.start(locale: "fr-FR") } else { Dictation.shared.stop(cancel: action == "cancel") }
        }
    }

    // Réponse à la page : window.carnet.bio({ id, ok, ... })
    private func reply(_ payload: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(payload), let data = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async { self.web?.evaluateJavaScript("window.carnet && window.carnet.bio && window.carnet.bio(\(json))", completionHandler: nil) }
    }

    // Réponse générique à une demande de la page : window.carnet.reply({ id, ok, ... })
    // `isValidJSONObject` d'abord : sur un type non JSON (ArraySlice, Date…), `data(withJSONObject:)` lève une exception
    // Objective-C que `try?` n'attrape pas, et toute l'app plante. On répond alors une erreur à la page.
    private func answer(_ payload: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(payload) else {
            NSLog("Studio : réponse non sérialisable, remplacée par une erreur (%@)", payload.keys.sorted().joined(separator: ", "))
            return answer(["id": payload["id"] as? Int ?? 0, "ok": false, "message": "Réponse illisible du Mac."])
        }
        guard let data = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async { self.web?.evaluateJavaScript("window.carnet && window.carnet.reply && window.carnet.reply(\(json))", completionHandler: nil) }
    }

    #if os(macOS)
    /// Où chercher les conversations Codex d'un projet : dossiers de ses dépôts, dossier mère, dépôts GitHub.
    static func codexScope(_ pid: String, _ dir: String) -> CodexSessions.Scope {
        let folders = ProjectFolders.shared, repos = folders.repos(pid)
        let others = repos.dropFirst().compactMap { folders.repoPath(pid, $0.name) }
        let roots = ([dir] + others).map { ($0 as NSString).standardizingPath }
        var names = Set(repos.map { $0.name.lowercased() })
        if let r = folders.remote(dir) { names.insert(r.lowercased()) }
        return CodexSessions.Scope(roots: Array(NSOrderedSet(array: roots)) as? [String] ?? roots, home: folders.home(pid).map { ($0 as NSString).standardizingPath }, repos: names)
    }
    #endif

    private func project(_ action: String, id: Int, body: [String: Any]) {
        #if os(macOS)
        let folders = ProjectFolders.shared
        let pid = body["project"] as? String ?? ""
        if ["pick", "home", "info"].contains(action), let r = body["repos"] { folders.rememberRepos(pid, r) }
        switch action {
        case "pick":
            folders.pick(pid) { path in self.answer(["id": id, "ok": path != nil, "path": path ?? NSNull()]) }
        case "home":
            // Dossier mère du projet : on y cherche les dépôts et on y clone ceux qui manquent.
            folders.pickHome(pid) { var r = $0; r["id"] = id; self.answer(r) }
        case "info":
            DispatchQueue.global(qos: .userInitiated).async { var r = folders.info(pid); r["id"] = id; self.answer(r) }
        case "open":
            do { try folders.open(pid, with: body["app"] as? String ?? "", worktree: body["worktree"] as? String); answer(["id": id, "ok": true]) }
            catch let e as ProjectFolders.Failure { answer(["id": id, "ok": false, "message": e.message]) }
            catch { answer(["id": id, "ok": false, "message": error.localizedDescription]) }
        case "forget":
            folders.forget(pid); answer(["id": id, "ok": true])
        // Plusieurs dépôts par projet : où est chaque clone sur ce Mac (retrouvé seul à côté du dossier du projet),
        // choix d'un dossier, ou clonage à côté. La page n'envoie que des noms « propriétaire/dépôt ».
        case "repos":
            if let r = body["repos"] { folders.rememberRepos(pid, r) }
            DispatchQueue.global(qos: .userInitiated).async { var r = folders.repoList(pid); r["id"] = id; self.answer(r) }
        case "repo-pick":
            folders.pickRepo(pid, repo: body["repo"] as? String ?? "") { var r = $0; r["id"] = id; self.answer(r) }
        case "repo-clone":
            let repo = body["repo"] as? String ?? ""
            if body["choose"] as? Bool == true { folders.cloneRepoAsk(pid, repo: repo) { var r = $0; r["id"] = id; self.answer(r) }; return }
            DispatchQueue.global(qos: .userInitiated).async { var r = folders.cloneRepo(pid, repo: repo); r["id"] = id; self.answer(r) }
        case "diff":
            let scope = body["scope"] as? String ?? "working"
            let wt = body["worktree"] as? String
            DispatchQueue.global(qos: .userInitiated).async { var r = folders.diff(pid, scope: scope, worktree: wt); r["id"] = id; self.answer(r) }
        case "branches":
            DispatchQueue.global(qos: .userInitiated).async { var r = folders.branches(pid); r["id"] = id; self.answer(r) }
        case "site":
            SiteCheck.run(body["url"] as? String ?? "") { var r = $0; r["id"] = id; self.answer(r) }
        case "local":
            // Site du projet lancé en local (voir Sites.swift) : état, démarrage, arrêt.
            let op = body["op"] as? String ?? "", rel = body["rel"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async {
                var r: [String: Any]
                switch op {
                case "start": r = Sites.shared.start(pid, rel: rel)
                case "stop": r = Sites.shared.stop(pid)
                case "build": r = Sites.shared.build(pid, rel: rel, script: body["script"] as? String ?? "", name: body["name"] as? String ?? "")
                case "build-stop": r = Sites.shared.stopBuild(pid)
                default: r = Sites.shared.state(pid)
                }
                r["id"] = id; self.answer(r)
            }
        case "stack":
            // Atelier du projet (voir Stack.swift) : analyse des dépôts en lecture seule, scripts déclarés lancés à la demande.
            DispatchQueue.global(qos: .userInitiated).async {
                var r = Stack.shared.handle(pid: pid, body: body)
                r["id"] = id; self.answer(r)
            }
        case "mobile":
            // Développement mobile du projet (voir Mobile.swift) : apps détectées, simulateurs, lancement, écran.
            let op = body["op"] as? String ?? "", device = body["device"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async {
                var r: [String: Any]
                switch op {
                case "probe": r = Mobile.shared.probe(pid)
                case "boot": r = Mobile.shared.boot(device)
                case "shutdown": r = Mobile.shared.shutdown(device)
                case "screen": r = Mobile.shared.screen(device)
                case "snap": r = Mobile.shared.snap(device)
                case "look", "text", "bar": r = Mobile.shared.tune(device, what: op, value: body["value"] as? String ?? "")
                case "url": r = Mobile.shared.open(device, url: body["url"] as? String ?? "")
                case "run": r = Mobile.shared.run(pid, rel: body["rel"] as? String ?? "", kind: body["kind"] as? String ?? "",
                                                  platform: body["platform"] as? String ?? "", device: device, name: body["name"] as? String ?? "")
                case "reload": r = Mobile.shared.reload(pid, full: body["full"] as? Bool == true)
                case "run-stop": r = Mobile.shared.stop(pid)
                default: r = Mobile.shared.state(pid)
                }
                r["id"] = id; self.answer(r)
            }
        case "sessions":
            guard let dir = folders.path(pid) else { answer(["id": id, "ok": true, "sessions": [], "found": false]); return }
            // Conversations Codex (OpenAI) à part, dans `codex` : seul le Salon les montre (les autres vues lancent Claude Code).
            ClaudeSessions.shared.list(project: dir) { claude in
                DispatchQueue.global(qos: .userInitiated).async {
                    let scope = Self.codexScope(pid, dir)
                    CodexSessions.shared.list(scope) { codex in
                        var r = claude; r["id"] = id
                        if codex["found"] as? Bool == true { r["codex"] = codex["sessions"] ?? [] }
                        self.answer(r)
                    }
                }
            }
        case "session":
            guard let dir = folders.path(pid) else { answer(["id": id, "ok": false, "message": "Choisis d'abord le dossier du projet."]); return }
            let sid = body["session"] as? String ?? ""
            if sid.hasPrefix(CodexSessions.prefix) {
                DispatchQueue.global(qos: .userInitiated).async {
                    CodexSessions.shared.detail(Self.codexScope(pid, dir), session: sid) { var r = $0; r["id"] = id; self.answer(r) }
                }
                return
            }
            ClaudeSessions.shared.detail(project: dir, session: body["session"] as? String ?? "") { var r = $0; r["id"] = id; self.answer(r) }
        case "subagent":
            guard let dir = folders.path(pid) else { answer(["id": id, "ok": false, "message": "Choisis d'abord le dossier du projet."]); return }
            ClaudeSessions.shared.subagent(project: dir, session: body["session"] as? String ?? "", agent: body["agent"] as? String ?? "") { var r = $0; r["id"] = id; self.answer(r) }
        case "journal":
            // Journal des demandes : seulement les projets dont le dossier a été choisi sur ce Mac.
            let ids = (body["projects"] as? [String] ?? []).prefix(60)
            let list = ids.compactMap { p in folders.path(p).map { (id: p, dir: $0) } }
            let since = body["since"] as? String ?? ""
            guard since.count == 10 else { answer(["id": id, "ok": false, "message": "Date invalide."]); return }
            ClaudeSessions.shared.journal(projects: list, since: since) { var r = $0; r["id"] = id; self.answer(r) }
        case "codexOpen":
            // Reprend une conversation Codex : Terminal (`codex resume`) ou app Codex.
            guard let dir = folders.path(pid) else { answer(["id": id, "ok": false, "message": "Choisis d'abord le dossier du projet."]); return }
            let sid = body["session"] as? String ?? "", app = body["app"] as? String ?? "terminal"
            DispatchQueue.global(qos: .userInitiated).async {
                let scope = Self.codexScope(pid, dir)
                DispatchQueue.main.async { var r = CodexSessions.shared.open(scope, session: sid, app: app, fallback: dir); r["id"] = id; self.answer(r) }
            }
        case "deleteSession":
            // Supprime une conversation : son journal part dans la corbeille, et ses agents terminés sont oubliés.
            let sid = body["session"] as? String ?? ""
            if Agents.shared.busy(project: pid, session: sid) { answer(["id": id, "ok": false, "message": "Arrête d'abord l'agent qui travaille dans cette conversation."]); return }
            let forgotten = Agents.shared.forget(project: pid, session: sid)
            guard let dir = folders.path(pid) else { answer(["id": id, "ok": forgotten > 0, "message": "Choisis d'abord le dossier du projet."]); return }
            // Session d'un agent sur serveur : pas de journal sur ce Mac, l'oublier suffit.
            ClaudeSessions.shared.delete(project: dir, session: sid) { var r = $0; if forgotten > 0 { r["ok"] = true }; r["id"] = id; self.answer(r) }
        case "term":
            // Terminaux de projet (Terminals.swift) : shell local, copie d'agent, script ou ssh. Jamais à distance (hors REMOTE_ALLOWED).
            wireTerminals()
            let send: ([String: Any]) -> Void = { var r = $0; r["id"] = id; self.answer(r) }
            let bg: (@escaping () -> [String: Any]) -> Void = { work in DispatchQueue.global(qos: .userInitiated).async { send(work()) } }
            let tid = body["term"] as? String ?? "", cols = body["cols"] as? Int ?? 80, rows = body["rows"] as? Int ?? 24
            switch body["op"] as? String ?? "" {
            case "targets": bg { Terminals.shared.targets(pid) }
            case "open":
                let w = body["where"] as? String ?? "project", n = body["name"] as? String ?? "", c = body["cmd"] as? String ?? ""
                bg { Terminals.shared.open(project: pid, where: w, name: n, cmd: c, cols: cols, rows: rows) }
            case "list": send(Terminals.shared.terms(pid))
            case "write": send(Terminals.shared.input(tid, body["data"] as? String ?? ""))
            case "resize": send(Terminals.shared.resize(tid, cols: cols, rows: rows))
            case "close": send(Terminals.shared.closeTerm(tid))
            case "replay": send(Terminals.shared.replay(tid))
            default: send(["ok": false, "message": "Opération inconnue."])
            }
        default:
            answer(["id": id, "ok": false, "message": "Action inconnue."])
        }
        #else
        answer(["id": id, "ok": false, "message": "Disponible dans l'app Mac."])
        #endif
    }

    /// Docker sur ce Mac, en lecture seule : conteneurs et images, rattachés aux projets dont la page donne l'identifiant
    /// (voir Docker.swift). Les dossiers de chaque projet (tous ses dépôts) sont lus ici, jamais fournis par la page.
    private func docker(_ action: String, id: Int, body: [String: Any]) {
        #if os(macOS)
        guard action == "status" else { answer(["id": id, "ok": false, "message": "Action inconnue."]); return }
        // Chaque dépôt du projet sur ce Mac : le principal, et les autres retrouvés (gardés 30 s par ProjectFolders).
        let folders = ProjectFolders.shared
        let ids = Array((body["projects"] as? [String] ?? []).prefix(60))
        DispatchQueue.global(qos: .userInitiated).async {
            let list = ids.flatMap { p -> [(id: String, dir: String)] in
                guard let main = folders.path(p) else { return [] }
                return [(id: p, dir: main)] + folders.otherRepos(p).found.map { (id: p, dir: $0.dir) }
            }
            var r = Docker.status(projects: list); r["id"] = id; self.answer(r)
        }
        #else
        answer(["id": id, "ok": false, "message": "Disponible dans l'app Mac."])
        #endif
    }

    /// Charge de ce Mac pour la barre du haut : processeur et carte graphique en pourcentage (voir SystemStats.swift).
    private func system(_ action: String, id: Int) {
        #if os(macOS)
        guard action == "stats" else { return answer(["id": id, "ok": false, "message": "Action inconnue."]) }
        DispatchQueue.global(qos: .utility).async {
            var r = SystemStats.shared.stats(); r["id"] = id; self.answer(r)
        }
        #else
        answer(["id": id, "ok": false, "message": "Disponible dans l'app Mac."])
        #endif
    }

    /// Modèles locaux : Ollama sur ce Mac ou sur un serveur d'un projet (voir Models.swift).
    private func models(_ action: String, id: Int, body: [String: Any]) {
        #if os(macOS)
        DispatchQueue.global(qos: .userInitiated).async {
            var r = Models.shared.handle(action, body: body); r["id"] = id; self.answer(r)
        }
        #else
        answer(["id": id, "ok": false, "message": "Disponible dans l'app Mac."])
        #endif
    }

    /// Boutique Shopify et publicité Meta : requêtes https faites ici, hors de la page (voir Commerce.swift).
    private func commerce(_ action: String, id: Int, body: [String: Any]) {
        #if os(macOS)
        DispatchQueue.global(qos: .userInitiated).async {
            var r = Commerce.shared.handle(action, body: body); r["id"] = id; self.answer(r)
        }
        #else
        answer(["id": id, "ok": false, "message": "Disponible dans l'app Mac."])
        #endif
    }

    #if os(macOS)
    private var terminalsWired = false
    /// Branche une fois l'envoi des terminaux vers la page (window.carnet.term), au premier besoin.
    private func wireTerminals() {
        guard !terminalsWired else { return }
        terminalsWired = true
        Terminals.shared.emit = { [weak self] payload in
            guard let data = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: data, encoding: .utf8) else { return }
            DispatchQueue.main.async { self?.web?.evaluateJavaScript("window.carnet && window.carnet.term && window.carnet.term(\(json))", completionHandler: nil) }
        }
    }
    #endif

    /// Agents Claude Code d'un projet (voir Agents.swift) et leurs copies isolées.
    private func agent(_ action: String, id: Int, body: [String: Any]) {
        #if os(macOS)
        let pid = body["project"] as? String ?? "", folders = ProjectFolders.shared
        let send: ([String: Any]) -> Void = { var r = $0; r["id"] = id; self.answer(r) }
        let bg: (@escaping () -> [String: Any]) -> Void = { work in DispatchQueue.global(qos: .userInitiated).async { send(work()) } }
        switch action {
        case "start":
            // « internal » est réservé à l'orchestrateur (reprise sans passer par la file des messages en attente).
            var b = body; b["internal"] = nil
            DispatchQueue.global(qos: .userInitiated).async { Agents.shared.start(project: pid, body: b, done: send) }
        case "list": send(Agents.shared.list(project: pid))
        // Consignes et réglages de contexte des agents (Réglages → Consignes et contexte) : lecture, modification, retour à l'origine.
        case "tuning": AgentTuning.apply(body); send(AgentTuning.state())
        // Ce que les agents ont le droit de faire (Réglages → Autorisations) : lecture, modification, retour à l'origine.
        case "permissions": send(AgentPermissions.apply(body))
        // Notes et tâches envoyées par les agents à leur projet : la page les lit, les crée, puis confirme (AgentItems).
        case "items": send(AgentItems.list())
        case "itemsDone": send(AgentItems.done(body["run"] as? String ?? ""))
        // Suppressions et installations qu'un agent demande à faire confirmer (AgentGuard) : la page les lit et y répond.
        case "guard": send(AgentGuard.shared.list())
        case "guardAnswer": AgentGuard.shared.answer(id: body["ask"] as? String ?? "", allow: body["allow"] as? Bool == true, done: send)
        case "image": DispatchQueue.global(qos: .userInitiated).async { Agents.shared.image(project: pid, body: body, done: send) }
        case "unqueue": send(Agents.shared.unqueue(project: pid, id: body["queued"] as? String ?? ""))
        case "forceQueued": send(Agents.shared.forceQueued(project: pid, id: body["queued"] as? String ?? "", prompt: body["prompt"] as? String ?? "", target: body["target"] as? String ?? ""))
        case "stop": send(Agents.shared.stop(body["run"] as? String ?? ""))
        case "worktrees": bg { folders.worktrees(pid, fresh: body["fresh"] as? Bool == true) }
        case "syncmain": bg { folders.syncMain(pid) }
        case "pushcheck": bg { folders.pushCheck(pid) }
        case "push": folders.rememberAuthor(body["author"]); bg { folders.commitPush(pid, name: body["worktree"] as? String ?? "", message: body["message"] as? String ?? "", branch: body["branch"] as? String ?? "") }
        case "discard":
            let name = body["worktree"] as? String ?? ""
            if Orchestrator.shared.busy(project: pid, worktree: name) { send(["ok": false, "message": "Une publication est en cours sur cette copie."]); return }
            bg { let r = folders.removeWorktree(pid, name: name); if r["ok"] as? Bool == true { AgentBoard.remove(project: pid, worktree: name) }; return r }
        // Groupe d'agents : fusionne le travail d'un agent (copie `<groupe>-aN`) dans la branche mère du groupe.
        case "mergechild":
            let name = body["worktree"] as? String ?? ""
            guard let g = ProjectFolders.groupOf(name) else { send(["ok": false, "message": "Cette copie n'appartient pas à un groupe d'agents."]); return }
            for w in [name, g.group] where Orchestrator.shared.busy(project: pid, worktree: w) || Agents.shared.busy(project: pid, worktree: w) {
                send(["ok": false, "message": w == name ? "L'agent travaille encore dans cette copie : attends la fin de son tour." : "Une publication ou un agent travaille dans la branche mère."]); return
            }
            bg { folders.mergeChild(pid, child: name) }
        case "newbranch":
            let name = body["worktree"] as? String ?? ""
            if Orchestrator.shared.busy(project: pid, worktree: name) || Agents.shared.busy(project: pid, worktree: name) { send(["ok": false, "message": "Un agent ou une publication travaille encore dans cette copie."]); return }
            bg { folders.newBranch(pid, name: name) }
        // Orchestrateur : publication ou mise à jour d'une copie, de bout en bout (voir Orchestrator.swift).
        case "publish": folders.rememberAuthor(body["author"]); bg { Orchestrator.shared.start(kind: "publish", project: pid, worktree: body["worktree"] as? String ?? "", message: body["message"] as? String ?? "", branch: body["branch"] as? String ?? "") }
        case "sync": folders.rememberAuthor(body["author"]); bg { Orchestrator.shared.start(kind: "sync", project: pid, worktree: body["worktree"] as? String ?? "") }
        // Tableau d'équipe d'une copie (AgentBoard) : lecture, ou consigne de l'utilisateur ajoutée à utilisateur.md.
        case "board":
            let name = body["worktree"] as? String ?? ""
            if let text = body["note"] as? String { bg { AgentBoard.note(project: pid, worktree: name, text: text, to: body["to"] as? String ?? "") } }
            else { bg { AgentBoard.read(project: pid, worktree: name) } }
        case "job": send(Orchestrator.shared.job(body["job"] as? String ?? ""))
        case "jobs": send(Orchestrator.shared.list(project: pid))
        case "commits": bg { folders.commits(pid, days: body["days"] as? Int ?? 30) }
        case "run": send(Agents.shared.detail(body["run"] as? String ?? ""))
        case "server":
            // Un projet peut avoir plusieurs serveurs : `server` désigne lequel ("" : le premier). `sref` est sa clé de rangement.
            let sid = body["server"] as? String ?? "", sref = Servers.ref(pid, sid)
            // Formulaire pas encore enregistré (test de connexion, empreinte) : le serveur vient des champs envoyés.
            let draft = { Servers.shared.draft(host: body["host"] as? String ?? "", user: body["user"] as? String ?? "", path: body["path"] as? String ?? "", port: body["port"] as? String ?? "", key: body["key"] as? String ?? "") }
            switch body["op"] as? String ?? "" {
            case "hosts": bg { Servers.shared.hosts() }
            case "list": send(Servers.shared.list(pid))
            // VPS partagé par tous les projets, réglé depuis le Salon (Servers.swift, « VPS partagé ») ; hors des appareils liés (link.ts).
            case "vps-get": send(Servers.shared.vpsGet())
            case "vps-set": bg { Servers.shared.vpsSet(host: body["host"] as? String ?? "", user: body["user"] as? String ?? "", path: body["path"] as? String ?? "", port: body["port"] as? String ?? "", key: body["key"] as? String ?? "") }
            case "vps-forget": Servers.shared.vpsForget(); send(["ok": true])
            case "set": bg { Servers.shared.set(pid, server: sid, name: body["name"] as? String ?? "", host: body["host"] as? String ?? "", user: body["user"] as? String ?? "", path: body["path"] as? String ?? "", port: body["port"] as? String ?? "",
                                                key: body["key"] as? String ?? "", ext: body["ext"] as? [String] ?? []) }
            case "test": bg { switch draft() { case .failure(let f): return ["ok": false, "message": f.message]; case .success(let c): return Servers.shared.test(c) } }
            case "forget": Servers.shared.forget(sref); Monitors.shared.stopAll(pid); send(["ok": true])
            case "terminal": bg { Servers.shared.terminal(sref) }
            // Empreinte du serveur : lue (ssh-keyscan), puis ajoutée à known_hosts seulement si c'est celle que l'utilisateur a confirmée.
            case "hostkeys": bg { if body["host"] != nil { switch draft() { case .failure(let f): return ["ok": false, "message": f.message]; case .success(let c): return Servers.shared.hostKeys(c) } }; return Servers.shared.hostKeys(sref) }
            case "trust": bg { if body["host"] != nil { switch draft() { case .failure(let f): return ["ok": false, "message": f.message]; case .success(let c): return Servers.shared.trust(c, confirmed: body["fingerprints"] as? [String] ?? []) } }; return Servers.shared.trust(sref, confirmed: body["fingerprints"] as? [String] ?? []) }
            // Clés SSH gardées par Studio (SSHKeys.swift) : la clé privée ne traverse jamais le pont.
            case "keys": bg { SSHKeys.shared.list() }
            case "key-new": bg { SSHKeys.shared.generate(name: body["name"] as? String ?? "") }
            case "key-import": SSHKeys.shared.pick(name: body["name"] as? String ?? "", done: send)
            case "key-delete": bg { SSHKeys.shared.delete(body["key"] as? String ?? "") }
            // Extensions du serveur (ServerExtensions.swift) : état, journaux, actions nommées.
            case "ext": bg { ServerExtensions.shared.read(sref, ext: body["ext"] as? String ?? "") }
            case "ext-logs": bg { ServerExtensions.shared.logs(sref, ext: body["ext"] as? String ?? "", name: body["name"] as? String ?? "", ns: body["ns"] as? String ?? "") }
            case "ext-act": bg { ServerExtensions.shared.act(sref, ext: body["ext"] as? String ?? "", action: body["action"] as? String ?? "", name: body["name"] as? String ?? "", ns: body["ns"] as? String ?? "") }
            // Monitoring en direct (Monitor.swift) et terminal intégré (Terminals.swift).
            case "monitor": bg { Monitors.shared.poll(sref, since: body["since"] as? Double ?? 0) }
            // Fiche de la machine (emplacement, puissance, capacités) ; `geo` : localisation par ipinfo.io, sur demande.
            case "specs": bg { Servers.shared.specs(sref, geo: body["geo"] as? Bool == true) }
            case "term-open":
                wireTerminals()
                bg { Terminals.shared.open(sref, cols: body["cols"] as? Int ?? 80, rows: body["rows"] as? Int ?? 24) }
            case "term-write": send(Terminals.shared.input(body["term"] as? String ?? "", body["data"] as? String ?? ""))
            case "term-resize": send(Terminals.shared.resize(body["term"] as? String ?? "", cols: body["cols"] as? Int ?? 80, rows: body["rows"] as? Int ?? 24))
            case "term-close": send(Terminals.shared.stop(body["term"] as? String ?? ""))
            case "term-list": send(Terminals.shared.list(sref))
            default: bg { Servers.shared.status(sref) }
            }
        case "daily":
            guard let dir = folders.path(pid) else { send(["ok": true, "tokens": [:], "sessions": [:]]); return }
            ClaudeSessions.shared.daily(project: dir, days: body["days"] as? Int ?? 30, done: send)
        default: send(["ok": false, "message": "Action inconnue."])
        }
        #else
        answer(["id": id, "ok": false, "message": "Les agents tournent sur le Mac."])
        #endif
    }

    /// Claude Code installé sur ce Mac, utilisé comme fournisseur d'IA (voir ClaudeCode.swift).
    private func claude(_ action: String, id: Int, body: [String: Any]) {
        #if os(macOS)
        let cc = ClaudeCode.shared
        let send: ([String: Any]) -> Void = { var r = $0; r["id"] = id; self.answer(r) }
        switch action {
        case "status": cc.status(done: send)
        case "login": cc.login(done: send)
        case "run": cc.run(body, done: send)
        case "cancel": cc.cancel(body["run"] as? String ?? ""); send(["ok": true])
        // Utilisation de l'abonnement (voir ClaudeUsage.swift) : tokens des journaux locaux, et limites si l'utilisateur les a activées.
        case "usage": ClaudeUsage.shared.local(done: send)
        case "limits": ClaudeUsage.shared.limits(op: body["op"] as? String ?? "", done: send)
        default: send(["ok": false, "message": "Action inconnue."])
        }
        #else
        answer(["id": id, "ok": false, "message": "Claude Code s'utilise depuis l'app Mac."])
        #endif
    }

    /// Navigateur de l'IA de Studio, tous fournisseurs (voir Browser.swift). Jamais à distance : hors de REMOTE_ALLOWED.
    private func browser(_ action: String, id: Int, body: [String: Any]) {
        #if os(macOS)
        let send: ([String: Any]) -> Void = { var r = $0; r["id"] = id; self.answer(r) }
        switch action {
        case "tools": Browser.shared.list(done: send)
        case "call": Browser.shared.call(body["name"] as? String ?? "", body["args"] as? [String: Any] ?? [:], done: send)
        case "stop": Browser.shared.stop(); send(["ok": true])
        default: send(["ok": false, "message": "Action inconnue."])
        }
        #else
        answer(["id": id, "ok": false, "message": "Le navigateur s’utilise depuis l’app Mac."])
        #endif
    }

    /// Mise à jour de l'app Mac depuis les Releases du dépôt (voir Updater.swift).
    private func update(_ action: String, id: Int) {
        #if os(macOS)
        let send: ([String: Any]) -> Void = { var r = $0; r["id"] = id; self.answer(r) }
        switch action {
        case "info": send(Updater.shared.info())
        case "check": Updater.shared.check(done: send)
        case "download": Updater.shared.download(done: send)
        case "discard": Updater.shared.discard(done: send)
        case "install": Updater.shared.install(done: send)
        // Compilation et installation de l'app iPhone depuis le clone du dépôt (IPhoneBuild.swift).
        case "iphone-info": send(IPhoneBuild.shared.info())
        case "iphone-pick": IPhoneBuild.shared.pick(done: send)
        case "iphone-start": send(IPhoneBuild.shared.start())
        case "iphone-stop": send(IPhoneBuild.shared.stop())
        default: send(["ok": false, "message": "Action inconnue."])
        }
        #else
        answer(["id": id, "ok": false, "message": "La mise à jour depuis l'app concerne l'app Mac."])
        #endif
    }

    private func biometric(_ action: String, id: Int, body: [String: Any]) {
        let bio = Biometrics.shared
        let fail: (Biometrics.Failure) -> Void = { self.reply(["id": id, "ok": false, "error": $0.code, "message": $0.message]) }
        switch action {
        case "status":
            var r = bio.status(); r["id"] = id; reply(r)
        case "enable":
            guard let b64 = body["secret"] as? String, let secret = Data(base64Encoded: b64), secret.count == 32 else { return fail(.init(code: "invalid", message: "Secret invalide.")) }
            do { try bio.store(secret); reply(["id": id, "ok": true]) } catch let e as Biometrics.Failure { fail(e) } catch { fail(.init(code: "keychain", message: error.localizedDescription)) }
        case "unlock":
            let why = String((body["reason"] as? String ?? "Ouvrir Studio").prefix(120))
            bio.unlock(reason: why) { result in
                switch result {
                case .success(let data): self.reply(["id": id, "ok": true, "secret": data.base64EncodedString()])
                case .failure(let e): fail(e)
                }
            }
        case "remove":
            bio.remove(); reply(["id": id, "ok": true])
        default:
            fail(.init(code: "invalid", message: "Action inconnue."))
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { onLoad?() }

    /// Message du pont venu du cadre principal de carnet://app (les cadres et autres origines sont ignorés).
    static func trusted(_ frame: WKFrameInfo) -> Bool {
        let origin = frame.securityOrigin
        return frame.isMainFrame && origin.protocol.lowercased() == Shell.scheme && origin.host.lowercased() == "app"
    }

    /// Sites qu'un cadre de la page peut afficher (frame-src de index.html) : leur navigation reste dans le cadre.
    private static func framable(_ url: URL) -> Bool {
        let scheme = url.scheme?.lowercased()
        guard let host = url.host?.lowercased() else { return false }
        // Site local du projet (vue Design du Salon, design.ts) : servi par ce Mac, joignable de cette machine seulement.
        if scheme == "http" { return host == "localhost" || host == "127.0.0.1" }
        guard scheme == "https" else { return false }
        return host == "figma.com" || host.hasSuffix(".figma.com")
    }

    // Tout ce qui sort de carnet:// s'ouvre dans le navigateur du système (sauf dans un cadre autorisé) ;
    // les téléchargements sont gérés ici.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { decisionHandler(.download); return }
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        let scheme = url.scheme?.lowercased()
        if let frame = action.targetFrame, !frame.isMainFrame {
            // Un cadre : sites autorisés, ou documents internes à ces sites (about:, blob:, data:), qui n'ont pas
            // accès au pont (`trusted`) ; jamais l'app elle-même.
            decisionHandler(Self.framable(url) || ["about", "blob", "data"].contains(scheme ?? "") ? .allow : .cancel)
            return
        }
        switch scheme {
        case Shell.scheme where url.host?.lowercased() == "app":
            decisionHandler(.allow)
        case Shell.scheme:
            decisionHandler(.cancel)
        case "about", "blob":
            // Pas de data: : un tel document n'a pas la CSP de index.html, jamais dans la fenêtre principale.
            decisionHandler(.allow)
        default:
            openExternally(url)
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    // target="_blank" : ouvrir à l'extérieur, jamais de nouvelle fenêtre web.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { openExternally(url) }
        return nil
    }

    private func openExternally(_ url: URL) {
        guard ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") else { return }
        #if os(macOS)
        NSWorkspace.shared.open(url)
        #else
        UIApplication.shared.open(url)
        #endif
    }

    // ---- Téléchargements (exports, sauvegardes, paquets chiffrés) ----
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        #if os(macOS)
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.begin { completionHandler($0 == .OK ? panel.url : nil) }
        #else
        // iOS : fichier temporaire, puis feuille de partage (Fichiers, AirDrop…) une fois terminé.
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let dest = dir.appendingPathComponent(suggestedFilename)
        pending[download] = dest
        completionHandler(dest)
        #endif
    }

    func downloadDidFinish(_ download: WKDownload) {
        #if os(iOS)
        guard let url = pending.removeValue(forKey: download), let web else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = web
        sheet.popoverPresentationController?.sourceRect = CGRect(x: web.bounds.midX, y: web.bounds.midY, width: 1, height: 1)
        web.window?.rootViewController?.topMost.present(sheet, animated: true)
        #endif
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) { pending[download] = nil }

    #if os(macOS)
    // <input type="file"> (import de notes, de sauvegardes, de paquets).
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.begin { completionHandler($0 == .OK ? panel.urls : nil) }
    }
    #endif

    /// Enregistre les modifications en attente (avant de quitter ou de passer en arrière-plan).
    func flush(_ done: @escaping () -> Void) {
        guard let web else { done(); return }
        web.callAsyncJavaScript("await window.carnet?.flush?.()", arguments: [:], in: nil, in: .page) { _ in done() }
    }
}

#if os(iOS)
extension UIViewController {
    var topMost: UIViewController { presentedViewController?.topMost ?? self }
}
#endif
