import AppKit

// The first-run checklist. One row per item from `taste setup status --json`, a live state (symbol plus word) and one or two buttons.
// It refreshes when the window becomes key and every few seconds while it is open.
final class SetupWindowController: NSObject, NSWindowDelegate, NSTextFieldDelegate {
    static var shared: SetupWindowController?

    static func make(env: [String: String], argv: [String]) -> SetupWindowController {
        SetupWindowController(backend: SetupBackend.make(env: env, argv: argv))
    }

    private static let contentWidth: CGFloat = 480
    private let backend: SetupBackend
    private var window: NSWindow?
    private let list = FlippedStack()
    private var snapshot: SetupSnapshot?
    private var models: [RowModel] = []
    private var shownError: String?
    private var busy = Set<String>()
    private var messages: [String: String] = [:]
    private var drafts: [String: String] = [:]
    private var fetching = false
    private var timer: Timer?

    init(backend: SetupBackend) {
        self.backend = backend
    }

    func show() {
        if window == nil { buildWindow() }
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
        startTimer()
        refresh()
    }

    // MARK: window

    private func buildWindow() {
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: Self.contentWidth + 48, height: 640), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        w.title = "Lightwell setup"
        w.isReleasedWhenClosed = false
        w.minSize = NSSize(width: Self.contentWidth + 48, height: 360)
        w.delegate = self
        w.center()

        list.orientation = .vertical
        list.alignment = .leading
        list.spacing = 0
        list.edgeInsets = NSEdgeInsets(top: 20, left: 24, bottom: 20, right: 24)
        list.translatesAutoresizingMaskIntoConstraints = false

        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.drawsBackground = false
        scroll.documentView = list
        w.contentView = scroll
        let clip = scroll.contentView
        NSLayoutConstraint.activate([
            list.leadingAnchor.constraint(equalTo: clip.leadingAnchor),
            list.trailingAnchor.constraint(equalTo: clip.trailingAnchor),
            list.topAnchor.constraint(equalTo: clip.topAnchor),
        ])
        window = w
        NotificationCenter.default.addObserver(self, selector: #selector(windowBecameKey), name: NSWindow.didBecomeKeyNotification, object: w)
    }

    @objc private func windowBecameKey() { refresh() }

    func windowWillClose(_ notification: Notification) {
        timer?.invalidate()
        timer = nil
    }

    private func startTimer() {
        guard timer == nil else { return }
        let t = Timer(timeInterval: 3, repeats: true) { [weak self] _ in
            guard let self = self, self.window?.isVisible == true else { return }
            self.refresh()
        }
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    // MARK: data

    private func refresh() {
        guard !fetching else { return }
        fetching = true
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            let result = self.backend.fetch()
            DispatchQueue.main.async {
                self.fetching = false
                switch result {
                case .success(let snap):
                    self.snapshot = snap
                    self.shownError = nil
                case .failure(let e):
                    self.shownError = e.message
                }
                self.render()
            }
        }
    }

    private func render() {
        let next = snapshot.map { SetupModel.models($0, busy: busy, messages: messages) } ?? []
        // An unchanged answer leaves the views alone, so a poll never steals a click.
        if next == models, shownError == nil, !list.arrangedSubviews.isEmpty { return }
        models = next
        list.arrangedSubviews.forEach { list.removeArrangedSubview($0); $0.removeFromSuperview() }
        add(header(summary: SetupModel.summary(next)))
        if let err = shownError { add(wrapping(text: "Setup status did not load. \(err)", font: .systemFont(ofSize: 12), color: .secondaryLabelColor)) }
        for (i, m) in next.enumerated() {
            if i > 0 { add(separator()) }
            add(rowView(m))
        }
    }

    private func add(_ v: NSView) {
        list.addArrangedSubview(v)
        v.widthAnchor.constraint(equalToConstant: Self.contentWidth).isActive = true
    }

    // MARK: views

    private func header(summary: String) -> NSView {
        let title = NSTextField(labelWithString: "Set up Lightwell")
        title.font = .systemFont(ofSize: 20, weight: .semibold)
        let sub = NSTextField(labelWithString: snapshot == nil ? "Checking" : summary)
        sub.font = .systemFont(ofSize: 13)
        sub.textColor = .secondaryLabelColor
        let stack = NSStackView(views: [title, sub])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 2
        stack.edgeInsets = NSEdgeInsets(top: 0, left: 0, bottom: 14, right: 0)
        return stack
    }

    private func separator() -> NSView {
        let box = NSBox()
        box.boxType = .separator
        return box
    }

    private func wrapping(text: String, font: NSFont, color: NSColor) -> NSTextField {
        let f = NSTextField(wrappingLabelWithString: text)
        f.font = font
        f.textColor = color
        f.preferredMaxLayoutWidth = Self.contentWidth
        f.isSelectable = true
        return f
    }

    private func stateView(_ m: RowModel) -> NSView {
        let symbol: String
        let color: NSColor
        switch m.state {
        case .ok: (symbol, color) = ("checkmark.circle.fill", .systemGreen)
        case .todo: (symbol, color) = ("circle", .systemBlue)
        case .warn: (symbol, color) = ("exclamationmark.triangle.fill", .systemOrange)
        case .unavailable: (symbol, color) = ("minus.circle", .secondaryLabelColor)
        case .unknown: (symbol, color) = ("questionmark.circle", .secondaryLabelColor)
        }
        let icon = NSImageView(image: NSImage(systemSymbolName: symbol, accessibilityDescription: nil) ?? NSImage())
        icon.contentTintColor = color
        let word = NSTextField(labelWithString: m.stateWord)
        word.font = .systemFont(ofSize: 12)
        word.textColor = .secondaryLabelColor
        let stack = NSStackView(views: [icon, word])
        stack.spacing = 4
        stack.setAccessibilityLabel("\(m.label): \(m.stateWord)")
        return stack
    }

    private func rowView(_ m: RowModel) -> NSView {
        let name = NSTextField(labelWithString: m.label)
        name.font = .systemFont(ofSize: 14, weight: .semibold)
        let spacer = NSView()
        spacer.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let top = NSStackView(views: [name, spacer, stateView(m)])
        top.orientation = .horizontal
        top.distribution = .fill

        var views: [NSView] = [top, wrapping(text: m.detail, font: .systemFont(ofSize: 12), color: .secondaryLabelColor)]
        for n in m.notes { views.append(wrapping(text: n, font: .systemFont(ofSize: 12), color: .secondaryLabelColor)) }
        if let url = m.qrURL, let cg = QRCode.image(for: url) {
            let iv = NSImageView(image: NSImage(cgImage: cg, size: NSSize(width: 150, height: 150)))
            iv.imageScaling = .scaleProportionallyUpOrDown
            iv.setAccessibilityLabel("QR code for the Lightwell Shortcut")
            iv.widthAnchor.constraint(equalToConstant: 150).isActive = true
            iv.heightAnchor.constraint(equalToConstant: 150).isActive = true
            views.append(iv)
        }
        if let spec = m.field {
            let input = NSTextField(string: drafts[spec.id] ?? spec.value)
            input.placeholderString = spec.placeholder
            input.identifier = NSUserInterfaceItemIdentifier(spec.id)
            input.delegate = self
            input.font = .systemFont(ofSize: 12)
            input.setAccessibilityLabel(spec.placeholder)
            input.widthAnchor.constraint(equalToConstant: 360).isActive = true
            views.append(input)
        }
        if !m.buttons.isEmpty {
            let buttons = m.buttons.map { spec -> NSButton in
                let b = ActionButton(title: spec.title, target: self, action: #selector(pressed(_:)))
                b.spec = spec
                b.rowID = m.id
                b.bezelStyle = .rounded
                b.isEnabled = spec.enabled
                return b
            }
            let bar = NSStackView(views: buttons)
            bar.spacing = 8
            views.append(bar)
        }
        if m.busy { views.append(wrapping(text: "Working", font: .systemFont(ofSize: 12), color: .secondaryLabelColor)) }
        if let msg = m.message { views.append(wrapping(text: msg, font: .systemFont(ofSize: 12), color: .labelColor)) }

        let stack = NSStackView(views: views)
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 6
        stack.edgeInsets = NSEdgeInsets(top: 12, left: 0, bottom: 12, right: 0)
        top.widthAnchor.constraint(equalToConstant: Self.contentWidth).isActive = true
        return stack
    }

    // MARK: actions

    func controlTextDidChange(_ obj: Notification) {
        guard let f = obj.object as? NSTextField, let id = f.identifier?.rawValue else { return }
        drafts[id] = f.stringValue
    }

    @objc private func pressed(_ sender: ActionButton) {
        guard let spec = sender.spec, let row = sender.rowID else { return }
        switch spec.action {
        case .cli(let args): runCLI(row: row, args: args, plainError: args.starts(with: ["setup", "shortcut-url"]))
        case .saveShortcut:
            let link = (drafts["phone_inbox.shortcut_url"] ?? models.first { $0.id == row }?.field?.value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !link.isEmpty else {
                messages[row] = "Paste the link first."
                return render()
            }
            guard let args = SetupModel.shortcutSaveArgs(link) else {
                messages[row] = ActionPolicy.refusal
                return render()
            }
            runCLI(row: row, args: args, plainError: true)
        case .consent(let tool): presentConsent(row: row, tool: tool)
        default:
            if let note = spec.action.performNow(backend) { messages[row] = note } else { messages[row] = nil }
            render()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in self?.refresh() }
        }
    }

    private func runCLI(row: String, args: [String], plainError: Bool = false) {
        busy.insert(row)
        messages[row] = nil
        render()
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            let result = self.backend.run(args)
            DispatchQueue.main.async {
                self.busy.remove(row)
                switch result {
                case .failure(let e): self.messages[row] = plainError ? e.message : "This did not finish. \(e.message)"
                case .success: if plainError { self.drafts = self.drafts.filter { $0.key != "phone_inbox.shortcut_url" } }
                }
                self.render()
                self.refresh()
            }
        }
    }

    private func presentConsent(row: String, tool: String) {
        let label = models.first { $0.id == row }?.label ?? tool
        busy.insert(row)
        messages[row] = nil
        render()
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            let preview = self.backend.dryRun(tool)
            DispatchQueue.main.async {
                self.busy.remove(row)
                switch preview {
                case .failure(let e):
                    self.messages[row] = "The preview did not load. \(e.message)"
                    self.render()
                case .success(let files) where files.isEmpty:
                    self.messages[row] = "There is nothing to change."
                    self.render()
                case .success(let files):
                    self.render()
                    self.showConsent(row: row, tool: tool, label: label, files: files)
                }
            }
        }
    }

    private func showConsent(row: String, tool: String, label: String, files: [DryRunFile]) {
        let alert = NSAlert()
        alert.messageText = "Connect \(label)?"
        alert.informativeText = "Lightwell will change \(files.count == 1 ? "this file" : "these \(files.count) files"). Nothing is written until you choose Connect."
        alert.accessoryView = Self.diffView(files)
        alert.addButton(withTitle: "Connect")
        alert.addButton(withTitle: "Cancel")
        let go: (NSApplication.ModalResponse) -> Void = { [weak self] r in
            if r == .alertFirstButtonReturn { self?.runCLI(row: row, args: ["install", tool]) }
        }
        if let w = window { alert.beginSheetModal(for: w, completionHandler: go) } else { go(alert.runModal()) }
    }

    static func diffView(_ files: [DryRunFile]) -> NSView {
        let text = NSMutableAttributedString()
        let mono = NSFont.monospacedSystemFont(ofSize: 11, weight: .regular)
        for f in files {
            text.append(NSAttributedString(string: f.path + "\n", attributes: [.font: NSFont.monospacedSystemFont(ofSize: 11, weight: .semibold), .foregroundColor: NSColor.labelColor]))
            for line in f.diff.split(separator: "\n", omittingEmptySubsequences: false) {
                let color: NSColor = line.hasPrefix("+") ? .systemGreen : (line.hasPrefix("-") ? .systemRed : .secondaryLabelColor)
                text.append(NSAttributedString(string: line + "\n", attributes: [.font: mono, .foregroundColor: color]))
            }
            text.append(NSAttributedString(string: "\n"))
        }
        let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 520, height: 280))
        scroll.hasVerticalScroller = true
        scroll.borderType = .bezelBorder
        let tv = NSTextView(frame: scroll.bounds)
        tv.isEditable = false
        tv.textStorage?.setAttributedString(text)
        tv.autoresizingMask = [.width]
        tv.isVerticallyResizable = true
        tv.textContainerInset = NSSize(width: 6, height: 6)
        scroll.documentView = tv
        return scroll
    }
}

private final class FlippedStack: NSStackView {
    override var isFlipped: Bool { true }
}

private final class ActionButton: NSButton {
    var spec: ButtonSpec?
    var rowID: String?
}

extension ActionButton {
    convenience init(title: String, target: AnyObject, action: Selector) {
        self.init(frame: .zero)
        self.title = title
        self.target = target
        self.action = action
    }
}

// MARK: entry points

enum SetupRoute {
    // lightwell://setup opens the checklist.
    static func isSetup(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "lightwell" else { return false }
        return (url.host ?? "").lowercased() == "setup" || url.path.lowercased() == "/setup"
    }
}

enum SetupFirstLaunch {
    static func marker(_ env: [String: String]) -> URL { stateDir(env).appendingPathComponent("setup-window-shown") }

    // True once per state folder: the first call writes the marker.
    static func consume(_ env: [String: String]) -> Bool {
        let file = marker(env)
        if FileManager.default.fileExists(atPath: file.path) { return false }
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: file.path, contents: Data("1\n".utf8))
        return true
    }
}
