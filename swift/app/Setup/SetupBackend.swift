import AppKit
import ServiceManagement

// Everything the checklist does to the machine goes through here, so one place enforces SC7:
//   live     the installed app: real status calls, real prompts, real installs.
//   guarded  a run with TASTE_HOME or TASTE_STATE set: reads `taste setup status`, and records every other action instead of doing it.
//   fixture  --setup-fixture <file>: reads the file, calls nothing, records every action.
// CallLog counts the TCC and ServiceManagement calls that happened. In guarded and fixture mode the counts stay at zero.
final class CallLog {
    static let shared = CallLog()
    private let lock = NSLock()
    private var _tcc = 0, _sm = 0
    private var _skipped: [String] = []

    var tcc: Int { lock.withLock { _tcc } }
    var serviceManagement: Int { lock.withLock { _sm } }
    var skipped: [String] { lock.withLock { _skipped } }

    func tccCall() { lock.withLock { _tcc += 1 } }
    func smCall() { lock.withLock { _sm += 1 } }
    func skip(_ what: String) { lock.withLock { _skipped.append(what) } }
}

enum SetupMode {
    case live, guarded
    case fixture(URL)
}

final class SetupBackend {
    private static let askedKey = "screenAccessAsked"
    let mode: SetupMode
    private let env: [String: String]
    let policy: ActionPolicy

    init(env: [String: String], mode: SetupMode) {
        self.env = env
        self.policy = ActionPolicy(env: env)
        self.mode = mode
    }

    // --setup-fixture <file> wins, then a sandbox run is guarded, otherwise live.
    static func make(env: [String: String], argv: [String]) -> SetupBackend {
        if let i = argv.firstIndex(of: "--setup-fixture"), i + 1 < argv.count {
            return SetupBackend(env: env, mode: .fixture(URL(fileURLWithPath: argv[i + 1])))
        }
        return SetupBackend(env: env, mode: isSandboxRun(env) ? .guarded : .live)
    }

    var sourceName: String {
        switch mode {
        case .live: return "taste"
        case .guarded: return "taste (guarded)"
        case .fixture: return "fixture"
        }
    }

    private var isLive: Bool {
        if case .live = mode { return true }
        return false
    }

    func fetch() -> Result<SetupSnapshot, SetupFailure> {
        switch mode {
        case .fixture(let url):
            guard let data = try? Data(contentsOf: url) else { return .failure(SetupFailure("The fixture file could not be read.")) }
            guard let snap = SetupSnapshot.parse(data) else { return .failure(SetupFailure("The fixture file is not a setup status.")) }
            return .success(snap)
        case .live, .guarded:
            let r = runTaste(["setup", "status", "--json"], env)
            guard r.exit == 0 else { return .failure(SetupFailure(firstLine(r.stderr) ?? "taste setup status did not finish.")) }
            guard var snap = SetupSnapshot.parse(Data(r.stdout.utf8)) else { return .failure(SetupFailure("taste setup status gave an answer the app does not know.")) }
            if isLive {
                snap.screen = probeScreen(blocked: snap.rows.first { $0.id == "screen_recording" }?.int("blocked_24h") ?? 0)
                snap.login = probeLogin()
            }
            return .success(snap)
        }
    }

    private func probeScreen(blocked: Int) -> ScreenAccess {
        CallLog.shared.tccCall()
        if CGPreflightScreenCaptureAccess() { return .granted }
        return UserDefaults.standard.bool(forKey: Self.askedKey) || blocked > 0 ? .denied : .notAsked
    }

    private func probeLogin() -> LoginState {
        guard Bundle.main.bundleURL.pathExtension == "app" else { return .unknown }
        CallLog.shared.smCall()
        switch SMAppService.mainApp.status {
        case .enabled: return .enabled
        case .requiresApproval: return .requiresApproval
        case .notRegistered: return .notRegistered
        case .notFound: return .notFound
        @unknown default: return .unknown
        }
    }

    func requestScreenAccess() {
        guard isLive else { return CallLog.shared.skip("request screen recording") }
        CallLog.shared.tccCall()
        UserDefaults.standard.set(true, forKey: Self.askedKey)
        _ = CGRequestScreenCaptureAccess()
    }

    func openLoginItemsSettings() {
        guard isLive else { return CallLog.shared.skip("open login items settings") }
        CallLog.shared.smCall()
        SMAppService.openSystemSettingsLoginItems()
    }

    func open(_ target: String) {
        guard isLive else { return CallLog.shared.skip("open \(target)") }
        if let url = URL(string: target) { NSWorkspace.shared.open(url) }
    }

    func reveal(_ path: String) {
        guard isLive else { return CallLog.shared.skip("reveal \(path)") }
        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
    }

    func copy(_ text: String) {
        guard isLive else { return CallLog.shared.skip("copy \(text)") }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    // The consent sheet's preview. `taste install <tool> --dry-run --json` writes nothing.
    func dryRun(_ tool: String) -> Result<[DryRunFile], SetupFailure> {
        guard ActionPolicy.tools.contains(tool) else { return .failure(SetupFailure(ActionPolicy.refusal)) }
        switch mode {
        case .fixture(let url):
            guard let data = try? Data(contentsOf: url), let snap = SetupSnapshot.parse(data), let files = snap.dryRuns[tool] else { return .failure(SetupFailure("The fixture has no preview for \(tool).")) }
            return .success(files)
        case .guarded:
            CallLog.shared.skip("preview taste install \(tool)")
            return .failure(SetupFailure("The preview is off in a test run."))
        case .live:
            let r = runTaste(["install", tool, "--dry-run", "--json"], env)
            guard r.exit == 0, let obj = (try? JSONSerialization.jsonObject(with: Data(r.stdout.utf8))) as? [String: Any] else {
                return .failure(SetupFailure(firstLine(r.stderr) ?? "The preview did not finish."))
            }
            return .success(SetupSnapshot.files(obj))
        }
    }

    func run(_ args: [String]) -> Result<Void, SetupFailure> {
        guard ActionPolicy.allowsCLI(args) else { return .failure(SetupFailure(ActionPolicy.refusal)) }
        guard isLive else {
            CallLog.shared.skip("run taste \(args.joined(separator: " "))")
            return .success(())
        }
        let r = runTaste(args, env)
        return r.exit == 0 ? .success(()) : .failure(SetupFailure(firstLine(r.stderr) ?? "taste \(args.joined(separator: " ")) did not finish."))
    }
}

struct SetupFailure: Error {
    var message: String
    init(_ message: String) { self.message = message }
}

extension ButtonAction {
    // The actions that finish at once. `.cli` and `.consent` need the caller (a background queue, a sheet) and return nil here.
    func performNow(_ backend: SetupBackend) -> String? {
        guard backend.policy.allows(self) else { return ActionPolicy.refusal }
        switch self {
        case .requestScreen: backend.requestScreenAccess()
        case .openScreenSettings: backend.open(SetupLinks.screenSettings)
        case .openLoginSettings: backend.openLoginItemsSettings()
        case .open(let t): backend.open(t)
        case .reveal(let p): backend.reveal(p)
        case .copy(let text, let done):
            backend.copy(text)
            return done
        case .cli, .consent, .saveShortcut: return nil
        }
        return nil
    }
}
