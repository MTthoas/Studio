import Foundation

/// Garde-fou contre les tours qui tournent en rond : un agent qui relance le même appel d'outil sans rien écrire entre-temps,
/// ou qui attend en boucle (`sleep`, relecture de la sortie d'une tâche de fond), consomme des jetons sans avancer.
/// Chaque appel d'outil du flux passe par `see` ; la portée est l'agent principal ("") ou un sous-agent (`parent_tool_use_id`),
/// suivis séparément. Une écriture (Edit, Write…), dans n'importe quelle portée, remet tout à zéro : relancer les tests après
/// une correction, la sienne ou celle d'un sous-agent, est normal.
/// Premier signal : `.warn` (Studio prévient l'agent par sa boîte aux lettres) ; s'il continue : `.stop` (Studio l'arrête).
struct AgentLoop {
    enum Verdict: Equatable { case none, warn(String), stop(String) }

    /// Même appel répété depuis la dernière écriture : avertir à `repeatWarn`, arrêter `repeatStop` répétitions plus loin.
    static let repeatWarn = 5, repeatStop = 3
    /// Appels d'attente depuis la dernière écriture : avertir, puis arrêter.
    static let waitWarn = 12, waitStop = 8
    static let writers: Set<String> = ["Edit", "Write", "MultiEdit", "NotebookEdit"]
    static let pollers: Set<String> = ["BashOutput", "TaskOutput"]
    private static let sleepRe = try! NSRegularExpression(pattern: "(^|[;&|(\\s])sleep\\s+[0-9]")
    /// Commande Bash qui modifie des fichiers (édition en place, redirection, heredoc, script, copie…) : compte comme écriture.
    private static let bashWriteRe = try! NSRegularExpression(pattern: "(sed|perl)\\s+-i|(^|[^0-9&>])>{1,2}\\s*[^&\\s]|\\btee\\b|<<|\\bpython3?\\b|\\bnode\\s|\\b(cp|mv|rm|mkdir|touch|patch)\\s|\\bgit\\s+(apply|checkout|restore|mv|rm|add)\\b|\\bnpm\\s+(ci|install|i)\\b")

    /// L'appel modifie-t-il des fichiers ? (outils d'écriture, ou Bash qui écrit)
    static func writes(_ name: String, _ input: [String: Any]) -> Bool {
        if writers.contains(name) { return true }
        guard name == "Bash", let c = input["command"] as? String else { return false }
        return bashWriteRe.firstMatch(in: c, range: NSRange(c.startIndex..., in: c)) != nil
    }

    private struct Scope { var counts: [String: Int] = [:]; var waits = 0; var warnedAt: [String: Int] = [:]; var waitWarnedAt = -1 }
    private var scopes: [String: Scope] = [:]
    private var seenIds = Set<String>()
    /// Avertissement déjà envoyé (une portée a été prévenue) : la répétition suivante arrête l'agent.
    private(set) var warnings = 0

    /// Signature stable d'un appel : nom + entrée en JSON à clés triées (la description, libre, n'en fait pas partie).
    static func signature(_ name: String, _ input: [String: Any]) -> String {
        var i = input; i.removeValue(forKey: "description")
        let d = (try? JSONSerialization.data(withJSONObject: i, options: [.sortedKeys])) ?? Data()
        return name + " " + String(decoding: d, as: UTF8.self)
    }

    /// Appel d'attente : `sleep N` dans une commande Bash, ou lecture de la sortie d'une tâche de fond.
    static func isWait(_ name: String, _ input: [String: Any]) -> Bool {
        if pollers.contains(name) { return true }
        guard name == "Bash", let c = input["command"] as? String else { return false }
        return sleepRe.firstMatch(in: c, range: NSRange(c.startIndex..., in: c)) != nil
    }

    /// Ce que ferait un appel d'outil vu dans le flux (`id` : celui du bloc tool_use, pour ne pas le compter deux fois).
    mutating func see(id: String, name: String, input: [String: Any], scope: String) -> Verdict {
        if !id.isEmpty {
            if seenIds.count > 5000 { seenIds.removeAll() }
            guard seenIds.insert(id).inserted else { return .none }
        }
        // Une écriture est un progrès : tout repart de zéro, avertissements compris.
        if !Self.isWait(name, input), Self.writes(name, input) { scopes.removeAll(); return .none }
        var s = scopes[scope] ?? Scope()
        defer { scopes[scope] = s }
        let who = scope.isEmpty ? "" : " (sous-agent)"
        let short = String((input["command"] as? String ?? input["file_path"] as? String ?? input["pattern"] as? String ?? "").prefix(80))
        let what = short.isEmpty ? name : "\(name) « \(short) »"

        if Self.isWait(name, input) {
            s.waits += 1
            if s.waitWarnedAt < 0, s.waits >= Self.waitWarn {
                s.waitWarnedAt = s.waits; warnings += 1
                return .warn("attente en boucle\(who) : \(s.waits) appels d'attente (sleep, sortie de tâche de fond) sans rien modifier")
            }
            if s.waitWarnedAt >= 0, s.waits >= s.waitWarnedAt + Self.waitStop {
                return .stop("attente en boucle\(who) malgré l'avertissement : \(s.waits) appels d'attente sans rien modifier")
            }
            return .none
        }

        let sig = Self.signature(name, input)
        let n = (s.counts[sig] ?? 0) + 1
        s.counts[sig] = n
        if let w = s.warnedAt[sig] {
            if n >= w + Self.repeatStop { return .stop("même appel répété\(who) malgré l'avertissement : \(what), \(n) fois sans rien modifier") }
        } else if n >= Self.repeatWarn {
            s.warnedAt[sig] = n; warnings += 1
            return .warn("même appel répété\(who) : \(what), \(n) fois sans rien modifier")
        }
        return .none
    }

    /// Message remis à l'agent avec `.warn` (boîte aux lettres d'AgentGuard).
    static func warning(_ why: String) -> String {
        "Studio a repéré une boucle (\(why)). Ces appels consomment des jetons sans faire avancer le travail. Change d'approche : si tu attends quelque chose qui ne vient pas, ou si tu es bloqué, arrête-toi et rends ton compte rendu en disant ce qui bloque. Si tu répètes encore, Studio arrêtera ce tour."
    }
}
