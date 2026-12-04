// Bouton « Mettre à jour l'iPhone » (onglet Mises à jour, Mac seulement) : dans le clone du dépôt Studio choisi une
// fois, `git pull --ff-only` (sauté si la copie a des changements), puis `native/iphone.sh` qui compile et installe
// sur l'iPhone branché (compte Apple gratuit). La page interroge l'état ; la date de la dernière installation réussie
// sert au rappel : l'app signée par un compte gratuit expire au bout de 7 jours.
import Foundation
#if os(macOS)
import AppKit

final class IPhoneBuild {
    static let shared = IPhoneBuild()
    private static let sourceKey = "studio.iphoneSource", lastKey = "studio.iphoneLastInstall"
    private let lock = NSLock()
    private var process: Process?
    private var log = ""
    private var state = "idle"   // idle, running, ok, error
    private var message = ""

    private var source: String? { UserDefaults.standard.string(forKey: Self.sourceKey) }
    private static func valid(_ dir: String) -> Bool { FileManager.default.isExecutableFile(atPath: dir + "/native/iphone.sh") }

    func info() -> [String: Any] {
        lock.lock(); defer { lock.unlock() }
        let last = UserDefaults.standard.double(forKey: Self.lastKey)
        let tail = log.split(separator: "\n", omittingEmptySubsequences: true).suffix(12).joined(separator: "\n")
        return ["ok": true, "source": source ?? NSNull(), "valid": source.map(Self.valid) ?? false, "state": state,
                "message": message, "log": tail, "lastInstall": last > 0 ? last : NSNull()]
    }

    /// Choix du clone du dépôt Studio (doit contenir native/iphone.sh).
    func pick(done: @escaping ([String: Any]) -> Void) {
        DispatchQueue.main.async {
            let panel = NSOpenPanel()
            panel.canChooseDirectories = true; panel.canChooseFiles = false; panel.allowsMultipleSelection = false
            panel.prompt = "Choisir ce dossier"
            panel.message = "Dossier du dépôt Studio (celui qui contient native/iphone.sh)"
            if let s = self.source { panel.directoryURL = URL(fileURLWithPath: s) }
            panel.begin { r in
                guard r == .OK, let url = panel.url else { return done(self.info()) }
                let dir = url.path
                guard Self.valid(dir) else { var i = self.info(); i["ok"] = false; i["message"] = "Ce dossier ne contient pas native/iphone.sh."; return done(i) }
                UserDefaults.standard.set(dir, forKey: Self.sourceKey)
                done(self.info())
            }
        }
    }

    func start() -> [String: Any] {
        lock.lock()
        guard process == nil else { lock.unlock(); return info() }
        guard let dir = source, Self.valid(dir) else { lock.unlock(); return ["ok": false, "message": "Choisis d'abord le dossier du dépôt Studio."] }
        // Pull seulement sur une copie propre, en avance rapide : jamais de fusion ni d'écrasement.
        let script = """
        set -e
        if git rev-parse --git-dir >/dev/null 2>&1; then
          if [ -z "$(git status --porcelain)" ]; then echo "→ Récupération des derniers changements"; git pull --ff-only 2>&1 || echo "⚠ git pull impossible, compilation de la version locale"
          else echo "⚠ Le dossier a des changements non commités : git pull sauté, compilation de la version locale"; fi
        fi
        ./native/iphone.sh
        """
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/bash")
        p.arguments = ["-c", script]
        p.currentDirectoryURL = URL(fileURLWithPath: dir)
        var env = ProcessInfo.processInfo.environment
        env["HOME"] = NSHomeDirectory()
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        env["GIT_TERMINAL_PROMPT"] = "0"
        p.environment = env
        let pipe = Pipe()
        p.standardOutput = pipe; p.standardError = pipe; p.standardInput = FileHandle.nullDevice
        pipe.fileHandleForReading.readabilityHandler = { [weak self] h in
            let d = h.availableData
            guard let self, !d.isEmpty else { h.readabilityHandler = nil; return }
            self.lock.lock(); defer { self.lock.unlock() }
            self.log += String(decoding: d, as: UTF8.self)
            if self.log.count > 40_000 { self.log = String(self.log.suffix(20_000)) }
        }
        p.terminationHandler = { [weak self] proc in
            guard let self else { return }
            DispatchQueue.global().asyncAfter(deadline: .now() + 0.3) {
                self.lock.lock(); defer { self.lock.unlock() }
                self.process = nil
                if proc.terminationReason == .exit && proc.terminationStatus == 0 {
                    self.state = "ok"; self.message = "Studio est installée sur l'iPhone."
                    UserDefaults.standard.set((Date().timeIntervalSince1970 * 1000).rounded(), forKey: Self.lastKey)
                } else {
                    self.state = "error"
                    let last = self.log.split(separator: "\n").last(where: { $0.contains("✗") }).map(String.init)
                    self.message = proc.terminationReason == .uncaughtSignal ? "Arrêté." : (last ?? "La compilation ou l'installation a échoué.")
                }
            }
        }
        log = ""; state = "running"; message = ""
        do { try p.run(); process = p } catch { state = "error"; message = "Impossible de lancer bash." }
        lock.unlock()
        return info()
    }

    func stop() -> [String: Any] {
        lock.lock(); process?.terminate(); lock.unlock()
        return info()
    }
}
#endif
