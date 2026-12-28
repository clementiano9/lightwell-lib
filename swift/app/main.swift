import AppKit
import Foundation

// Lightwell.app: the menu-bar app that owns the capture hotkeys, the Services item, and the daemon's life.
//   Lightwell                                        run: status item, hotkeys, daemon supervisor
//   Lightwell --headless-supervisor                  run without the status item, the login item or any TCC call (tests, sandboxes)
//   Lightwell --self-test                            register the region chord, print the status, exit
//   Lightwell --simulate capture-region --file <png> [--no-ui] [--daemon-state running|down|paused]
//   Lightwell --simulate capture-clipboard --text <text> [--no-ui] [--daemon-state ...]
//   Lightwell --simulate capture-files --file <path> [--file ...] [--via drop|finder] [--no-ui]
//       every simulation takes [--front-app <name>]; without it no source is recorded, so a run never depends on what is in front
//   Lightwell --unregister-login-item                remove the login item and exit
//   Lightwell --guards                               print what the SC7 guards allow for this environment
//   Lightwell --menu-items <state>                   print the menu copy for a state and exit
//   Lightwell --setup-dump [--setup-fixture <file>]  print the checklist rows as JSON and exit (no window; also --setup-press, --setup-qr-out)
//   Lightwell --setup-route <url> | --setup-first-launch   print how the checklist would open and exit
//   Lightwell --setup-fixture <file>                 run mode: the checklist reads the fixture and calls no TCC or login item API

setbuf(stdout, nil)
let env = appEnv
let argv = Array(CommandLine.arguments.dropFirst())

func value(of flag: String) -> String? {
    guard let i = argv.firstIndex(of: flag), i + 1 < argv.count else { return nil }
    return argv[i + 1]
}

func printJSON(_ obj: [String: Any]) {
    if let d = try? JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys]) { print(String(decoding: d, as: UTF8.self)) }
}

func hasWindowServer() -> Bool { CGSessionCopyCurrentDictionary() != nil }

func pumpMainLoop(seconds: TimeInterval) {
    let until = Date().addingTimeInterval(seconds)
    while Date() < until { RunLoop.main.run(mode: .default, before: min(until, Date().addingTimeInterval(0.05))) }
}

let cfg = AppConfig.load(env)
let regionChord = parseChord(cfg.regionChord) ?? parseChord("ctrl+cmd+k")!

if argv.contains("--self-test") {
    let status = HotkeyCenter.shared.register(regionChord, id: 1) {}
    print("hotkey \(regionChord.text) registered status=\(status)")
    HotkeyCenter.shared.unregisterAll()
    exit(status == 0 ? 0 : 1)
}

if argv.contains("--guards") {
    let sandbox = isSandboxRun(env)
    printJSON(["sandbox": sandbox, "login_item": sandbox ? "skipped" : "allowed", "screen_access_request": sandbox ? "skipped" : "allowed"])
    exit(0)
}

if let state = value(of: "--menu-items") {
    let supervisorState = Supervisor.State(rawValue: state)
    let icon: IconState = state == "attention" ? .attention : MenuCopy.iconState(supervisorState ?? .running, health: nil)
    printJSON(["status": MenuCopy.statusLine(supervisorState ?? .running, icon: icon), "icon": icon.rawValue, "items": MenuCopy.titles(paused: state == "paused")])
    exit(0)
}

runSetupFlag(argv, env)

if argv.contains("--unregister-login-item") {
    print(LoginItem.unregister(env))
    exit(0)
}

if let what = value(of: "--simulate") {
    let wantUI = !argv.contains("--no-ui") && env["LIGHTWELL_APP_NO_UI"] != "1" && hasWindowServer()
    if wantUI {
        NSApplication.shared.setActivationPolicy(.accessory)
        NSApplication.shared.finishLaunching()
    }
    switch value(of: "--daemon-state") {
    case "running": daemonRunning = true
    case "down", "paused": daemonRunning = false
    default: break
    }
    let t0 = Date()
    let files = argv.indices.filter { argv[$0] == "--file" && $0 + 1 < argv.count }.map { URL(fileURLWithPath: argv[$0 + 1]) }
    let via = what == "capture-files" ? value(of: "--via") ?? "drop" : "hotkey"
    let front = value(of: "--front-app")
    let source = sourceMoment(app: front, bundleID: nil, files: what == "capture-files" ? files : [], env)
    let keeping: Keeping
    var shown: [URL] = []
    switch what {
    case "capture-region", "capture-files":
        guard !files.isEmpty else { FileHandle.standardError.write(Data("--simulate \(what) needs --file <path>\n".utf8)); exit(2) }
        shown = files
        keeping = Keeping { keepFiles(files, simulate: true, via: via, source: source, env) }
    case "capture-clipboard":
        guard let text = value(of: "--text") else { FileHandle.standardError.write(Data("--simulate capture-clipboard needs --text <text>\n".utf8)); exit(2) }
        keeping = Keeping { keepText(text, source: source, env) }
    default:
        FileHandle.standardError.write(Data("unknown simulation \(what)\n".utf8)); exit(2)
    }
    let tile = Confirmation(since: t0, via: via, files: shown, ui: wantUI)
    let result = keeping.wait()
    let keptMs = tile.settle(result)
    printJSON(["kept": result.kept, "mark": result.label, "note": result.note as Any? ?? NSNull(), "mark_ms": tile.markMs, "kept_ms": keptMs as Any? ?? NSNull(), "add_ms": result.addMs,
               "uid": result.uid as Any? ?? NSNull(), "id": result.id as Any? ?? NSNull(), "duplicate": result.duplicate, "queued": result.queued, "ui": wantUI, "via": via])
    if wantUI { pumpMainLoop(seconds: 2.2) }
    exit(result.kept ? 0 : 1)
}

// Run mode. One copy per state folder: "Quit & Reopen" after a permission change and a second launch both land here,
// and the copy that comes second leaves quietly.
if !claimSingleInstance(env) {
    FileHandle.standardError.write(Data("lightwell: another copy is running; this one exits\n".utf8))
    exit(0)
}
let headless = argv.contains("--headless-supervisor")
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
var busy = false

// The tile goes up first; the keep runs off the main thread and settles it.
func keepWithTile(_ files: [URL], _ run: @escaping () -> KeepResult) {
    let t0 = Date()
    let keeping = Keeping(run)
    let tile = Confirmation(since: t0, via: "hotkey", files: files, ui: true)
    keeping.then { tile.settle($0) }
}

func captureFailed(_ label: String, _ detail: String?, why: String) {
    appendEvent(env, "capture_blocked", ["via": "hotkey", "why": String(why.prefix(120))])
    showFailure(label, detail: detail)
}

// Headless runs register no global hotkeys, so a test never takes a chord from the owner.
if !headless {
    let regionStatus = HotkeyCenter.shared.register(regionChord, id: 1) {
        if busy { return }
        busy = true
        // Read before the region picker is up.
        let front = frontApp()
        let source = sourceMoment(app: front.name, bundleID: front.bundleID, env)
        DispatchQueue.global(qos: .userInitiated).async {
            let outcome = captureRegion(env)
            DispatchQueue.main.async {
                busy = false
                switch outcome {
                case .cancelled: break
                case .busy(let why): captureFailed("another screenshot is open", "finish or cancel it, then try again", why: why)
                case .blocked(let why): captureFailed("screen capture is blocked", "allow Lightwell in Screen Recording", why: why)
                case .file(let url): keepWithTile([url]) { keepFiles([url], simulate: false, via: "hotkey", source: source, env) }
                }
            }
        }
    }
    logLine("hotkey \(regionChord.text) status=\(regionStatus)")

    if let c = cfg.clipboardChord, let chord = parseChord(c) {
        let status = HotkeyCenter.shared.register(chord, id: 2) {
            let front = frontApp()
            let source = sourceMoment(app: front.name, bundleID: front.bundleID, env)
            switch clipboardItem() {
            case .picture(let url): keepWithTile([url]) { keepFiles([url], simulate: false, via: "hotkey", source: source, env) }
            case .text(let text): keepWithTile([]) { keepText(text, source: source, env) }
            case nil: showFailure("nothing to keep on the clipboard")
            }
        }
        logLine("clipboard hotkey \(chord.text) status=\(status)")
    }
}

let supervisor = Supervisor(env)
let appDelegate = AppDelegate(supervisor: supervisor, env: env)

signal(SIGTERM, SIG_IGN)
let termSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
termSource.setEventHandler {
    supervisor.shutdown()
    exit(0)
}
termSource.resume()

if headless {
    logLine("headless supervisor ready")
    DispatchQueue.main.async { supervisor.start() }
} else {
    app.delegate = appDelegate
}
app.run()
