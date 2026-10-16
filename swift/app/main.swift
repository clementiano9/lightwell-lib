import AppKit
import Foundation

// Lightwell.app: the menu-bar app that owns the capture hotkeys, the Services item, and the daemon's life.
//   Lightwell                                        run: status item, hotkeys, daemon supervisor
//   Lightwell --headless-supervisor                  run without the status item, the login item or any TCC call (tests, sandboxes)
//   Lightwell --self-test                            register the region chord, print the status, exit
//   Lightwell --simulate capture-region --file <png> [--no-ui] [--daemon-state running|down|paused]
//   Lightwell --simulate capture-clipboard --text <text> [--no-ui] [--daemon-state ...]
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
    var result: KeepResult
    switch what {
    case "capture-region":
        guard let file = value(of: "--file") else { FileHandle.standardError.write(Data("--simulate capture-region needs --file <png>\n".utf8)); exit(2) }
        result = keepFile(URL(fileURLWithPath: file), simulate: true, env)
    case "capture-clipboard":
        guard let text = value(of: "--text") else { FileHandle.standardError.write(Data("--simulate capture-clipboard needs --text <text>\n".utf8)); exit(2) }
        result = keepText(text, env)
    default:
        FileHandle.standardError.write(Data("unknown simulation \(what)\n".utf8)); exit(2)
    }
    let markMs = present(result, since: t0, ui: wantUI)
    printJSON(["kept": result.kept, "mark": result.label, "mark_ms": markMs, "add_ms": result.addMs, "uid": result.uid as Any? ?? NSNull(), "id": result.id as Any? ?? NSNull(),
               "duplicate": result.duplicate, "queued": result.queued, "ui": wantUI, "via": "hotkey"])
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

func handle(_ capture: @escaping () -> (KeepResult, String?, Date)?) {
    if busy { return }
    busy = true
    DispatchQueue.global(qos: .userInitiated).async {
        let out = capture()
        DispatchQueue.main.async {
            busy = false
            guard let (r, detail, t0) = out else { return }
            present(r, since: t0, ui: true, detail: detail)
        }
    }
}

// Headless runs register no global hotkeys, so a test never takes a chord from the owner.
if !headless {
    let regionStatus = HotkeyCenter.shared.register(regionChord, id: 1) {
        handle {
            switch captureRegion(env) {
            case .cancelled: return nil
            case .busy(let why):
                let t0 = Date()
                appendEvent(env, "capture_blocked", ["via": "hotkey", "why": String(why.prefix(120))])
                return (KeepResult(kept: false, label: "another screenshot is open", queued: false), "finish or cancel it, then try again", t0)
            case .blocked(let why):
                let t0 = Date()
                appendEvent(env, "capture_blocked", ["via": "hotkey", "why": String(why.prefix(120))])
                return (KeepResult(kept: false, label: "screen capture is blocked", queued: false), "allow Lightwell in Screen Recording", t0)
            case .file(let url):
                let t0 = Date()
                return (keepFile(url, simulate: false, env), nil, t0)
            }
        }
    }
    logLine("hotkey \(regionChord.text) status=\(regionStatus)")

    if let c = cfg.clipboardChord, let chord = parseChord(c) {
        let status = HotkeyCenter.shared.register(chord, id: 2) {
            handle {
                let t0 = Date()
                guard let r = keepClipboard(env) else { return (KeepResult(kept: false, label: "nothing to keep on the clipboard", queued: false), nil, t0) }
                return (r, nil, t0)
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
