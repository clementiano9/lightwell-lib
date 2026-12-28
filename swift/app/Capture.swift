import AppKit
import Foundation

// What the app does after a hotkey, a Service or a drop: take pixels, files or text, hand them to `taste add`, and report what happened.
// It never reads another app's content: no Accessibility, no event tap, no screen-capture API, no AppleScript.

let keptLabel = "kept \u{00B7} fresh"
let failedLabel = "not kept, retrying"
let developsLaterLabel = "kept. It develops when Lightwell runs."

let appEnv = ProcessInfo.processInfo.environment

// Set by the supervisor in run mode and by --daemon-state in --simulate. Nil means unknown, and the label stays as taste wrote it.
var daemonRunning: Bool?

// SC7: a run with TASTE_HOME or TASTE_STATE set is a test or sandbox run. It never registers a login item and never calls a prompting TCC API.
func isSandboxRun(_ env: [String: String]) -> Bool {
    !(env["TASTE_HOME"] ?? "").isEmpty || !(env["TASTE_STATE"] ?? "").isEmpty
}

// A copy launched by LaunchServices gets PATH=/usr/bin:/bin:/usr/sbin:/sbin. The folders below are where magick, ffmpeg, exiftool and
// yt-dlp live (the old launchd job had the same list), so every process the app starts gets them in front, once each.
func childEnvironment(_ env: [String: String]) -> [String: String] {
    let home = (env["HOME"] ?? "").isEmpty ? NSHomeDirectory() : env["HOME"]!
    let extra = ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "\(home)/.bun/bin", "\(home)/.local/bin", "\(home)/.claude/local"]
    var seen = Set<String>()
    let path = (extra + (env["PATH"] ?? "").split(separator: ":").map(String.init)).filter { !$0.isEmpty && seen.insert($0).inserted }
    var out = env
    out["PATH"] = path.joined(separator: ":")
    return out
}

struct AppConfig {
    var regionChord = "ctrl+cmd+k"
    var clipboardChord: String?

    static func load(_ env: [String: String]) -> AppConfig {
        var cfg = AppConfig()
        let url = stateDir(env).appendingPathComponent("config.json")
        guard let data = try? Data(contentsOf: url),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let hk = root["hotkeys"] as? [String: Any] else { return cfg }
        if let r = hk["region"] as? String, !r.isEmpty { cfg.regionChord = r }
        if let c = hk["clipboard"] as? String, !c.isEmpty { cfg.clipboardChord = c }
        return cfg
    }
}

func stateDir(_ env: [String: String]) -> URL {
    if let s = env["TASTE_STATE"], !s.isEmpty { return URL(fileURLWithPath: (s as NSString).expandingTildeInPath) }
    return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Lightwell")
}

// One JSON line per event, the same shape `taste stats` reads. Best effort.
func appendEvent(_ env: [String: String], _ kind: String, _ data: [String: Any]) {
    let fmt = ISO8601DateFormatter()
    fmt.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    var obj: [String: Any] = ["t": fmt.string(from: Date()), "e": kind]
    for (k, v) in data { obj[k] = v }
    guard let json = try? JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys]) else { return }
    let dir = stateDir(env)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let file = dir.appendingPathComponent("events.jsonl")
    if !FileManager.default.fileExists(atPath: file.path) { FileManager.default.createFile(atPath: file.path, contents: nil) }
    guard let h = try? FileHandle(forWritingTo: file) else { return }
    h.seekToEndOfFile()
    h.write(json + Data("\n".utf8))
    try? h.close()
}

func logsDir(_ env: [String: String]) -> URL {
    if let s = env["TASTE_LOGS"], !s.isEmpty { return URL(fileURLWithPath: (s as NSString).expandingTildeInPath) }
    return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/Lightwell")
}

// Holds an exclusive lock on <state>/app.lock for the life of the process. A second copy gets false and leaves.
// The daemon's lockf probe holds the lock for a moment, so a busy lock is retried for about 300 ms first.
func claimSingleInstance(_ env: [String: String]) -> Bool {
    let dir = stateDir(env)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let path = dir.appendingPathComponent("app.lock").path
    let fd = open(path, O_RDWR | O_CREAT, 0o644)
    if fd < 0 { return true }
    let deadline = Date().addingTimeInterval(0.3)
    while true {
        if flock(fd, LOCK_EX | LOCK_NB) == 0 {
            ftruncate(fd, 0)
            let line = "\(getpid())\n"
            _ = line.withCString { write(fd, $0, strlen($0)) }
            return true
        }
        if Date() >= deadline { return false }
        usleep(20_000)
    }
}

// The taste next to this executable (inside Lightwell.app), then TASTE_BIN for dev runs, then the shim.
func findTaste(_ env: [String: String]) -> String? {
    let fm = FileManager.default
    var candidates: [String] = []
    if let exe = Bundle.main.executableURL { candidates.append(exe.deletingLastPathComponent().appendingPathComponent("taste").path) }
    if let b = env["TASTE_BIN"], !b.isEmpty { candidates.append(b) }
    let home = (env["HOME"] ?? "").isEmpty ? NSHomeDirectory() : env["HOME"]!
    candidates.append(URL(fileURLWithPath: home).appendingPathComponent(".local/bin/taste").path)
    return candidates.first { fm.isExecutableFile(atPath: $0) }
}

struct TasteResult {
    var exit: Int32
    var stdout: String
    var stderr: String
    var ms: Int
}

func runTaste(_ args: [String], _ env: [String: String]) -> TasteResult {
    let t0 = Date()
    guard let bin = findTaste(env) else { return TasteResult(exit: 127, stdout: "", stderr: "the taste binary was not found", ms: 0) }
    let p = Process()
    p.executableURL = URL(fileURLWithPath: bin)
    p.arguments = args
    p.environment = childEnvironment(env)
    let out = Pipe(), err = Pipe()
    p.standardOutput = out
    p.standardError = err
    do { try p.run() } catch { return TasteResult(exit: 126, stdout: "", stderr: "\(error)", ms: 0) }
    // Read both pipes while the child runs so a full pipe cannot stall it.
    var outData = Data(), errData = Data()
    let group = DispatchGroup()
    group.enter(); DispatchQueue.global().async { outData = out.fileHandleForReading.readDataToEndOfFile(); group.leave() }
    group.enter(); DispatchQueue.global().async { errData = err.fileHandleForReading.readDataToEndOfFile(); group.leave() }
    p.waitUntilExit()
    group.wait()
    return TasteResult(exit: p.terminationStatus, stdout: String(decoding: outData, as: UTF8.self), stderr: String(decoding: errData, as: UTF8.self), ms: Int(Date().timeIntervalSince(t0) * 1000))
}

enum CaptureOutcome {
    case file(URL)
    case cancelled
    case busy(String)
    case blocked(String)
}

private var screenAccessRequested = false

// Asks for Screen Recording once, before the first screencapture, and never in a sandbox run.
func ensureScreenAccess(_ env: [String: String]) {
    if CGPreflightScreenCaptureAccess() { return }
    if isSandboxRun(env) || screenAccessRequested { return }
    screenAccessRequested = true
    _ = CGRequestScreenCaptureAccess()
}

// The system's own region picker. The crosshair and the drag belong to macOS; this only waits for the PNG.
func captureRegion(_ env: [String: String]) -> CaptureOutcome {
    ensureScreenAccess(env)
    let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("lightwell-\(UUID().uuidString).png")
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    p.arguments = ["-i", "-x", tmp.path]
    p.environment = childEnvironment(env)
    let err = Pipe()
    p.standardError = err
    do { try p.run() } catch { return .blocked("\(error)") }
    var errData = Data()
    let group = DispatchGroup()
    group.enter(); DispatchQueue.global().async { errData = err.fileHandleForReading.readDataToEndOfFile(); group.leave() }
    p.waitUntilExit()
    group.wait()
    let size = (try? FileManager.default.attributesOfItem(atPath: tmp.path)[.size] as? Int) ?? 0
    if size > 0 { return .file(tmp) }
    let text = String(decoding: errData, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { return .cancelled }
    return text.contains("two interactive screen captures") ? .busy(text) : .blocked(text)
}

struct KeepResult {
    var kept: Bool
    var label: String
    var uid: String?
    var id: String?
    var duplicate = false
    var queued = false
    var addMs = 0
    var detail: String?
    // The tile's second line, for a keep of several files.
    var note: String?
}

// The source moment (DR-24): the front app's name from NSWorkspace, or the folder a handed-over file sat in. Never a window title.
struct SourceMoment {
    var app: String?
    var context: String?

    var addArgs: [String] { (app.map { ["--app=\($0)"] } ?? []) + (context.map { ["--context=\($0)"] } ?? []) }

    var json: [String: String] {
        var out: [String: String] = [:]
        out["app"] = app
        out["context"] = context
        return out
    }
}

private let notASource: Set<String> = ["com.lightwell.app", "com.apple.screencaptureui", "com.apple.screenshot.launcher", "com.apple.loginwindow",
                                      "com.apple.dock", "com.apple.systemuiserver", "com.apple.controlcenter", "com.apple.WindowManager"]

func sourceMoment(app: String?, bundleID: String?, files: [URL] = [], _ env: [String: String]) -> SourceMoment {
    if let id = bundleID, notASource.contains(id) { return SourceMoment() }
    // Finder is how a file is handed over, not where it came from.
    if !files.isEmpty, bundleID == "com.apple.finder" || app == "Finder" {
        return SourceMoment(context: folderName(files, env).map { "from \($0)" })
    }
    guard let name = app, !name.isEmpty else { return SourceMoment() }
    return SourceMoment(app: name, context: "from \(name)")
}

// The one folder the files share. The home folder (its name is the user's), the root and temporary folders say nothing.
private func folderName(_ files: [URL], _ env: [String: String]) -> String? {
    let folders = Set(files.map { $0.deletingLastPathComponent().standardizedFileURL.path })
    guard folders.count == 1, let folder = folders.first else { return nil }
    let home = (env["HOME"] ?? "").isEmpty ? NSHomeDirectory() : env["HOME"]!
    let temporary = ["/tmp/", "/private/tmp/", "/var/folders/", "/private/var/folders/"]
    if folder == "/" || folder == URL(fileURLWithPath: home).standardizedFileURL.path || temporary.contains(where: { (folder + "/").hasPrefix($0) }) { return nil }
    let name = FileManager.default.displayName(atPath: folder)
    return name.hasPrefix(".") ? nil : name
}

private func queueFile(_ src: URL, _ env: [String: String], copy: Bool, via: String) -> Bool {
    let fm = FileManager.default
    let dir = stateDir(env).appendingPathComponent("queue")
    try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    let ext = src.pathExtension.isEmpty ? "png" : src.pathExtension
    let dest = dir.appendingPathComponent("\(via)-\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString.prefix(6)).\(ext)")
    do {
        if copy { try fm.copyItem(at: src, to: dest) } else { try fm.moveItem(at: src, to: dest) }
        return true
    } catch {
        return false
    }
}

private func queueText(_ text: String, _ env: [String: String], reason: String, via: String, source: SourceMoment) -> Bool {
    let fm = FileManager.default
    let dir = stateDir(env).appendingPathComponent("queue")
    try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    let id = "\(String(Int(Date().timeIntervalSince1970 * 1000), radix: 36))-\(UUID().uuidString.prefix(6).lowercased())"
    let fmt = ISO8601DateFormatter()
    let now = fmt.string(from: Date())
    let job: [String: Any] = ["v": 1, "id": id, "queued_at": now, "attempts": 1, "last_error": String(reason.prefix(300)), "captured_at": now, "input": ["kind": "text", "text": text, "via": via, "source": source.json]]
    guard let data = try? JSONSerialization.data(withJSONObject: job, options: [.prettyPrinted]) else { return false }
    return (try? data.write(to: dir.appendingPathComponent("\(id).json"), options: .atomic)) != nil
}

// Runs `taste add --via <via> --json ...`. The app draws its own thumbnail, so `taste` is told not to make one.
private func runAdd(_ via: String, _ source: SourceMoment, _ args: [String], _ env: [String: String]) -> TasteResult {
    if env["TASTE_TEST_FAIL_ADD"] == "1" { return TasteResult(exit: 1, stdout: "", stderr: "injected failure (TASTE_TEST_FAIL_ADD)", ms: 0) }
    return runTaste(["add", "--via", via, "--json", "--no-thumb"] + source.addArgs + args, env)
}

private func jsonObject(_ s: String) -> [String: Any]? {
    s.data(using: .utf8).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
}

private func keptResult(label: String?, duplicate: Bool, _ r: TasteResult) -> KeepResult {
    var text = label ?? keptLabel
    if !duplicate, daemonRunning == false { text = developsLaterLabel }
    return KeepResult(kept: true, label: text, duplicate: duplicate, addMs: r.ms)
}

private func failedResult(queued: Bool, _ r: TasteResult) -> KeepResult {
    KeepResult(kept: false, label: queued ? failedLabel : "not kept", queued: queued, addMs: r.ms, detail: r.stderr.trimmingCharacters(in: .whitespacesAndNewlines))
}

private func single(_ obj: [String: Any], _ r: TasteResult) -> KeepResult {
    var out = keptResult(label: (obj["mark"] as? [String: Any])?["label"] as? String, duplicate: (obj["duplicate"] as? Bool) ?? false, r)
    out.uid = obj["uid"] as? String
    out.id = obj["id"] as? String
    return out
}

// One `taste add` for all the files. A failure that `taste` already queued is not queued twice.
func keepFiles(_ urls: [URL], simulate: Bool, via: String, source: SourceMoment, _ env: [String: String]) -> KeepResult {
    let r = runAdd(via, source, ["--"] + urls.map { $0.path }, env)
    let obj = jsonObject(r.stdout)
    if urls.count == 1 {
        if r.exit == 0, let obj = obj { return single(obj, r) }
        return failedResult(queued: r.stderr.contains("not kept, retrying") || queueFile(urls[0], env, copy: simulate, via: via), r)
    }
    let items = obj?["items"] as? [[String: Any]]
    var failed: [(url: URL, queued: Bool)] = []
    if let items = items {
        failed = ((obj?["failed"] as? [[String: Any]]) ?? []).compactMap { f in
            (f["source"] as? String).map { (URL(fileURLWithPath: $0), (f["queued"] as? Bool) ?? false) }
        }
        if failed.isEmpty, r.exit == 0, !items.isEmpty {
            let duplicate = items.allSatisfy { ($0["duplicate"] as? Bool) ?? false }
            var out = keptResult(label: duplicate ? (items[0]["mark"] as? [String: Any])?["label"] as? String : nil, duplicate: duplicate, r)
            out.note = "\(urls.count) files"
            return out
        }
    }
    if failed.isEmpty { failed = urls.map { ($0, false) } }
    let queued = failed.map { $0.queued || queueFile($0.url, env, copy: simulate, via: via) }
    var out = failedResult(queued: queued.allSatisfy { $0 }, r)
    out.note = "\(failed.count) of \(urls.count) not kept"
    return out
}

func keepText(_ text: String, via: String = "hotkey", source: SourceMoment = SourceMoment(), _ env: [String: String]) -> KeepResult {
    let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let isURL = t.range(of: "^https?://\\S+$", options: .regularExpression) != nil
    let r = runAdd(via, source, isURL ? ["--", t] : ["--text", t], env)
    if r.exit == 0, let obj = jsonObject(r.stdout) { return single(obj, r) }
    return failedResult(queued: r.stderr.contains("not kept, retrying") || queueText(t, env, reason: r.stderr, via: via, source: source), r)
}

enum ClipboardItem {
    case picture(URL)
    case text(String)
}

// The clipboard hotkey is opt-in (hotkeys.clipboard in config.json): macOS 15.4 and later can alert when a program reads the pasteboard.
func clipboardItem() -> ClipboardItem? {
    let pb = NSPasteboard.general
    if let data = pb.data(forType: .png) ?? pb.data(forType: .tiff), let rep = NSBitmapImageRep(data: data), let png = rep.representation(using: .png, properties: [:]) {
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("lightwell-\(UUID().uuidString).png")
        if (try? png.write(to: tmp)) != nil { return .picture(tmp) }
    }
    if let s = pb.string(forType: .string), !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return .text(s) }
    return nil
}
