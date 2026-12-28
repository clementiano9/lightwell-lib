import AppKit

// The confirmation mark (DR-08): a small glass tile at the bottom right, drawn by the client, never by the daemon.
// A non-activating panel, so it never takes focus from what the owner was doing. It is drawn as "keeping" the moment
// something is handed over, then settles in place. A kept mark
// stays 6 s, long enough to decide on a line, and as long as the pointer is on it; the failure mark stays until it is clicked.

private let paper = NSColor(srgbRed: 0xF8 / 255, green: 0xF0 / 255, blue: 0xEB / 255, alpha: 1)
private let rule = NSColor(srgbRed: 0xDB / 255, green: 0xCD / 255, blue: 0xC4 / 255, alpha: 1)
private let ink = NSColor(srgbRed: 0x2C / 255, green: 0x26 / 255, blue: 0x24 / 255, alpha: 1)
private let latent = NSColor(srgbRed: 0xD1 / 255, green: 0xC5 / 255, blue: 0xBD / 255, alpha: 1)
private let pencil = NSColor(srgbRed: 0x4A / 255, green: 0x5A / 255, blue: 0x6A / 255, alpha: 1)
private let failedInk = NSColor(srgbRed: 0xD0 / 255, green: 0x86 / 255, blue: 0x73 / 255, alpha: 1)
private let darkGlass = NSColor(srgbRed: 0x2A / 255, green: 0x25 / 255, blue: 0x21 / 255, alpha: 1)

final class MarkPanel: NSPanel {
    private static var shown: MarkPanel?
    private static let width: CGFloat = 288
    private static let hold: TimeInterval = 6
    // Keeps whose tile was replaced before it could say so; the tile on screen answers for them.
    private static var unsaid = 0
    private var onAddLine: (() -> Void)?
    private var thumb: NSImage?
    private var state = State.pending
    private var said = 0
    private var fade = 0
    private enum State { case pending, kept, failed }
    private var thumbView: NSImageView?

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    // Builds and shows a finished mark. Returns once the panel is on screen.
    static func show(label: String, detail: String? = nil, thumb: NSImage? = nil, ok: Bool, onAddLine: (() -> Void)? = nil) {
        let p = present(thumb: thumb)
        p.fill(label: label, detail: detail, ok: ok, onAddLine: onAddLine, pending: false)
        p.appear()
        p.finish(label: label, ok: ok)
    }

    static func pending(thumb: NSImage?, note: String?) -> MarkPanel {
        let p = present(thumb: thumb)
        p.fill(label: "keeping", detail: note, ok: true, onAddLine: nil, pending: true)
        p.appear()
        return p
    }

    // A failure is always shown. A success whose tile a newer keep has replaced is counted on that newer tile.
    func settle(label: String, detail: String?, ok: Bool, count: Int = 1, onAddLine: (() -> Void)?) {
        if MarkPanel.shown !== self {
            if !ok { MarkPanel.show(label: label, detail: detail, thumb: thumb, ok: false); return }
            MarkPanel.unsaid += count
            if let p = MarkPanel.shown {
                if p.state == .kept { p.sayKept(label: label, detail: nil, count: 0) }
            } else {
                MarkPanel.sayUnsaid(thumb: thumb)
            }
            return
        }
        self.onAddLine = onAddLine
        if ok { sayKept(label: label, detail: detail, count: count); return }
        fill(label: label, detail: detail, ok: false, onAddLine: nil, pending: false)
        finish(label: label, ok: false)
    }

    private func sayKept(label: String, detail: String?, count: Int) {
        let others = MarkPanel.unsaid
        MarkPanel.unsaid = 0
        said += count + others
        let text = others > 0 && said > 1 ? "\(said) kept" : label
        fill(label: text, detail: others > 0 ? nil : detail, ok: true, onAddLine: onAddLine, pending: false)
        finish(label: text, ok: true)
    }

    private static func sayUnsaid(thumb: NSImage?) {
        let p = present(thumb: thumb)
        p.fill(label: "keeping", detail: nil, ok: true, onAddLine: nil, pending: true)
        p.appear()
        p.sayKept(label: keptLabel, detail: nil, count: 0)
    }

    func setThumb(_ image: NSImage) {
        thumb = image
        thumbView?.image = image
    }

    private static func present(thumb: NSImage?) -> MarkPanel {
        shown?.close()
        let p = MarkPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        shown = p
        p.thumb = thumb
        p.isFloatingPanel = true
        p.level = .statusBar
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        p.hasShadow = false
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hidesOnDeactivate = false
        return p
    }

    private func fill(label: String, detail: String?, ok: Bool, onAddLine: (() -> Void)?, pending: Bool) {
        self.onAddLine = onAddLine
        state = pending ? .pending : ok ? .kept : .failed
        let width = MarkPanel.width
        let tile = NSView(frame: NSRect(x: 0, y: 0, width: width, height: 52))
        tile.wantsLayer = true
        tile.layer?.cornerRadius = 4
        tile.layer?.borderWidth = 1
        tile.layer?.backgroundColor = (ok ? paper : darkGlass).cgColor
        tile.layer?.borderColor = (ok ? rule : NSColor(srgbRed: 0x3B / 255, green: 0x34 / 255, blue: 0x2E / 255, alpha: 1)).cgColor

        let frameView = NSView(frame: NSRect(x: 8, y: 8, width: 36, height: 36))
        frameView.wantsLayer = true
        frameView.layer?.cornerRadius = 2
        frameView.layer?.backgroundColor = (ok ? latent : NSColor(srgbRed: 0x4A / 255, green: 0x42 / 255, blue: 0x3B / 255, alpha: 1)).cgColor
        frameView.layer?.masksToBounds = true
        let iv = NSImageView(frame: frameView.bounds)
        iv.image = thumb
        iv.imageScaling = .scaleProportionallyUpOrDown
        frameView.addSubview(iv)
        thumbView = iv
        tile.addSubview(frameView)

        func text(_ s: String, size: CGFloat, weight: NSFont.Weight, color: NSColor, italic: Bool = false) -> NSTextField {
            let f = NSTextField(labelWithString: s)
            var font = NSFont.systemFont(ofSize: size, weight: weight)
            if italic, let serif = NSFont(name: "Georgia-Italic", size: size) { font = serif }
            f.font = font
            f.textColor = color
            f.lineBreakMode = .byTruncatingTail
            f.maximumNumberOfLines = 2
            f.preferredMaxLayoutWidth = width - 64
            return f
        }
        let main = text(label, size: 12, weight: .medium, color: ok ? ink : failedInk)
        main.setAccessibilityLabel(label)
        main.frame = NSRect(x: 54, y: onAddLine != nil || detail != nil ? 26 : 18, width: width - 64, height: 16)
        tile.addSubview(main)

        if ok, onAddLine != nil {
            let b = ClickLabel(labelWithString: "add a line")
            b.font = NSFont(name: "Georgia-Italic", size: 12) ?? NSFont.systemFont(ofSize: 12)
            b.textColor = pencil
            b.frame = NSRect(x: 54, y: 9, width: 120, height: 16)
            b.onClick = { [weak self] in self?.onAddLine?() }
            b.setAccessibilityRole(.button)
            b.setAccessibilityLabel("add a line")
            tile.addSubview(b)
        } else if let d = detail, !d.isEmpty {
            let sub = text(d, size: 11, weight: .regular, color: ok ? pencil : NSColor(srgbRed: 0xB9 / 255, green: 0xAE / 255, blue: 0x9F / 255, alpha: 1))
            sub.frame = NSRect(x: 54, y: 8, width: width - 64, height: 16)
            tile.addSubview(sub)
        }
        if !ok {
            let footRule = NSView(frame: NSRect(x: 0, y: 0, width: width, height: 2))
            footRule.wantsLayer = true
            footRule.layer?.backgroundColor = failedInk.cgColor
            tile.addSubview(footRule)
        }
        // A tile that is still keeping can be clicked away too, in case `taste` never answers.
        if !ok || pending {
            let click = ClickView(frame: tile.bounds)
            click.onClick = { [weak self] in self?.dismiss() }
            tile.addSubview(click)
        }
        contentView = tile
        setAccessibilityLabel(label)
    }

    private func appear() {
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let target = NSRect(x: screen.maxX - MarkPanel.width - 16, y: screen.minY + 16, width: MarkPanel.width, height: 52)
        let reduce = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        setFrame(reduce ? target : target.offsetBy(dx: 0, dy: -6), display: false)
        alphaValue = reduce ? 1 : 0
        orderFrontRegardless()
        if !reduce {
            NSAnimationContext.runAnimationGroup { ctx in
                ctx.duration = 0.16
                animator().alphaValue = 1
                animator().setFrame(target, display: true)
            }
        }
    }

    private func finish(label: String, ok: Bool) {
        NSAccessibility.post(element: self, notification: .announcementRequested, userInfo: [.announcement: ok ? "Kept" : "Not kept, retrying", .priority: NSAccessibilityPriorityLevel.high.rawValue])
        if ok { scheduleFade(after: MarkPanel.hold, reduce: NSWorkspace.shared.accessibilityDisplayShouldReduceMotion) }
    }

    // A tile that says something new starts its time again, so an earlier timer does nothing.
    private func scheduleFade(after seconds: TimeInterval, reduce: Bool) {
        fade += 1
        let turn = fade
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in
            guard let self = self, self.isVisible, self.fade == turn else { return }
            if self.mouseInside() { self.scheduleFade(after: 1.6, reduce: reduce); return }
            NSAnimationContext.runAnimationGroup({ ctx in
                ctx.duration = reduce ? 0.12 : 0.4
                self.animator().alphaValue = 0
            }, completionHandler: {
                if self.fade == turn { self.dismiss() } else { self.alphaValue = 1 }
            })
        }
    }

    private func mouseInside() -> Bool { frame.contains(NSEvent.mouseLocation) }

    func dismiss() {
        close()
        guard MarkPanel.shown === self else { return }
        MarkPanel.shown = nil
        if state == .failed, MarkPanel.unsaid > 0 { MarkPanel.sayUnsaid(thumb: nil) }
    }
}

final class ClickLabel: NSTextField {
    var onClick: (() -> Void)?
    override func mouseDown(with event: NSEvent) { onClick?() }
    override func resetCursorRects() { addCursorRect(bounds, cursor: .pointingHand) }
    override var acceptsFirstResponder: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

final class ClickView: NSView {
    var onClick: (() -> Void)?
    override func mouseDown(with event: NSEvent) { onClick?() }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}
