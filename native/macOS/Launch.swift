// Rideau de lancement du Mac : pendant que la page charge, le logo se dessine au ressort sur la couleur du cadre,
// puis s'efface en grossissant sur l'application. Core Animation seulement (transform, opacité) ; « Réduire les animations »
// du système le ramène à un simple fondu.
import AppKit
import QuartzCore

final class LaunchCurtain: NSView {
    private let mark = CALayer(), dot = CALayer(), bar = CALayer()
    private let shown = CACurrentMediaTime()
    private var played = false, lifted = false
    private var calm: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
    /** Durée minimale à l'écran : le logo a le temps de se poser, même si la page est prête tout de suite. */
    private let minimum: CFTimeInterval = 0.6

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        autoresizingMask = [.width, .height]
        // Le logo de src/ui/kit.ts (viewBox 20 × 20), dessiné trois fois plus grand : un point, une barre orange.
        mark.bounds = CGRect(x: 0, y: 0, width: 60, height: 60)
        dot.frame = CGRect(x: 4.5, y: 21.9, width: 16.2, height: 16.2)
        dot.cornerRadius = 8.1
        bar.frame = CGRect(x: 30, y: 3, width: 7.2, height: 54)
        bar.cornerRadius = 3.6
        bar.backgroundColor = NSColor(srgbRed: 0xF0 / 255, green: 0x4A / 255, blue: 0x23 / 255, alpha: 1).cgColor
        mark.addSublayer(dot)
        mark.addSublayer(bar)
        layer?.addSublayer(mark)
    }
    required init?(coder: NSCoder) { nil }

    // Couleurs relues à chaque changement d'apparence : le rideau suit le thème choisi dans Studio.
    override var wantsUpdateLayer: Bool { true }
    override func updateLayer() {
        let dark = effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        layer?.backgroundColor = (dark ? NSColor(srgbRed: 0x08 / 255, green: 0x09 / 255, blue: 0x0A / 255, alpha: 1)
                                       : NSColor(srgbRed: 0xF2 / 255, green: 0xF2 / 255, blue: 0xF3 / 255, alpha: 1)).cgColor
        dot.backgroundColor = (dark ? NSColor.white : NSColor(white: 0.1, alpha: 1)).cgColor
    }
    override func layout() {
        super.layout()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        mark.position = CGPoint(x: bounds.midX, y: bounds.midY)
        CATransaction.commit()
    }
    /** Tant qu'il est là, le rideau prend les clics : rien ne part vers une page à moitié chargée. */
    override func hitTest(_ point: NSPoint) -> NSView? { lifted ? nil : self }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        guard window != nil, !played else { return }
        played = true
        guard !calm else { return }
        let now = CACurrentMediaTime()
        // La barre pousse depuis son milieu, le point la suit : deux ressorts décalés de 110 ms.
        bar.add(spring("transform.scale.y", from: 0, to: 1, stiffness: 190, damping: 17, at: now), forKey: "in")
        dot.add(spring("transform.scale", from: 0, to: 1, stiffness: 240, damping: 15, at: now + 0.11), forKey: "in")
    }

    /** La page est prête : le logo grossit, le rideau s'efface, puis il quitte la fenêtre. Sans effet au second appel. */
    func lift() {
        guard !lifted else { return }
        let wait = max(0, minimum - (CACurrentMediaTime() - shown))
        DispatchQueue.main.asyncAfter(deadline: .now() + (calm ? 0 : wait)) { [weak self] in
            guard let self, !self.lifted else { return }
            self.lifted = true
            if !self.calm {
                let grow = self.spring("transform.scale", from: 1, to: 1.45, stiffness: 120, damping: 20, at: CACurrentMediaTime())
                self.mark.add(grow, forKey: "out")
                self.mark.setAffineTransform(CGAffineTransform(scaleX: 1.45, y: 1.45))
            }
            NSAnimationContext.runAnimationGroup({ ctx in
                ctx.duration = self.calm ? 0.15 : 0.34
                ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0.8, 0.2, 1)
                self.animator().alphaValue = 0
            }, completionHandler: { [weak self] in self?.removeFromSuperview() })
        }
    }

    private func spring(_ key: String, from: CGFloat, to: CGFloat, stiffness: CGFloat, damping: CGFloat, at begin: CFTimeInterval) -> CASpringAnimation {
        let a = CASpringAnimation(keyPath: key)
        a.fromValue = from
        a.toValue = to
        a.mass = 1
        a.stiffness = stiffness
        a.damping = damping
        a.duration = a.settlingDuration
        a.beginTime = begin
        a.fillMode = .backwards
        return a
    }
}
