// Note rapide : un raccourci global (⌃⌥N) ouvre, par-dessus n'importe quelle app et sur l'espace en cours,
// un petit panneau pour écrire une note. ↩ la range (même règles que la capture rapide : #tags, #todo),
// ⌘↩ la range et l'ouvre dans Studio, Échap ferme en gardant le brouillon.
// Le panneau n'active pas Studio : en le fermant, on retrouve l'app où l'on était.
// La note est créée par la page déjà ouverte (window.carnet.quickNote) : coffre et synchronisation restent les siens.
// Coffre verrouillé : rien n'est écrit, le brouillon reste ici (en mémoire) et Studio passe devant pour le déverrouiller.
import AppKit
import Carbon.HIToolbox

/// Ce que la page répond : "ok", "locked" (coffre fermé ou page pas prête), "empty" ou "error".
typealias QuickNoteSubmit = (_ text: String, _ open: Bool, _ done: @escaping (String) -> Void) -> Void

final class QuickNote: NSObject, NSWindowDelegate, NSTextViewDelegate {
    static let shared = QuickNote()
    /// Envoie le texte à la page (branché par AppDelegate).
    var submit: QuickNoteSubmit?
    /// Met la fenêtre principale de Studio au premier plan.
    var showStudio: (() -> Void)?

    private var panel: QuickNotePanel?
    private var text: QuickNoteTextView!
    private var placeholder: NSTextField!
    private var hint: NSTextField!
    private var titleLabel: NSTextField!
    private var hotKey: EventHotKeyRef?
    private var busy = false

    private var fr: Bool { UserDefaults.standard.string(forKey: "studio.lang") == "fr" }
    private func L(_ f: String, _ e: String) -> String { fr ? f : e }

    // ---------- Raccourci global ----------
    /// ⌃⌥N, partout. RegisterEventHotKey ne demande aucune autorisation d'accessibilité.
    /// Si une autre app l'a déjà pris, seul le menu Fenêtre → Note rapide reste (quand Studio est au premier plan).
    func registerHotKey() {
        guard hotKey == nil else { return }
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
            DispatchQueue.main.async { QuickNote.shared.toggle() }
            return noErr
        }, 1, &spec, nil, nil)
        let id = EventHotKeyID(signature: OSType(0x5354_4E51), id: 1) // 'STNQ'
        RegisterEventHotKey(UInt32(kVK_ANSI_N), UInt32(controlKey | optionKey), id, GetApplicationEventTarget(), 0, &hotKey)
    }

    // ---------- Panneau ----------
    @objc func toggle() {
        if let p = panel, p.isVisible { hide() } else { show() }
    }

    func show() {
        let p = panel ?? build()
        panel = p
        refreshLabels()
        // Centré en haut de l'écran où se trouve la souris, comme Spotlight.
        let mouse = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main
        if let vf = screen?.visibleFrame {
            let size = p.frame.size
            p.setFrameOrigin(NSPoint(x: vf.midX - size.width / 2, y: vf.minY + vf.height * 0.68 - size.height / 2))
        }
        p.makeKeyAndOrderFront(nil)
        p.makeFirstResponder(text)
        text.selectAll(nil)
    }

    func hide() { panel?.orderOut(nil) }

    private func refreshLabels() {
        titleLabel.stringValue = L("Note rapide", "Quick note")
        placeholder.stringValue = L("Une idée, une tâche, une info…  #tag  #todo", "An idea, a task, a fact…  #tag  #todo")
        setHint(nil)
        updatePlaceholder()
    }

    private func setHint(_ message: String?) {
        hint.stringValue = message ?? L("↩ ranger · ⇧↩ à la ligne · ⌘↩ ranger et ouvrir · esc fermer",
                                        "↩ save · ⇧↩ new line · ⌘↩ save and open · esc close")
        hint.textColor = message == nil ? .tertiaryLabelColor : .systemOrange
    }

    private func updatePlaceholder() { placeholder.isHidden = !text.string.isEmpty }

    func textDidChange(_ notification: Notification) {
        updatePlaceholder()
        if hint.textColor == .systemOrange { setHint(nil) }
    }

    /// Clic ailleurs : le panneau se range, le brouillon reste pour la prochaine fois.
    func windowDidResignKey(_ notification: Notification) { if !busy { hide() } }

    fileprivate func save(open: Bool) {
        let value = text.string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, !busy, let submit else { return }
        busy = true
        submit(text.string, open) { [weak self] r in
            guard let self else { return }
            self.busy = false
            switch r {
            case "ok":
                self.text.string = ""
                self.updatePlaceholder()
                self.hide()
                if open { self.showStudio?() }
            case "locked":
                self.setHint(self.L("Studio est verrouillé : déverrouille-le, ta note t’attend ici (⌃⌥N).",
                                    "Studio is locked: unlock it, your note is waiting here (⌃⌥N)."))
                self.showStudio?()
            case "empty":
                break
            default:
                self.setHint(self.L("La note n’a pas pu être enregistrée.", "The note could not be saved."))
            }
        }
    }

    private func build() -> QuickNotePanel {
        let p = QuickNotePanel(contentRect: NSRect(x: 0, y: 0, width: 580, height: 200),
                               styleMask: [.titled, .fullSizeContentView, .nonactivatingPanel, .resizable],
                               backing: .buffered, defer: false)
        p.titleVisibility = .hidden
        p.titlebarAppearsTransparent = true
        for b in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] { p.standardWindowButton(b)?.isHidden = true }
        p.isMovableByWindowBackground = true
        p.level = .floating
        p.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        p.hidesOnDeactivate = false
        p.isReleasedWhenClosed = false
        p.minSize = NSSize(width: 380, height: 150)
        p.delegate = self
        p.onCancel = { [weak self] in self?.hide() }

        let fx = NSVisualEffectView()
        fx.material = .popover
        fx.blendingMode = .behindWindow
        fx.state = .active
        p.contentView = fx

        let bolt = NSImageView(image: NSImage(systemSymbolName: "bolt.fill", accessibilityDescription: nil) ?? NSImage())
        bolt.contentTintColor = .secondaryLabelColor
        titleLabel = label(size: 12, weight: .semibold, color: .secondaryLabelColor)

        let scroll = NSScrollView()
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        scroll.borderType = .noBorder
        text = QuickNoteTextView(frame: NSRect(x: 0, y: 0, width: 540, height: 100))
        text.owner = self
        text.delegate = self
        text.font = .systemFont(ofSize: 16)
        text.textColor = .labelColor
        text.drawsBackground = false
        text.isRichText = false
        text.allowsUndo = true
        text.isAutomaticQuoteSubstitutionEnabled = false
        text.isAutomaticDashSubstitutionEnabled = false
        text.textContainerInset = NSSize(width: 0, height: 2)
        text.isVerticallyResizable = true
        text.isHorizontallyResizable = false
        text.autoresizingMask = [.width]
        text.textContainer?.widthTracksTextView = true
        text.setAccessibilityLabel("Note")
        scroll.documentView = text

        placeholder = label(size: 16, weight: .regular, color: .placeholderTextColor)
        hint = label(size: 11, weight: .regular, color: .tertiaryLabelColor)

        for v in [bolt, titleLabel!, scroll, placeholder!, hint!] as [NSView] { v.translatesAutoresizingMaskIntoConstraints = false; fx.addSubview(v) }
        NSLayoutConstraint.activate([
            bolt.leadingAnchor.constraint(equalTo: fx.leadingAnchor, constant: 18),
            bolt.topAnchor.constraint(equalTo: fx.topAnchor, constant: 16),
            bolt.widthAnchor.constraint(equalToConstant: 12), bolt.heightAnchor.constraint(equalToConstant: 12),
            titleLabel.leadingAnchor.constraint(equalTo: bolt.trailingAnchor, constant: 6),
            titleLabel.centerYAnchor.constraint(equalTo: bolt.centerYAnchor),
            scroll.leadingAnchor.constraint(equalTo: fx.leadingAnchor, constant: 18),
            scroll.trailingAnchor.constraint(equalTo: fx.trailingAnchor, constant: -18),
            scroll.topAnchor.constraint(equalTo: bolt.bottomAnchor, constant: 12),
            scroll.bottomAnchor.constraint(equalTo: hint.topAnchor, constant: -10),
            placeholder.leadingAnchor.constraint(equalTo: scroll.leadingAnchor, constant: 5),
            placeholder.topAnchor.constraint(equalTo: scroll.topAnchor, constant: 2),
            placeholder.trailingAnchor.constraint(lessThanOrEqualTo: scroll.trailingAnchor),
            hint.leadingAnchor.constraint(equalTo: fx.leadingAnchor, constant: 18),
            hint.trailingAnchor.constraint(lessThanOrEqualTo: fx.trailingAnchor, constant: -18),
            hint.bottomAnchor.constraint(equalTo: fx.bottomAnchor, constant: -14),
        ])
        return p
    }

    private func label(size: CGFloat, weight: NSFont.Weight, color: NSColor) -> NSTextField {
        let l = NSTextField(labelWithString: "")
        l.font = .systemFont(ofSize: size, weight: weight)
        l.textColor = color
        l.lineBreakMode = .byTruncatingTail
        return l
    }
}

/// Un panneau qui prend le clavier sans activer Studio.
final class QuickNotePanel: NSPanel {
    var onCancel: (() -> Void)?
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
    override func cancelOperation(_ sender: Any?) { onCancel?() }
}

/// Champ de la note : ↩ range, ⇧↩ va à la ligne, ⌘↩ range et ouvre. Les raccourcis d'édition sont traités ici :
/// Studio n'étant pas activé, ils ne passeraient pas sûrement par la barre de menus (et ⌘W fermerait la fenêtre principale).
final class QuickNoteTextView: NSTextView {
    weak var owner: QuickNote?

    override func keyDown(with event: NSEvent) {
        let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if event.keyCode == UInt16(kVK_Return) || event.keyCode == UInt16(kVK_ANSI_KeypadEnter) {
            if mods.contains(.shift) || mods.contains(.option) { insertNewlineIgnoringFieldEditor(nil); return }
            owner?.save(open: mods.contains(.command)); return
        }
        if event.keyCode == UInt16(kVK_Escape) { window?.cancelOperation(nil); return }
        super.keyDown(with: event)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        guard mods.contains(.command), window?.firstResponder === self else { return super.performKeyEquivalent(with: event) }
        if event.keyCode == UInt16(kVK_Return) || event.keyCode == UInt16(kVK_ANSI_KeypadEnter) { owner?.save(open: true); return true }
        let shift = mods.contains(.shift)
        switch event.charactersIgnoringModifiers?.lowercased() {
        case "v": paste(nil)
        case "c": copy(nil)
        case "x": cut(nil)
        case "a": selectAll(nil)
        case "z": if shift { undoManager?.redo() } else { undoManager?.undo() }
        case "w": window?.cancelOperation(nil)
        default: return super.performKeyEquivalent(with: event)
        }
        return true
    }
}
