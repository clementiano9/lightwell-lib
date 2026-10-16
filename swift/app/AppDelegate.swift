import AppKit

enum IconState: String {
    case running, paused, attention
}

enum MenuCopy {
    static func iconState(_ s: Supervisor.State, failures: Int = 0, health: DaemonHealth?) -> IconState {
        switch s {
        case .paused: return .paused
        case .conflict, .missingBinary: return .attention
        case .idle, .starting: return .running
        case .backoff: return failures >= 3 ? .attention : .running
        case .running:
            if health?.paused == true { return .paused }
            return health?.needsAttention == true ? .attention : .running
        }
    }

    static func statusLine(_ s: Supervisor.State, icon: IconState) -> String {
        switch s {
        case .conflict: return "Another Lightwell is running"
        case .paused: return "Paused"
        case .idle, .starting: return "Starting"
        default: return icon == .attention ? "Needs attention" : (icon == .paused ? "Paused" : "Running")
        }
    }

    static func titles(paused: Bool) -> [String] {
        ["Open Lightwell", paused ? "Resume" : "Pause", "Setup", "Uninstall Lightwell", "Quit"]
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let supervisor: Supervisor
    private let env: [String: String]
    private var item: NSStatusItem!
    private var drop: DropView!
    private var statusLine = NSMenuItem()
    private var pauseItem = NSMenuItem()
    private var health: DaemonHealth?
    private let services = ServicesProvider()

    init(supervisor: Supervisor, env: [String: String]) {
        self.supervisor = supervisor
        self.env = env
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.menu = buildMenu()
        if let button = item.button {
            drop = DropView(frame: button.bounds)
            drop.autoresizingMask = [.width, .height]
            drop.onClick = { [weak self] in self?.item.button?.performClick(nil) }
            button.addSubview(drop)
        }
        NSApp.servicesProvider = services
        NSUpdateDynamicServices()

        supervisor.onChange = { [weak self] _ in self?.refresh() }
        supervisor.start()
        refresh()
        let poll = Timer(timeInterval: 5, repeats: true) { [weak self] _ in self?.pollHealth() }
        RunLoop.main.add(poll, forMode: .common)
        pollHealth()

        let argv = Array(CommandLine.arguments.dropFirst())
        if isSetupTestRun(env, argv) {
            if argv.contains("--setup-fixture") { openSetup() }
        } else {
            LoginItem.registerByDefault(env)
            if SetupFirstLaunch.consume(env) { openSetup() }
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        if urls.contains(where: SetupRoute.isSetup) { openSetup() }
    }

    func applicationWillTerminate(_ notification: Notification) {
        supervisor.shutdown()
    }

    // A second launch from Finder or the Dock reaches this running copy and opens the Table.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openLightwell()
        return false
    }

    private func buildMenu() -> NSMenu {
        let menu = NSMenu()
        statusLine.isEnabled = false
        menu.addItem(statusLine)
        menu.addItem(.separator())
        let titles = MenuCopy.titles(paused: false)
        let open = NSMenuItem(title: titles[0], action: #selector(openTable), keyEquivalent: "")
        pauseItem = NSMenuItem(title: titles[1], action: #selector(togglePause), keyEquivalent: "")
        let setup = NSMenuItem(title: titles[2], action: #selector(openSetup), keyEquivalent: "")
        let uninstall = NSMenuItem(title: titles[3], action: #selector(uninstall), keyEquivalent: "")
        let quit = NSMenuItem(title: titles[4], action: #selector(quit), keyEquivalent: "q")
        for i in [open, pauseItem, setup] { menu.addItem(i) }
        menu.addItem(.separator())
        menu.addItem(uninstall)
        menu.addItem(quit)
        for i in menu.items where i.action != nil { i.target = self }
        return menu
    }

    private func pollHealth() {
        fetchHealth(env) { [weak self] h in
            DispatchQueue.main.async {
                self?.health = h
                self?.refresh()
            }
        }
    }

    private func refresh() {
        let icon = MenuCopy.iconState(supervisor.state, failures: supervisor.failures, health: supervisor.state == .running ? health : nil)
        statusLine.title = MenuCopy.statusLine(supervisor.state, icon: icon)
        let paused = supervisor.isPaused
        pauseItem.title = MenuCopy.titles(paused: paused)[1]
        let symbol: String
        switch icon {
        case .running: symbol = "sun.max"
        case .paused: symbol = "pause.circle"
        case .attention: symbol = "exclamationmark.circle"
        }
        let image = NSImage(systemSymbolName: symbol, accessibilityDescription: "Lightwell: \(statusLine.title)")
        image?.isTemplate = true
        item.button?.image = image
        item.button?.toolTip = "Lightwell: \(statusLine.title)"
    }

    @objc private func openTable() { openLightwell() }

    @objc private func openSetup() {
        if SetupWindowController.shared == nil { SetupWindowController.shared = SetupWindowController.make(env: env, argv: Array(CommandLine.arguments.dropFirst())) }
        SetupWindowController.shared?.show()
    }

    @objc private func togglePause() {
        if supervisor.isPaused { supervisor.resume() } else { supervisor.pause() }
        refresh()
    }

    @objc private func quit() { NSApp.terminate(nil) }

    @objc private func uninstall() {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "Uninstall Lightwell?"
        alert.informativeText = "This removes the hooks and shortcuts Lightwell added to your tools and stops it from opening at login. Your library is not deleted."
        alert.addButton(withTitle: "Uninstall")
        alert.addButton(withTitle: "Cancel")
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let r = runTaste(["uninstall", "everything", "--apply"], appEnv)
            DispatchQueue.main.async {
                guard r.exit == 0 else {
                    showFailure("Uninstall did not finish", detail: firstLine(r.stderr))
                    return
                }
                if let env = self?.env { logLine(LoginItem.unregister(env)) }
                NSApp.terminate(nil)
            }
        }
    }
}
