// Studio pour iPhone et iPad : l'application embarquée en plein écran.
import SwiftUI
import WebKit

@main
struct StudioApp: App {
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var calm
    @StateObject private var model = WebModel()

    var body: some Scene {
        WindowGroup {
            // Lancement : le logo se dessine au ressort, puis l'application monte en place quand la page est prête.
            ZStack {
                WebContainer(model: model)
                    .ignoresSafeArea()
                    .opacity(model.loaded ? 1 : 0)
                    .scaleEffect(model.loaded || calm ? 1 : 0.96)
                    .allowsHitTesting(model.loaded)
                if !model.loaded { LaunchMark().transition(.opacity.combined(with: .scale(scale: calm ? 1 : 1.4))) }
            }
                .animation(calm ? .easeOut(duration: 0.15) : .spring(response: 0.5, dampingFraction: 0.82), value: model.loaded)
                .background(Color(UIColor { $0.userInterfaceStyle == .dark ? WebModel.darkFrame : WebModel.lightFrame }).ignoresSafeArea())
                .preferredColorScheme(model.dark.map { $0 ? .dark : .light })
        }
        // En passant en arrière-plan, on enregistre ce qui est en cours de frappe.
        .onChange(of: phase) { newPhase in
            if newPhase != .active { model.shell.flush {} }
        }
    }
}

final class WebModel: ObservableObject {
    static let darkFrame = UIColor(red: 0x08 / 255, green: 0x09 / 255, blue: 0x0A / 255, alpha: 1)
    static let lightFrame = UIColor(red: 0xF2 / 255, green: 0xF2 / 255, blue: 0xF3 / 255, alpha: 1)

    let shell = ShellCoordinator()
    @Published var dark: Bool?
    /** Faux tant que la page n'a pas fini de charger : le logo de lancement reste devant. */
    @Published var loaded = false

    lazy var web: WKWebView = {
        Notifier.shared.setUp()
        let web = Shell.makeWebView(coordinator: shell)
        web.scrollView.contentInsetAdjustmentBehavior = .never // la page gère elle-même les zones sûres (encoche, barre d'accueil)
        web.isOpaque = false
        web.backgroundColor = .clear
        shell.onTheme = { [weak self] dark in DispatchQueue.main.async { self?.dark = dark } }
        // Le logo reste au moins 0,6 s (le temps de se poser), au plus 3 s si la page ne répond pas.
        let born = Date()
        shell.onLoad = { [weak self] in
            DispatchQueue.main.asyncAfter(deadline: .now() + max(0, 0.6 - Date().timeIntervalSince(born))) { self?.loaded = true }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in self?.loaded = true }
        web.load(URLRequest(url: Shell.start))
        return web
    }()
}

struct WebContainer: UIViewRepresentable {
    let model: WebModel
    func makeUIView(context: Context) -> WKWebView { model.web }
    func updateUIView(_ view: WKWebView, context: Context) {}
}

/// Logo de lancement (celui de src/ui/kit.ts) : la barre orange pousse, le point la suit, deux ressorts décalés.
struct LaunchMark: View {
    @Environment(\.accessibilityReduceMotion) private var calm
    @State private var drawn = false

    var body: some View {
        HStack(spacing: 9) {
            Circle().fill(Color.primary).frame(width: 16, height: 16)
                .scaleEffect(drawn ? 1 : 0)
                .animation(calm ? nil : .spring(response: 0.42, dampingFraction: 0.6).delay(0.11), value: drawn)
            Capsule().fill(Color(red: 0xF0 / 255, green: 0x4A / 255, blue: 0x23 / 255)).frame(width: 7, height: 54)
                .scaleEffect(x: 1, y: drawn ? 1 : 0)
                .animation(calm ? nil : .spring(response: 0.5, dampingFraction: 0.68), value: drawn)
        }
        .accessibilityHidden(true)
        .onAppear { drawn = true }
    }
}
