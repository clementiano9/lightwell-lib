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
    var thumb: NSImage?
    var addMs = 0
    var detail: String?
}

private func decodeThumb(_ dataURL: String?) -> NSImage? {
    guard let s = dataURL, let comma = s.firstIndex(of: ","), let data = Data(base64Encoded: String(s[s.index(after: comma)...])) else { return nil }
    return NSImage(data: data)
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

private func queueText(_ text: String, _ env: [String: String], reason: String, via: String) -> Bool {
    let fm = FileManager.default
    let dir = stateDir(env).appendingPathComponent("queue")
    try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    let id = "\(String(Int(Date().timeIntervalSince1970 * 1000), radix: 36))-\(UUID().uuidString.prefix(6).lowercased())"
    let fmt = ISO8601DateFormatter()
    let now = fmt.string(from: Date())
    let job: [String: Any] = ["v": 1, "id": id, "queued_at": now, "attempts": 1, "last_error": String(reason.prefix(300)), "captured_at": now, "input": ["kind": "text", "text": text, "via": via]]
    guard let data = try? JSONSerialization.data(withJSONObject: job, options: [.prettyPrinted]) else { return false }
    return (try? data.write(to: dir.appendingPathComponent("\(id).json"), options: .atomic)) != nil
}

// Runs `taste add --via <via> --json ...`. A failure that `taste` already queued is not queued twice.
func keep(addArgs: [String], file: URL?, text: String?, simulate: Bool, via: String = "hotkey", _ env: [String: String]) -> KeepResult {
    let r: TasteResult
    if env["TASTE_TEST_FAIL_ADD"] == "1" {
        r = TasteResult(exit: 1, stdout: "", stderr: "injected failure (TASTE_TEST_FAIL_ADD)", ms: 0)
    } else {
        r = runTaste(["add", "--via", via, "--json"] + addArgs, env)
    }
    if r.exit == 0,
       let data = r.stdout.data(using: .utf8),
       let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
        let mark = obj["mark"] as? [String: Any]
        let duplicate = (obj["duplicate"] as? Bool) ?? false
        var label = (mark?["label"] as? String) ?? keptLabel
        if !duplicate, daemonRunning == false { label = developsLaterLabel }
        return KeepResult(kept: true, label: label, uid: obj["uid"] as? String, id: obj["id"] as? String,
                          duplicate: duplicate, queued: false, thumb: decodeThumb(mark?["thumb_data_url"] as? String), addMs: r.ms)
    }
    var queued = r.stderr.contains("not kept, retrying")
    if !queued {
        if let f = file { queued = queueFile(f, env, copy: simulate, via: via) }
        else if let t = text { queued = queueText(t, env, reason: r.stderr, via: via) }
    }
    return KeepResult(kept: false, label: queued ? failedLabel : "not kept", queued: queued, addMs: r.ms, detail: r.stderr.trimmingCharacters(in: .whitespacesAndNewlines))
}

func keepFile(_ url: URL, simulate: Bool, via: String = "hotkey", _ env: [String: String]) -> KeepResult {
    keep(addArgs: ["--", url.path], file: url, text: nil, simulate: simulate, via: via, env)
}

func keepText(_ text: String, via: String = "hotkey", _ env: [String: String]) -> KeepResult {
    let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let isURL = t.range(of: "^https?://\\S+$", options: .regularExpression) != nil
    return keep(addArgs: isURL ? ["--", t] : ["--text", t], file: nil, text: t, simulate: false, via: via, env)
}

// The clipboard hotkey is opt-in (hotkeys.clipboard in config.json): macOS 15.4 and later can alert when a program reads the pasteboard.
func keepClipboard(_ env: [String: String]) -> KeepResult? {
    let pb = NSPasteboard.general
    if let data = pb.data(forType: .png) ?? pb.data(forType: .tiff), let rep = NSBitmapImageRep(data: data), let png = rep.representation(using: .png, properties: [:]) {
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("lightwell-\(UUID().uuidString).png")
        if (try? png.write(to: tmp)) != nil { return keepFile(tmp, simulate: false, env) }
    }
    if let s = pb.string(forType: .string), !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return keepText(s, env) }
    return nil
}
