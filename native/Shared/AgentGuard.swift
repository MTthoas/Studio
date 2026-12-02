// Confirmation avant qu'un agent supprime ou installe quoi que ce soit (comme la demande de permission de Claude Code).
//
// Chaque agent lancé sur ce Mac avec un terminal reçoit, par `--settings`, un hook PreToolUse sur Bash : avant chaque
// commande, Claude Code l'envoie (curl) au petit serveur d'ici, qui n'écoute que sur 127.0.0.1. Une commande sans
// risque repart aussitôt. Une suppression (rm, git clean, find -delete…) ou une installation (npm install, brew, pip,
// sudo…) attend : la page affiche la demande, et seul « Autoriser » suivi de Touch ID ou du mot de passe du Mac
// (LocalAuthentication, dans l'app, hors de la bulle) la laisse passer. Refus, silence pendant 9 minutes, app fermée,
// réponse illisible : la commande est refusée (le hook sort en code 2, que Claude Code bloque dans tous les modes).
//
// Ce que ça garantit, et ce que ça ne garantit pas : la décision se prend dans l'app, que l'agent ne peut ni lire ni
// écrire ; appeler lui-même le serveur ne lui rapporte qu'une demande de plus à l'écran. En revanche le tri se fait
// sur le texte de la commande : un script du projet qui supprime (`npm run clean`) ou un programme écrit par l'agent
// passe sans question. La borne dure reste la bulle (AgentSandbox) : rien ne s'écrit ni ne s'efface hors de sa copie,
// du .git de son dépôt, des caches des outils et des dossiers temporaires.
// Chez lui, l'agent a tous les droits : une suppression dont chaque chemin, écrit en clair, tombe dans son dossier de
// travail (sa copie et celles des autres dépôts du projet) passe sans question (`local`). Dès qu'un chemin sort, ou
// qu'il n'est pas lisible tel quel (variable, `~`, sous-commande, script), on redemande.
// Dans la bulle (`bubble`), seul ce qui sort de la copie ou de ce Mac demande : installation d'un paquet que le projet ne
// déclare pas, `-g`, autre dépôt de paquets, brew/pip hors requirements/apt/sudo, `curl | sh`, branche distante, push --force,
// GitHub, DELETE, Docker. Une commande confirmée n'est pas redemandée pour le même projet pendant 30 minutes (`approved`),
// sauf ce qui sort de ce Mac ou agit en administrateur.
// Le même serveur sert de boîte aux lettres aux messages forcés (`post`, `/boite/`) : hooks PostToolUse et Stop, posés sur
// chaque tour lancé sur ce Mac, qui remettent le message pendant le tour au lieu de le couper.
// Seule la page de ce Mac répond (« agent.guard » et « agent.guardAnswer » ne sont pas dans REMOTE_ALLOWED, link.ts).
import Foundation
import Network
import LocalAuthentication
#if os(macOS)

final class AgentGuard {
    static let shared = AgentGuard()
    static let changed = Notification.Name("studio.agents.guard")
    /// Attente de la réponse, en secondes ; curl et le hook attendent un peu plus (570 s, 600 s).
    private static let wait = 540.0
    private static let maxBody = 262_144, maxPerRun = 5

    private final class Ask {
        let id = UUID().uuidString, at = Date()
        let run: String, project: String, kind: String, what: String, command: String, cwd: String, agent: String
        var reply: ((String) -> Void)?
        var key: String?   // clé de mémoire (`approved`) ; nil = jamais retenue
        init(run: String, project: String, kind: String, what: String, command: String, cwd: String, agent: String) {
            self.run = run; self.project = project; self.kind = kind; self.what = what; self.command = command; self.cwd = cwd; self.agent = agent
        }
    }

    private let lock = NSLock()
    private let queue = DispatchQueue(label: "studio.agents.guard")
    private var listener: NWListener?
    private var port: UInt16 = 0
    private var tokens: [String: (run: String, project: String, roots: [String], bubble: Bool)] = [:]
    private var asks: [Ask] = []
    /// Commandes confirmées (projet + texte) → fin de validité : la même commande ne redemande pas pendant `memory` secondes.
    private var approved: [String: Date] = [:]
    private static let memory = 1800.0
    private static func memoKey(_ project: String, _ command: String) -> String {
        project + "\u{1}" + command.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
    /// Une confirmation vaut pour la même commande pendant `memory` secondes, sauf ce qui sort de ce Mac ou agit en administrateur.
    private static func memorable(_ what: String, _ command: String) -> Bool {
        !remote.contains(what) && what != "agir avec les droits d’administrateur" && !leavesMachine(command)
    }

    // MARK: Tri des commandes

    /// Début d'une commande dans une ligne de shell : début de ligne, après `;`, `&&`, `|`, `(`, `$(`…, ou après un
    /// lanceur (sudo, xargs, env…), avec des variables (`A=1 rm`) et un chemin facultatifs devant le nom du programme.
    private static let at = #"(?:^|[;&|(`{\n]|\$\(|\b(?:sudo|xargs|exec|env|command|nohup|time|then|do|else)\s+(?:-\S+\s+)*)\s*(?:[A-Za-z_]\w*=\S*\s+)*(?:[\w./~-]*/)?"#
    private static func rules(_ list: [(String, String)]) -> [(NSRegularExpression, String)] {
        list.compactMap { p, what in (try? NSRegularExpression(pattern: p, options: [.anchorsMatchLines])).map { ($0, what) } }
    }
    private static let deletes = rules([
        (at + #"(?:rm|rmdir|unlink|trash|srm|shred)\b"#, "supprimer des fichiers"),
        (#"\bfind\b[^;&|\n]*\s-(?:delete\b|exec(?:dir)?\s+(?:\S*/)?rm\b)"#, "supprimer des fichiers (find)"),
        (at + #"git\s+(?:-[cC]\s+\S+\s+)*(?:clean|rm)\b"#, "supprimer des fichiers du dépôt"),
        (at + #"git\s+(?:-[cC]\s+\S+\s+)*reset\s+(?:\S+\s+)*--hard\b"#, "effacer les changements en cours (git reset --hard)"),
        (at + #"git\s+(?:-[cC]\s+\S+\s+)*(?:worktree\s+(?:remove|prune)|stash\s+(?:drop|clear)|branch\s+(?:\S+\s+)*(?:-[dD]\b|--delete\b)|tag\s+(?:\S+\s+)*(?:-d\b|--delete\b))"#, "supprimer une branche, une copie ou une remise Git"),
        (at + #"git\s+(?:-[cC]\s+\S+\s+)*push\b[^;&|\n]*(?:--delete\b|\s-d\b|\s:\S)"#, "supprimer une branche distante"),
        (at + #"git\s+(?:-[cC]\s+\S+\s+)*push\b[^;&|\n]*(?:--force(?![-\w])|\s-[A-Za-z]*f[A-Za-z]*(?:\s|$)|\s\+\S)"#, "écraser l’historique distant (push --force)"),
        (at + #"gh\s+(?:[\w-]+\s+){1,2}delete\b|\bgh\s+api\b[^;&|\n]*\bDELETE\b"#, "supprimer sur GitHub"),
        (#"\bcurl\b[^;&|\n]*(?:-X\s*|--request[\s=]+)DELETE\b"#, "envoyer une suppression (DELETE)"),
        (#"\brsync\b[^;&|\n]*--(?:delete|remove-source-files)"#, "supprimer des fichiers (rsync)"),
        (at + #"docker\s+(?:\S+\s+)?(?:rm|rmi|prune)\b"#, "supprimer dans Docker"),
        (at + #"(?:truncate|diskutil|newfs\w*)\b"#, "effacer des données"),
        (at + #"dd\b[^;&|\n]*\bof="#, "écraser un fichier (dd)"),
        (at + #"mv\b[^;&|\n]*\s/dev/null\b"#, "supprimer des fichiers"),
        (#"(?:\bos\.(?:remove|unlink|rmdir|removedirs)\b|\bshutil\.rmtree\b|\b(?:rm|unlink|rmdir)Sync\b|\bfs(?:\.promises)?\.(?:rm|unlink|rmdir)\b|\.unlink\(|\bremoveItem\b|\bFile\.delete\b|\bFileUtils\.rm\w*|\bRemove-Item\b)"#, "supprimer des fichiers (script)"),
    ])
    private static let installs = rules([
        (at + #"(?:npm|pnpm|yarn|bun)\s+(?:-\S+\s+)*(?:install|i|add|ci|update|upgrade|up|dlx|x|exec|create|link|uninstall|remove|rm|un)\b"#, "installer des paquets"),
        (at + #"yarn\s*(?:$|[;&|\n])"#, "installer des paquets"),
        (at + #"(?:npx|bunx|pnpx|pipx|uvx)\b"#, "télécharger et lancer un paquet"),
        (at + #"(?:pip|pip3)\s+(?:install|uninstall|download)\b"#, "installer des paquets Python"),
        (#"\bpython[\d.]*\s+-m\s+(?:pip|ensurepip)\b"#, "installer des paquets Python"),
        (at + #"uv\s+(?:pip\s+(?:install|uninstall|sync)|add|sync|remove|tool\s+install)\b"#, "installer des paquets Python"),
        (at + #"(?:poetry|conda|mamba)\s+(?:add|install|update|create|remove)\b"#, "installer des paquets Python"),
        (at + #"brew\s+(?:install|reinstall|upgrade|uninstall|remove|tap|bundle|link|unlink)\b"#, "installer avec Homebrew"),
        (at + #"(?:port|apt|apt-get|dnf|yum|apk|pacman|mas|snap)\s"#, "installer un logiciel"),
        (at + #"cargo\s+(?:install|add|uninstall|update)\b"#, "installer des paquets Rust"),
        (at + #"go\s+(?:install|get)\b"#, "installer des paquets Go"),
        (at + #"(?:gem|bundle|pod|composer|deno)\s+(?:install|update|add|require|uninstall)\b"#, "installer des paquets"),
        (at + #"swift\s+package\s+(?:resolve|update)\b"#, "installer des paquets Swift"),
        (at + #"(?:corepack|installer|softwareupdate|xcode-select)\b"#, "installer un logiciel"),
        (#"\bplaywright\s+install\b"#, "installer un navigateur"),
        (#"\b(?:curl|wget)\b[^;&\n]*\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b"#, "télécharger et lancer un script"),
        (#"(?:^|[;&|(`{\n]|\$\()\s*sudo\b"#, "agir avec les droits d’administrateur"),
    ])

    /// Ce qu'une commande s'apprête à faire de risqué (`delete` ou `install`, et sa description), ou nil.
    static func risk(_ command: String) -> (kind: String, what: String)? {
        if let d = deleteRisk(command) { return ("delete", d) }
        if let i = installRisk(command) { return ("install", i) }
        return nil
    }
    static func deleteRisk(_ command: String) -> String? {
        let command = scanned(command)
        let r = NSRange(command.startIndex..., in: command)
        return deletes.first { $0.0.firstMatch(in: command, range: r) != nil }?.1
    }
    static func installRisk(_ command: String) -> String? {
        let command = scanned(command)
        let r = NSRange(command.startIndex..., in: command)
        return installs.first { $0.0.firstMatch(in: command, range: r) != nil }?.1
    }

    /// La commande contient-elle une suppression qui sort du Mac (branche distante, GitHub, DELETE, Docker, rsync) ?
    private static let remote: Set<String> = ["supprimer une branche distante", "écraser l’historique distant (push --force)", "supprimer sur GitHub", "envoyer une suppression (DELETE)", "supprimer dans Docker", "supprimer des fichiers (rsync)", "effacer des données"]
    static func leavesMachine(_ command: String) -> Bool {
        let command = scanned(command)
        let r = NSRange(command.startIndex..., in: command)
        return deletes.contains { remote.contains($0.1) && $0.0.firstMatch(in: command, range: r) != nil }
    }

    // MARK: Texte qui n'est pas du code

    /// Programmes qui exécutent du texte passé entre guillemets ou par `<<` : avec eux, tout le texte compte.
    private static let runsText = try? NSRegularExpression(pattern: at + #"(?:sh|bash|zsh|dash|ksh|fish|eval|source|python[\d.]*|node|deno|bun|ruby|perl|php|awk|gawk|osascript|swift|xargs|ssh|parallel|watch|script|su|doas)\b"#, options: [.anchorsMatchLines])

    /// La commande sans le texte qui n'est que des données : corps des `<<` (`bodies`), puis contenu des guillemets en plus
    /// (`plain`). Un message écrit sur le tableau (`cat >> principal.md <<'EOF'`, `echo "… npm install …"`) ne déclenche
    /// plus de demande. Un guillemet qui contient `$(` ou un accent grave est gardé : il s'exécute.
    private static func strip(_ s: String) -> (bodies: String, plain: String) {
        let c = Array(s)
        var bodies = "", plain = "", i = 0, pending: [(word: String, tabs: Bool)] = []
        func put(_ x: String, plain keep: Bool = true) { bodies += x; if keep { plain += x } }
        while i < c.count {
            let ch = c[i]
            if ch == "\\", i + 1 < c.count { put(String(c[i...i + 1])); i += 2; continue }
            if ch == "'" || ch == "\"" {
                var j = i + 1
                while j < c.count, c[j] != ch { if ch == "\"" && c[j] == "\\" { j += 1 }; j += 1 }
                let inner = String(c[min(i + 1, c.count)..<min(j, c.count)])
                let live = ch == "\"" && (inner.contains("$(") || inner.contains("`"))
                put(String(ch)); put(inner, plain: live); if j < c.count { put(String(ch)) }
                i = j + 1; continue
            }
            if ch == "<", i + 1 < c.count, c[i + 1] == "<", i + 2 >= c.count || c[i + 2] != "<", i == 0 || c[i - 1] != "<" {
                var j = i + 2, tabs = false
                if j < c.count, c[j] == "-" { tabs = true; j += 1 }
                while j < c.count, c[j] == " " || c[j] == "\t" { j += 1 }
                var word = ""
                if j < c.count, c[j] == "'" || c[j] == "\"" {
                    let q = c[j]; j += 1
                    while j < c.count, c[j] != q { word.append(c[j]); j += 1 }
                    j += 1
                } else {
                    while j < c.count, !" \t\n;&|<>()".contains(c[j]) { if c[j] != "\\" { word.append(c[j]) }; j += 1 }
                }
                put(String(c[i..<min(j, c.count)]))
                if !word.isEmpty { pending.append((word, tabs)) }
                i = j; continue
            }
            if ch == "\n", !pending.isEmpty {
                put("\n"); i += 1
                for d in pending {
                    while i < c.count {
                        var e = i; while e < c.count, c[e] != "\n" { e += 1 }
                        var line = String(c[i..<e]); i = min(e + 1, c.count)
                        if d.tabs { line = String(line.drop { $0 == "\t" }) }
                        if line == d.word { break }
                    }
                }
                pending = []; continue
            }
            put(String(ch)); i += 1
        }
        return (bodies, plain)
    }

    /// Le texte sur lequel trier : sans les données, sauf si un programme de la ligne exécute du texte.
    private static func executes(_ plain: String) -> Bool {
        runsText?.firstMatch(in: plain, range: NSRange(plain.startIndex..., in: plain)) != nil
    }

    private static func scanned(_ command: String) -> String {
        let s = strip(command)
        guard executes(s.plain) else { return s.plain }
        // Texte exécuté (`bash -c 'rm …'`, `ssh hôte "rm …"`) : chaque guillemet ouvre une commande.
        return command.replacingOccurrences(of: "'", with: ";").replacingOccurrences(of: "\"", with: ";")
    }

    // MARK: Suppressions chez soi

    private struct Word {
        var text = ""
        var expands = false    // `$`, accent grave, `~` en tête : valeur inconnue d'ici
        var braces = false     // `{` `}` hors guillemets
        var globAt: Int?       // position du premier `*` `?` `[` hors guillemets
    }

    /// Découpe une ligne de shell en commandes (séparées par `;` `&` `|` `(` `)` et retours à la ligne), chacune en mots,
    /// guillemets et `\` résolus, redirections retirées. nil si la ligne contient ce qu'on ne sait pas suivre.
    private static func segments(_ command: String) -> [[Word]]? {
        var command = command
        if command.contains("<<") {
            // Corps des `<<` retirés s'ils ne sont que des données ; sinon on ne sait pas suivre.
            let s = strip(command)
            guard !executes(s.plain) else { return nil }
            command = s.bodies
        }
        var out: [[Word]] = [], seg: [Word] = [], w = Word(), has = false, skip = false
        var quote: Character? = nil, escaped = false
        func endWord() {
            if has { if skip { skip = false } else { seg.append(w) } }
            w = Word(); has = false
        }
        func endSeg() { endWord(); if !seg.isEmpty { out.append(seg) }; seg = [] }
        let chars = Array(command)
        var i = 0
        while i < chars.count {
            let ch = chars[i]; i += 1
            if escaped { w.text.append(ch); has = true; escaped = false; continue }
            if quote == "'" { if ch == "'" { quote = nil } else { w.text.append(ch) }; continue }
            if quote == "\"" {
                if ch == "\"" { quote = nil }
                else if ch == "\\", i < chars.count { w.text.append(chars[i]); i += 1 }
                else { if ch == "$" || ch == "`" { w.expands = true }; w.text.append(ch) }
                continue
            }
            switch ch {
            case "\\": escaped = true
            case "'", "\"": quote = ch; has = true
            case " ", "\t": endWord()
            case ";", "&", "|", "(", ")", "\n": endSeg()
            case ">", "<":
                if has, w.text.allSatisfy(\.isNumber) { w = Word(); has = false } else { endWord() }
                while i < chars.count, ">&|".contains(chars[i]) { i += 1 }
                while i < chars.count, chars[i] == " " { i += 1 }
                skip = true
            default:
                if ch == "$" || ch == "`" || (ch == "~" && !has) { w.expands = true }
                if ch == "{" || ch == "}" { w.braces = true }
                if "*?[".contains(ch), w.globAt == nil { w.globAt = w.text.count }
                w.text.append(ch); has = true
            }
        }
        if quote != nil || escaped { return nil }
        endSeg()
        return out
    }

    /// Chemin absolu, `..` et liens symboliques résolus (jusqu'à la partie qui existe), comme le verra la commande.
    static func real(_ path: String) -> String {
        let p = (URL(fileURLWithPath: path).standardizedFileURL.path as NSString)
        if let r = realpath(p.fileSystemRepresentation, nil) { defer { free(r) }; return String(cString: r) }
        let parent = p.deletingLastPathComponent
        guard parent != p as String, !parent.isEmpty else { return p as String }
        return (real(parent) as NSString).appendingPathComponent(p.lastPathComponent)
    }

    private static func resolve(_ path: String, from dir: String) -> String {
        real(path.hasPrefix("/") ? path : (dir as NSString).appendingPathComponent(path))
    }

    /// Le chemin tombe-t-il dans un des dossiers ? Jamais dans un `.git` (le lien de la copie vers son dépôt).
    /// `strict` : le dossier lui-même ne compte pas (`rm -rf .` à la racine de la copie redemande).
    private static func inside(_ path: String, _ roots: [String], strict: Bool) -> Bool {
        guard !path.split(separator: "/").contains(".git") else { return false }
        return roots.contains { path.hasPrefix($0 + "/") || (!strict && path == $0) }
    }

    /// Opérande de `rm` : en clair, ou motif simple (`build/*`, `*.log`) dont le dossier est dans la copie.
    private static func operand(_ w: Word, dir: String, roots: [String]) -> Bool {
        guard !w.expands, !w.braces, !w.text.isEmpty else { return false }
        guard let g = w.globAt else {
            // `rm lien` retire le lien, jamais sa cible (`node_modules` pointe vers un stock hors de la copie) :
            // on résout le dossier parent, pas le dernier élément. Avec un `/` final, rm suivrait le lien : on résout tout.
            let t = w.text
            if !t.hasSuffix("/"), (t as NSString).lastPathComponent != "..", (t as NSString).lastPathComponent != "." {
                let full = t.hasPrefix("/") ? t : (dir as NSString).appendingPathComponent(t)
                let ns = URL(fileURLWithPath: full).standardizedFileURL.path as NSString
                return inside(((real(ns.deletingLastPathComponent)) as NSString).appendingPathComponent(ns.lastPathComponent), roots, strict: true)
            }
            return inside(resolve(t, from: dir), roots, strict: true)
        }
        let t = Array(w.text)
        let cut = t[..<g].lastIndex(of: "/").map { $0 + 1 } ?? 0
        let last = String(t[cut...])
        // Pas de `.*` (`..` selon le shell), pas de `/` après le motif (un lien vers l'extérieur serait suivi).
        guard !last.hasPrefix("."), !last.contains("/") else { return false }
        let base = cut == 0 ? "." : String(t[..<cut])
        return inside(resolve(base, from: dir), roots, strict: false)
    }

    /// Suppression qui ne touche que le dossier de travail de l'agent : chaque commande risquée de la ligne est un `rm`,
    /// `rmdir`, `unlink`, `trash`, `find … -delete`, `git rm|clean|reset --hard` dont tous les chemins, écrits en clair,
    /// tombent dans `roots`. Les `cd` de la ligne sont suivis. Dans le doute (variable, `~`, `sudo`, `xargs`, script,
    /// branche, remise, `.git`…), non : la demande passe par l'utilisateur comme avant.
    static func local(_ command: String, cwd: String, roots: [String]) -> Bool {
        guard !roots.isEmpty, cwd.hasPrefix("/"), let segs = segments(command) else { return false }
        var dir = real(cwd)
        for seg in segs {
            var ws = seg[...]
            while let f = ws.first, !f.expands, ["then", "do", "else", "elif", "if", "while", "until", "!", "{", "}"].contains(f.text) { ws = ws.dropFirst() }
            while let f = ws.first, f.text.range(of: #"^[A-Za-z_]\w*="#, options: .regularExpression) != nil { ws = ws.dropFirst() }
            guard let head = ws.first, !["[", "[["].contains(head.text) else { continue }
            guard !head.expands, !head.braces, head.globAt == nil else { return false }
            let name = (head.text as NSString).lastPathComponent
            let args = Array(ws.dropFirst())
            switch name {
            case "cd", "pushd":
                guard let to = args.first(where: { !$0.text.hasPrefix("-") }), !to.expands, !to.braces, to.globAt == nil else { return false }
                dir = resolve(to.text, from: dir)
            case "rm", "rmdir", "unlink", "trash":
                var opts = true
                for a in args {
                    if opts && a.text == "--" { opts = false; continue }
                    if opts && a.text.hasPrefix("-") && a.text.count > 1 && !a.expands { continue }
                    guard operand(a, dir: dir, roots: roots) else { return false }
                }
            case "find":
                var i = 0, paths: [Word] = []
                while i < args.count, args[i].text.hasPrefix("-"), args[i].text.count > 1, ["-E", "-P", "-X", "-d", "-s", "-x"].contains(args[i].text) { i += 1 }
                if i < args.count, ["-H", "-L"].contains(args[i].text) { return false }
                while i < args.count, !args[i].text.hasPrefix("-"), !["!", "(", ")"].contains(args[i].text) { paths.append(args[i]); i += 1 }
                let expr = args[i...]
                guard !expr.contains(where: { $0.expands || ["-exec", "-execdir", "-ok", "-okdir", "-L", "-follow"].contains($0.text) }) else { return false }
                for p in paths.isEmpty ? [Word(text: ".")] : paths {
                    guard !p.expands, !p.braces, p.globAt == nil, inside(resolve(p.text, from: dir), roots, strict: false) else { return false }
                }
            case "git":
                guard risk(seg.map(\.text).joined(separator: " ")) != nil else { continue }
                var i = 0, at = dir
                while i < args.count, args[i].text.hasPrefix("-") {
                    let o = args[i].text
                    if o == "-C", i + 1 < args.count {
                        let p = args[i + 1]; guard !p.expands, !p.braces, p.globAt == nil else { return false }
                        at = resolve(p.text, from: at); i += 2
                    } else { return false }   // -c, --git-dir, --work-tree… : on ne suit pas
                }
                guard i < args.count, ["rm", "clean", "reset"].contains(args[i].text) else { return false }
                // Les chemins de git restent dans le dépôt de `at` : il suffit que `at` soit dans la copie.
                guard !args[(i + 1)...].contains(where: \.expands), inside(at, roots, strict: false) else { return false }
            default:
                if risk(seg.map(\.text).joined(separator: " ")) != nil { return false }
            }
        }
        return true
    }

    // MARK: Installations que la bulle contient

    /// Programmes qui lancent une autre commande ou du texte : on ne sait pas ce qu'ils installent, on redemande.
    private static let runners: Set<String> = ["sh", "bash", "zsh", "dash", "ksh", "fish", "eval", "source", ".", "xargs", "ssh", "parallel", "watch", "su", "doas", "osascript", "sudo"]
    private static let launchers: Set<String> = runners.union(["env", "command", "exec", "nohup", "time"])
    /// Options qui sortent du dossier du projet (installation globale, autre dépôt de paquets, autre dossier).
    private static func wanders(_ o: String) -> Bool {
        if o.hasPrefix("--") { return ["--global", "--prefix", "--registry", "--location", "--cwd", "--userconfig", "--globalconfig", "--index-url", "--extra-index-url", "--find-links", "--target", "--root", "--user", "--package", "--call"].contains { o == $0 || o.hasPrefix($0 + "=") } }
        return ["-C", "-p", "-i", "-f"].contains(o) || (o.hasPrefix("-") && o.dropFirst().contains("g"))
    }

    private struct Manifest { var deps: [String: String] = [:]; var locked: Set<String> = []; var bins: Set<String> = []; var texts = "" }
    /// Ce que le projet déclare déjà (package.json, package-lock.json, node_modules/.bin, requirements, pyproject), du dossier
    /// courant jusqu'à la racine de la copie. Rien n'est lu hors des dossiers de travail.
    private static func manifest(from dir: String, roots: [String]) -> Manifest {
        var m = Manifest(), d = dir
        let fm = FileManager.default
        while inside(d, roots, strict: false) {
            if let data = fm.contents(atPath: d + "/package.json"), data.count < 2_000_000, let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                for k in ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] {
                    for (n, v) in (o[k] as? [String: Any]) ?? [:] { m.deps[n] = v as? String ?? "" }
                }
            }
            if let data = fm.contents(atPath: d + "/package-lock.json"), data.count < 16_000_000, let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                for k in ((o["packages"] as? [String: Any]) ?? [:]).keys where k.hasPrefix("node_modules/") && !k.dropFirst(13).contains("node_modules/") { m.locked.insert(String(k.dropFirst(13))) }
            }
            if let bins = try? fm.contentsOfDirectory(atPath: d + "/node_modules/.bin") { m.bins.formUnion(bins) }
            for f in ["requirements.txt", "requirements-dev.txt", "pyproject.toml"] {
                if let data = fm.contents(atPath: d + "/" + f), data.count < 1_000_000 { m.texts += "\n" + String(decoding: data, as: UTF8.self).lowercased() }
            }
            let up = (d as NSString).deletingLastPathComponent
            if up == d { break }
            d = up
        }
        return m
    }

    /// `nom`, `nom@x`, `@portée/nom@x` → (nom, version) ; nil pour une adresse, un chemin, un dépôt git.
    private static func spec(_ t: String) -> (name: String, version: String)? {
        guard !t.isEmpty, !t.contains(":"), !t.hasPrefix("."), !t.hasPrefix("/"), !t.hasPrefix("~") else { return nil }
        var name = t, version = ""
        if let i = t.dropFirst().lastIndex(of: "@") { name = String(t[..<i]); version = String(t[t.index(after: i)...]) }
        let parts = name.split(separator: "/", omittingEmptySubsequences: false)
        guard parts.count == (name.hasPrefix("@") ? 2 : 1), !name.isEmpty else { return nil }
        return (name, version)
    }

    /// Une commande d'installation dont l'effet reste dans la copie et ne tire rien de nouveau : réinstaller ce que le projet
    /// déclare déjà (`npm ci`, `npm install` seul ou d'un paquet de package.json / du lock, `yarn`, `pnpm i`), retirer un paquet,
    /// lancer un outil déjà présent (`npx tsc` avec `node_modules/.bin/tsc`), `pip install -r requirements.txt`.
    /// Tout le reste (nouveau paquet, `-g`, autre dépôt de paquets, brew, sudo, apt, `curl | sh`, lanceur de texte) redemande.
    private static func installContained(_ seg: [Word], dir: String, roots: [String]) -> Bool {
        guard inside(dir, roots, strict: false) else { return false }
        var ws = seg[...]
        while let f = ws.first, !f.expands, ["then", "do", "else", "elif", "if", "while", "until", "!", "{", "}"].contains(f.text) { ws = ws.dropFirst() }
        while let f = ws.first, f.text.range(of: #"^[A-Za-z_]\w*="#, options: .regularExpression) != nil { ws = ws.dropFirst() }
        guard let head = ws.first, !head.expands, !head.braces, head.globAt == nil else { return false }
        var name = (head.text as NSString).lastPathComponent
        var args = Array(ws.dropFirst())
        if args.contains(where: { $0.expands || $0.braces || $0.globAt != nil }) { return false }
        if launchers.contains(name) { return false }
        if name.hasPrefix("python"), args.count >= 2, args[0].text == "-m", ["pip", "pip3"].contains(args[1].text) { name = "pip"; args = Array(args.dropFirst(2)) }
        let words = args.map(\.text)
        let m = manifest(from: dir, roots: roots)
        switch name {
        case "npm", "pnpm", "yarn", "bun":
            guard let i = words.firstIndex(where: { !$0.hasPrefix("-") }) else { return name == "yarn" || name == "pnpm" || name == "bun" ? !words.contains(where: wanders) : false }
            guard !words.contains(where: wanders), !words[..<i].contains(where: { $0 == "-C" }) else { return false }
            let rest = Array(words[(i + 1)...])
            let pkgs = rest.filter { !$0.hasPrefix("-") }
            switch words[i] {
            case "ci", "clean-install", "cit", "install-ci-test": return true
            case "uninstall", "remove", "rm", "un", "unlink": return true
            case "install", "i", "add":
                return pkgs.allSatisfy { t in
                    guard let sp = spec(t) else { return false }
                    if let v = m.deps[sp.name] { return sp.version.isEmpty || sp.version == v }
                    return sp.version.isEmpty && m.locked.contains(sp.name)
                }
            case "exec", "x":
                guard let t = pkgs.first, let sp = spec(t) else { return false }
                return sp.version.isEmpty && (m.bins.contains(sp.name) || m.deps[sp.name] != nil)
            default: return false
            }
        case "npx", "bunx", "pnpx":
            guard !words.contains(where: wanders), let t = words.first(where: { !$0.hasPrefix("-") }), let sp = spec(t) else { return false }
            let bin = (sp.name as NSString).lastPathComponent
            return sp.version.isEmpty && (m.bins.contains(sp.name) || m.bins.contains(bin) || m.deps[sp.name] != nil)
        case "pip", "pip3":
            guard words.first == "install", !words.contains(where: wanders) else { return false }
            var i = 1
            while i < words.count {
                let w = words[i]
                if w == "-r" || w == "--requirement" || w == "-e" || w == "--editable", i + 1 < words.count {
                    let t = words[i + 1]
                    guard !t.contains(":"), inside(resolve(t, from: dir), roots, strict: false) else { return false }
                    i += 2; continue
                }
                if w.hasPrefix("-") { i += 1; continue }
                guard let sp = spec(w), m.texts.range(of: #"(?<![\w.-])"# + NSRegularExpression.escapedPattern(for: sp.name.lowercased()) + #"(?![\w.-])"#, options: .regularExpression) != nil else { return false }
                i += 1
            }
            return true
        default:
            return false
        }
    }

    /// Chaque commande risquée de la ligne est une installation que la bulle contient (voir `installContained`).
    static func contained(_ command: String, cwd: String, roots: [String]) -> Bool {
        guard !roots.isEmpty, cwd.hasPrefix("/"), let segs = segments(command) else { return false }
        var dir = real(cwd)
        for seg in segs {
            let text = seg.map(\.text).joined(separator: " ")
            if let h = seg.first, ["cd", "pushd"].contains((h.text as NSString).lastPathComponent) {
                guard let to = seg.dropFirst().first(where: { !$0.text.hasPrefix("-") }), !to.expands, !to.braces, to.globAt == nil else { return false }
                dir = resolve(to.text, from: dir); continue
            }
            let head = ((seg.first?.text ?? "") as NSString).lastPathComponent
            guard installRisk(text) != nil || runners.contains(head) else { continue }
            guard installContained(seg, dir: dir, roots: roots) else { return false }
        }
        return true
    }

    // MARK: Côté agent

    /// Réglages passés à Claude Code (`--settings`) pour un tour : le hook qui soumet chaque commande à ce garde (`bash`),
    /// et la boîte aux lettres des messages forcés (hooks PostToolUse et Stop, voir `post`).
    /// Sans serveur possible, le hook refuse toute commande : jamais de terminal sans garde. Toujours : le refus d'allow_large sur Read.
    /// `roots` : les dossiers où l'agent supprime sans confirmation (sa copie, celles des autres dépôts) ; vide = partout.
    func settings(run: String, project: String, roots: [String] = [], bubble: Bool = false, bash: Bool = true) -> String? {
        var command = "echo 'Studio : garde indisponible, commande refusée.' >&2; exit 2"
        var hooks: [String: Any] = [:]
        if start() {
            let token = UUID().uuidString.replacingOccurrences(of: "-", with: "")
            lock.lock(); tokens[token] = (run, project, roots.map(Self.real).filter { $0.count > 1 }, bubble); let p = port; lock.unlock()
            command = "r=$(/usr/bin/curl -s -m 570 -X POST -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:\(p)/garde/\(token)) || r=; "
                + "[ \"$r\" = ok ] && exit 0; echo \"${r:-Studio ne répond pas : commande refusée.}\" >&2; exit 2"
            // Boîte aux lettres : jamais bloquante (Studio muet, lettre absente : sortie vide, code 0, l'agent continue).
            let box = "/usr/bin/curl -s -m 5 -X POST -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:\(p)/boite/\(token) 2>/dev/null; exit 0"
            let mail: [String: Any] = ["type": "command", "command": box, "timeout": 10]
            hooks["PostToolUse"] = [["matcher": "*", "hooks": [mail]]]
            hooks["Stop"] = [["hooks": [mail]]]
        }
        // Read avec allow_large passe outre le plafond d'une lecture (AgentTuning.readTokens) : refusé, sans serveur
        // (le hook lit l'appel sur son entrée standard). L'agent relit alors par pages ou cherche avec Grep.
        let large = "/usr/bin/grep -Eq '\"allow_large\"[[:space:]]*:[[:space:]]*true' && { echo 'Studio : allow_large refusé, lis par pages (offset, limit) ou cherche avec Grep.' >&2; exit 2; }; exit 0"
        var pre: [[String: Any]] = [["matcher": "Read", "hooks": [["type": "command", "command": large, "timeout": 10]]]]
        if bash { pre.append(["matcher": "Bash", "hooks": [["type": "command", "command": command, "timeout": 600]]]) }
        hooks["PreToolUse"] = pre
        guard let data = try? JSONSerialization.data(withJSONObject: ["hooks": hooks]) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    // MARK: Messages forcés

    /// Une lettre : message forcé de l'utilisateur, déjà mis en forme par le portier (porter.ts). `target` : sous-agent visé ("" : l'agent principal).
    private struct Letter { let id = UUID().uuidString; let text: String; let target: String }
    private var inbox: [String: [Letter]] = [:]

    /// Ce tour a-t-il sa boîte aux lettres (hooks posés, serveur local prêt) ?
    func hasMailbox(run: String) -> Bool { lock.lock(); defer { lock.unlock() }; return tokens.values.contains { $0.run == run } }

    /// Dépose un message forcé pour un tour en cours, sans le couper : Claude Code le lit après son prochain appel d'outil
    /// (PostToolUse, `additionalContext`), ou, s'il allait finir son tour sans en appeler, au moment de s'arrêter (Stop bloqué,
    /// le message en raison : il continue). Faux si ce tour n'a pas de boîte.
    func post(run: String, text: String, target: String = "") -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard tokens.values.contains(where: { $0.run == run }) else { return false }
        inbox[run, default: []].append(Letter(text: text, target: target)); return true
    }

    /// Un hook de la boîte : rend les lettres de ce tour à qui peut les lire. L'agent principal prend tout ; un sous-agent
    /// (`agent_id` présent) ne prend que celles qui lui sont adressées. Rien à remettre : réponse vide.
    private func mail(_ c: NWConnection, token: String, body: Data) {
        let o = (try? JSONSerialization.jsonObject(with: body) as? [String: Any]) ?? [:]
        let event = o["hook_event_name"] as? String ?? "PostToolUse"
        let sub = (o["agent_id"] as? String ?? "").isEmpty ? "" : (o["agent_type"] as? String ?? "?")
        lock.lock()
        guard let owner = tokens[token], let all = inbox[owner.run], !all.isEmpty else { lock.unlock(); return send(c, "") }
        let mine = all.filter { sub.isEmpty || (!$0.target.isEmpty && $0.target.caseInsensitiveCompare(sub) == .orderedSame) }
        let ids = Set(mine.map(\.id)), left = all.filter { !ids.contains($0.id) }
        inbox[owner.run] = left.isEmpty ? nil : left
        lock.unlock()
        guard !mine.isEmpty else { return send(c, "") }
        let text = mine.map(\.text).joined(separator: "\n\n")
        let out: [String: Any] = event == "Stop"
            ? ["decision": "block", "reason": text]
            : ["hookSpecificOutput": ["hookEventName": event, "additionalContext": text]]
        Agents.shared.delivered(run: owner.run, texts: mine.map(\.text))
        send(c, (try? JSONSerialization.data(withJSONObject: out)).map { String(decoding: $0, as: UTF8.self) } ?? "")
    }

    /// Fin d'un tour : son jeton ne vaut plus rien, et ce qu'il attendait encore est refusé.
    /// Rend les messages forcés que le tour n'a pas lus (arrêt, erreur) : l'appelant les remet en attente.
    @discardableResult
    func release(run: String) -> [String] {
        lock.lock()
        tokens = tokens.filter { $0.value.run != run }
        let unread = (inbox.removeValue(forKey: run) ?? []).map(\.text)
        let gone = asks.filter { $0.run == run }
        asks.removeAll { $0.run == run }
        let replies = gone.compactMap { a -> ((String) -> Void)? in let r = a.reply; a.reply = nil; return r }
        lock.unlock()
        for r in replies { r("Tour terminé : commande refusée.") }
        if !gone.isEmpty { signal() }
        return unread
    }

    // MARK: Côté page

    func list() -> [String: Any] {
        lock.lock(); defer { lock.unlock() }
        return ["ok": true, "asks": asks.map { a -> [String: Any] in
            ["id": a.id, "run": a.run, "project": a.project, "kind": a.kind, "what": a.what, "command": a.command, "cwd": a.cwd,
             "agent": a.agent, "at": Int(a.at.timeIntervalSince1970 * 1000), "until": Int((a.at.timeIntervalSince1970 + Self.wait) * 1000)]
        }]
    }

    /// Réponse de l'utilisateur. Autoriser demande Touch ID ou le mot de passe du Mac ; sans l'un des deux, rien ne passe.
    func answer(id: String, allow: Bool, done: @escaping ([String: Any]) -> Void) {
        lock.lock(); let ask = asks.first { $0.id == id }; lock.unlock()
        guard let ask else { return done(["ok": false, "message": "Cette demande n’attend plus (déjà traitée, ou délai dépassé)."]) }
        guard allow else {
            settle(ask, "Refusé par l’utilisateur. Ne cherche pas un autre moyen d’y arriver : continue sans, et dis-le dans ton compte rendu.")
            return done(["ok": true])
        }
        let ctx = LAContext()
        var err: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else {
            return done(["ok": false, "message": "Ce Mac n’a ni Touch ID ni mot de passe de session : impossible de confirmer."])
        }
        let short = ask.command.count > 120 ? String(ask.command.prefix(120)) + "…" : ask.command
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "autoriser un agent à \(ask.what) : \(short)") { ok, _ in
            guard ok else { return done(["ok": false, "message": "Confirmation annulée : la demande attend toujours."]) }
            self.lock.lock(); let still = self.asks.contains { $0 === ask }; self.lock.unlock()
            guard still else { return done(["ok": false, "message": "Délai dépassé : la commande a déjà été refusée."]) }
            self.settle(ask, "ok")
            self.remember(ask)
            done(["ok": true])
        }
    }

    /// Retient la commande confirmée, et laisse passer celles, identiques, qui attendaient aussi.
    private func remember(_ ask: Ask) {
        guard let key = ask.key else { return }
        lock.lock()
        approved[key] = Date().addingTimeInterval(Self.memory)
        let same = asks.filter { $0.key == key }
        lock.unlock()
        for a in same { settle(a, "ok") }
    }

    private func settle(_ ask: Ask, _ text: String) {
        lock.lock()
        asks.removeAll { $0 === ask }
        let reply = ask.reply; ask.reply = nil
        lock.unlock()
        reply?(text)
        signal()
    }

    private func signal() { DispatchQueue.main.async { NotificationCenter.default.post(name: Self.changed, object: nil) } }

    // MARK: Serveur (127.0.0.1 seulement)

    private func start() -> Bool {
        lock.lock(); defer { lock.unlock() }
        if listener != nil { return true }
        for candidate in UInt16(47310)..<UInt16(47370) {
            guard let p = NWEndpoint.Port(rawValue: candidate) else { continue }
            let params = NWParameters.tcp
            params.requiredLocalEndpoint = NWEndpoint.hostPort(host: NWEndpoint.Host.ipv4(IPv4Address.loopback), port: p)
            guard let l = try? NWListener(using: params) else { continue }
            let ready = DispatchSemaphore(value: 0)
            let result = Outcome()
            l.stateUpdateHandler = { state in
                switch state {
                case .ready: result.ok = true; ready.signal()
                case .failed, .cancelled: ready.signal()
                default: break
                }
            }
            l.newConnectionHandler = { [weak self] c in
                guard let self else { c.cancel(); return }
                c.start(queue: self.queue)
                self.read(c, Data())
            }
            l.start(queue: queue)
            _ = ready.wait(timeout: .now() + 2)
            l.stateUpdateHandler = nil
            if result.ok { listener = l; port = candidate; return true }
            l.cancel()
        }
        return false
    }
    private final class Outcome { var ok = false }

    /// Lit la requête entière (en-tête puis corps annoncé par Content-Length), puis la traite.
    private func read(_ c: NWConnection, _ acc: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [weak self] data, _, done, error in
            guard let self else { c.cancel(); return }
            var buf = acc
            if let d = data { buf.append(d) }
            if let end = buf.range(of: Data("\r\n\r\n".utf8)) {
                let head = String(decoding: buf.subdata(in: 0..<end.lowerBound), as: UTF8.self)
                let lines = head.components(separatedBy: "\r\n")
                let length = lines.dropFirst().compactMap { l -> Int? in
                    let kv = l.split(separator: ":", maxSplits: 1)
                    return kv.count == 2 && kv[0].lowercased() == "content-length" ? Int(kv[1].trimmingCharacters(in: .whitespaces)) : nil
                }.first ?? 0
                guard length <= Self.maxBody else { return self.send(c, "Commande trop longue pour être vérifiée : refusée.") }
                let body = buf.subdata(in: end.upperBound..<buf.count)
                if body.count >= length { return self.handle(c, request: lines.first ?? "", body: body.prefix(length)) }
            }
            if done || error != nil || buf.count > Self.maxBody + 16_384 { c.cancel() } else { self.read(c, buf) }
        }
    }

    private func handle(_ c: NWConnection, request: String, body: Data) {
        let parts = request.components(separatedBy: " ")
        if parts.count >= 2, parts[0] == "POST", parts[1].hasPrefix("/boite/") { return mail(c, token: String(parts[1].dropFirst("/boite/".count)), body: body) }
        guard parts.count >= 2, parts[0] == "POST", parts[1].hasPrefix("/garde/") else { return send(c, "Demande refusée.") }
        let token = String(parts[1].dropFirst("/garde/".count))
        lock.lock(); let owner = tokens[token]; let waiting = asks.filter { $0.run == owner?.run }.count; lock.unlock()
        guard let owner else { return send(c, "Tour inconnu de Studio : commande refusée.") }
        guard let o = try? JSONSerialization.jsonObject(with: body) as? [String: Any] else { return send(c, "Demande illisible : commande refusée.") }
        // Le hook ne vise que Bash ; tout autre outil arrivé ici n'a rien à faire vérifier.
        guard o["tool_name"] as? String == "Bash" else { return send(c, "ok") }
        guard let command = (o["tool_input"] as? [String: Any])?["command"] as? String else { return send(c, "Commande illisible : refusée.") }
        let cwd = o["cwd"] as? String ?? ""
        let inBubble = owner.bubble && !owner.roots.isEmpty
        // Suppression : chez soi (`local`), ou dans la bulle (macOS interdit déjà toute écriture hors de la copie : script,
        // variable, find -exec, branche de son propre dépôt…) sauf ce qui sort de ce Mac (branche distante, push --force, GitHub, DELETE, Docker).
        var risk: (kind: String, what: String)?
        if let what = Self.deleteRisk(command), !Self.local(command, cwd: cwd, roots: owner.roots), !(inBubble && !Self.leavesMachine(command)) { risk = ("delete", what) }
        // Installation : dans la bulle, ce que le projet déclare déjà et qui ne sort pas de la copie passe (`contained`) ; le reste demande.
        if risk == nil, let what = Self.installRisk(command), !(inBubble && Self.contained(command, cwd: cwd, roots: owner.roots)) { risk = ("install", what) }
        guard let risk else { return send(c, "ok") }
        // Même commande déjà confirmée pour ce projet dans les dernières minutes : on ne redemande pas.
        let key = Self.memoKey(owner.project, command)
        lock.lock(); approved = approved.filter { $0.value > Date() }; let known = approved[key] != nil; lock.unlock()
        if known { return send(c, "ok") }
        guard waiting < Self.maxPerRun else { return send(c, "Trop de confirmations en attente pour cet agent : commande refusée.") }

        let ask = Ask(run: owner.run, project: owner.project, kind: risk.kind, what: risk.what, command: String(command.prefix(4000)),
                      cwd: cwd, agent: o["agent_type"] as? String ?? "")
        ask.key = Self.memorable(risk.what, command) ? key : nil
        ask.reply = { [weak self] text in self?.send(c, text) }
        lock.lock(); asks.append(ask); lock.unlock()
        signal()
        Notifier.shared.post(title: ask.kind == "delete" ? "Un agent demande à supprimer" : "Un agent demande à installer",
                             body: String(command.prefix(160)), url: nil, thread: "agents")
        queue.asyncAfter(deadline: .now() + Self.wait) { [weak self] in
            self?.settle(ask, "L’utilisateur n’a pas confirmé à temps. N’essaie pas autrement : continue sans, et dis dans ton compte rendu ce qui reste à faire à la main.")
        }
    }

    private func send(_ c: NWConnection, _ text: String) {
        let body = Data(text.utf8)
        var out = Data("HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n".utf8)
        out.append(body)
        c.send(content: out, completion: .contentProcessed { _ in c.cancel() })
    }
}
#endif
