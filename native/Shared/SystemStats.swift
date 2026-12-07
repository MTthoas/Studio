// Charge de la machine pour la barre du haut (src/integrations/sysmon.ts) : processeur et carte graphique, en pourcentage.
// Deux nombres lus du noyau, rien d'autre : ni nom de processus, ni fichier, ni réseau. Mac seulement.
import Foundation
#if os(macOS)
import IOKit

final class SystemStats {
    static let shared = SystemStats()
    private let lock = NSLock()
    /// Compteurs du noyau à la lecture précédente (utilisateur, système, repos, nice) : la charge est l'écart entre deux lectures.
    private var last: [UInt32]?

    private func ticks() -> [UInt32]? {
        var info = host_cpu_load_info()
        var count = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info>.stride / MemoryLayout<integer_t>.stride)
        let kr = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, $0, &count) }
        }
        guard kr == KERN_SUCCESS else { return nil }
        return [info.cpu_ticks.0, info.cpu_ticks.1, info.cpu_ticks.2, info.cpu_ticks.3]
    }

    /// Part du temps processeur occupé depuis la lecture précédente (tous cœurs confondus), de 0 à 100.
    private func cpu() -> Double? {
        guard var now = ticks() else { return nil }
        var before = last
        if before == nil { before = now; Thread.sleep(forTimeInterval: 0.25); guard let again = ticks() else { return nil }; now = again }
        last = now
        guard let b = before else { return nil }
        // Les compteurs font 32 bits et bouclent : soustraction modulaire.
        let d = (0..<4).map { Double(now[$0] &- b[$0]) }
        let total = d.reduce(0, +)
        return total > 0 ? (d[0] + d[1] + d[3]) / total * 100 : 0
    }

    /// Occupation de la carte graphique la plus chargée (« Device Utilization % » du pilote), nil si le pilote ne la donne pas.
    private func gpu() -> Double? {
        var it: io_iterator_t = 0
        guard IOServiceGetMatchingServices(mach_port_t(MACH_PORT_NULL), IOServiceMatching("IOAccelerator"), &it) == KERN_SUCCESS else { return nil }
        defer { IOObjectRelease(it) }
        var best: Double?
        while true {
            let s = IOIteratorNext(it)
            if s == 0 { break }
            defer { IOObjectRelease(s) }
            guard let p = IORegistryEntryCreateCFProperty(s, "PerformanceStatistics" as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() as? [String: Any],
                  let u = (p["Device Utilization %"] as? NSNumber)?.doubleValue else { continue }
            best = max(best ?? 0, u)
        }
        return best
    }

    /// À appeler hors du fil principal (la première lecture attend un quart de seconde).
    func stats() -> [String: Any] {
        lock.lock(); defer { lock.unlock() }
        guard let c = cpu() else { return ["ok": false, "message": "Charge de la machine illisible."] }
        var r: [String: Any] = ["ok": true, "cpu": Int(min(100, max(0, c)).rounded())]
        if let g = gpu() { r["gpu"] = Int(min(100, max(0, g)).rounded()) }
        return r
    }
}
#endif
