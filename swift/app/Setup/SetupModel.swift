import Foundation

// The checklist's data: the `taste setup status --json` contract (see src/cli/commands/setup.ts), and the plain row models the window draws.
// Nothing in this file calls AppKit, TCC or ServiceManagement, so the dump and the tests can build every row without a window server.

enum RowState: String {
    case ok, todo, warn, unavailable
    case unknown = "unknown_from_cli"

    var word: String {
        switch self {
        case .ok: return "Done"
        case .todo: return "To do"
        case .warn: return "Needs attention"
        case .unavailable: return "Not available"
        case .unknown: return "Not checked"
        }
    }
}

enum ScreenAccess: String {
    case granted, notAsked = "not_asked", denied, unknown
}

enum LoginState: String {
    case enabled, notRegistered = "not_registered", requiresApproval = "requires_approval", notFound = "not_found", unknown
}

struct SetupAction {
    var kind: String
    var label: String
    var args: [String]
    var target: String?
}

struct SetupRow {
    var id: String
    var state: RowState
    var label: String
    var detail: String
    var action: SetupAction?
    var extra: [String: Any]

    func string(_ key: String) -> String? {
        guard let s = extra[key] as? String, !s.isEmpty else { return nil }
        return s
    }

    func bool(_ key: String) -> Bool? { extra[key] as? Bool }
    func int(_ key: String) -> Int? { extra[key] as? Int }
}

struct DryRunFile {
    var path: String
    var diff: String
}

struct SetupSnapshot {
    var home: String
    var rows: [SetupRow]
    var screen: ScreenAccess = .unknown
    var login: LoginState = .unknown
    var dryRuns: [String: [DryRunFile]] = [:]

    // `app` and `dry_runs` exist only in fixtures: the app's own answers, and the consent sheet's preview per tool.
    static func parse(_ data: Data) -> SetupSnapshot? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              (root["schema"] as? Int) == 1,
              let rawRows = root["rows"] as? [[String: Any]] else { return nil }
        let known: Set<String> = ["id", "state", "label", "detail", "action"]
        let rows: [SetupRow] = rawRows.compactMap { r in
            guard let id = r["id"] as? String else { return nil }
            var action: SetupAction?
            if let a = r["action"] as? [String: Any], let kind = a["kind"] as? String {
                action = SetupAction(kind: kind, label: a["label"] as? String ?? "", args: a["args"] as? [String] ?? [], target: a["target"] as? String)
            }
            return SetupRow(
                id: id,
                state: RowState(rawValue: r["state"] as? String ?? "") ?? .unknown,
                label: r["label"] as? String ?? id,
                detail: r["detail"] as? String ?? "",
                action: action,
                extra: r.filter { !known.contains($0.key) }
            )
        }
        var snap = SetupSnapshot(home: root["home"] as? String ?? "", rows: rows)
        if let app = root["app"] as? [String: Any] {
            snap.screen = ScreenAccess(rawValue: app["screen_recording"] as? String ?? "") ?? .unknown
            snap.login = LoginState(rawValue: app["login_item"] as? String ?? "") ?? .unknown
        }
        if let runs = root["dry_runs"] as? [String: Any] {
            for (tool, v) in runs { snap.dryRuns[tool] = SetupSnapshot.files(v) }
        }
        return snap
    }

    static func files(_ v: Any?) -> [DryRunFile] {
        guard let obj = v as? [String: Any], let list = obj["files"] as? [[String: Any]] else { return [] }
        return list.compactMap { f in
            guard let path = f["path"] as? String else { return nil }
            return DryRunFile(path: path, diff: f["diff"] as? String ?? "")
        }
    }
}

enum ButtonAction: Equatable {
    case requestScreen
    case openScreenSettings
    case openLoginSettings
    case cli([String])
    case open(String)
    case reveal(String)
    case copy(String, done: String)
    case consent(tool: String)
    case saveShortcut
}

struct ButtonSpec: Equatable {
    var id: String
    var title: String
    var enabled: Bool
    var action: ButtonAction
}

struct FieldSpec: Equatable {
    var id: String
    var placeholder: String
    var value: String
}

struct RowModel: Equatable {
    var id: String
    var state: RowState
    var label: String
    var detail: String
    var notes: [String] = []
    var buttons: [ButtonSpec] = []
    var qrURL: String?
    var field: FieldSpec?
    var busy = false
    var message: String?

    var stateWord: String { state.word }
}

enum SetupLinks {
    static let screenSettings = "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
    static let chromeExtensions = "chrome://extensions"
}

enum SetupModel {
    static func models(_ snap: SetupSnapshot, busy: Set<String> = [], messages: [String: String] = [:], policy: ActionPolicy = ActionPolicy(env: appEnv)) -> [RowModel] {
        snap.rows.map { row in
            var m = model(for: row, snap)
            if m.buttons.contains(where: { !policy.allows($0.action) }) {
                m.detail = ActionPolicy.refusal
                m.buttons = m.buttons.map { var b = $0; if !policy.allows(b.action) { b.enabled = false }; return b }
            }
            m.busy = busy.contains(row.id)
            m.message = messages[row.id]
            if m.busy { m.buttons = m.buttons.map { var b = $0; b.enabled = false; return b } }
            return m
        }
    }

    static func summary(_ models: [RowModel]) -> String {
        let counted = models.filter { $0.state != .unavailable }
        return "\(counted.filter { $0.state == .ok }.count) of \(counted.count) done"
    }

    private static func model(for row: SetupRow, _ snap: SetupSnapshot) -> RowModel {
        var m = RowModel(id: row.id, state: row.state, label: row.label, detail: row.detail)
        switch row.id {
        case "screen_recording": screen(&m, row, snap.screen)
        case "background_item": login(&m, row, snap.login)
        case "phone_inbox": PhoneRow.apply(&m, row)
        case "chrome_seen": chromeSeen(&m, row)
        case "claude", "codex", "gemini", "cursor": tool(&m, row)
        default: m.buttons = generic(row)
        }
        return m
    }

    // A path is revealed in Finder, anything else is opened as a URL.
    static func openAction(_ target: String) -> ButtonAction {
        target.hasPrefix("/") || target.hasPrefix("~") ? .reveal(target) : .open(target)
    }

    // The text typed in the phone row's field. A value that looks like a flag never reaches the CLI.
    static func shortcutSaveArgs(_ text: String) -> [String]? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty || t.hasPrefix("-") ? nil : ["setup", "shortcut-url", t]
    }

    private static func generic(_ row: SetupRow) -> [ButtonSpec] {
        guard let a = row.action else { return [] }
        switch a.kind {
        case "cli": return [ButtonSpec(id: "\(row.id).cli", title: a.label, enabled: true, action: .cli(a.args))]
        case "open":
            guard let t = a.target else { return [] }
            return [ButtonSpec(id: "\(row.id).open", title: a.label, enabled: true, action: openAction(t))]
        default: return []
        }
    }

    private static func screen(_ m: inout RowModel, _ row: SetupRow, _ access: ScreenAccess) {
        let plain = "Lightwell only saves the region you drag."
        var access = access
        if access == .notAsked, (row.int("blocked_24h") ?? 0) > 0 { access = .denied }
        switch access {
        case .granted:
            m.state = .ok
            m.detail = "\(plain) Screen Recording access is on."
        case .notAsked:
            m.state = .todo
            m.detail = "\(plain) macOS asks once, and you can change it later in System Settings."
            m.buttons = [ButtonSpec(id: "screen_recording.request", title: "Request", enabled: true, action: .requestScreen)]
        case .denied:
            m.state = .warn
            m.detail = "\(plain) Access is off, so captures are blocked. Allow Lightwell in System Settings, then quit and reopen it."
            m.buttons = [ButtonSpec(id: "screen_recording.open_settings", title: "Open Settings", enabled: true, action: .openScreenSettings)]
        case .unknown:
            m.state = .unknown
        }
    }

    private static func login(_ m: inout RowModel, _ row: SetupRow, _ state: LoginState) {
        let open = ButtonSpec(id: "background_item.open_settings", title: "Open Login Items settings", enabled: true, action: .openLoginSettings)
        switch state {
        case .enabled:
            m.state = .ok
            m.detail = "Lightwell opens when you log in."
        case .requiresApproval:
            m.state = .warn
            m.detail = "macOS needs your approval. Turn on Lightwell in Login Items."
            m.buttons = [open]
        case .notRegistered, .notFound:
            m.state = .todo
            m.detail = "Lightwell does not open when you log in."
            m.buttons = [open]
        case .unknown:
            m.state = .unknown
        }
    }

    private static func chromeSeen(_ m: inout RowModel, _ row: SetupRow) {
        guard row.state != .ok else { return }
        let off = row.state == .unavailable
        if let dir = row.string("extension_dir") {
            m.buttons.append(ButtonSpec(id: "chrome_seen.reveal", title: "Reveal extension folder", enabled: !off, action: .reveal(dir)))
        }
        let url = row.string("extensions_url") ?? SetupLinks.chromeExtensions
        m.buttons.append(ButtonSpec(id: "chrome_seen.copy_url", title: "Copy \(url)", enabled: !off, action: .copy(url, done: "Copied \(url). Paste it in Chrome's address bar.")))
        if !off { m.notes = ["Chrome does not open that page from other apps. Paste it in the address bar, turn on Developer mode, choose Load unpacked, then pick the extension folder."] }
    }

    private static func tool(_ m: inout RowModel, _ row: SetupRow) {
        let oldHooks = row.bool("hooks_supported") == false
        if oldHooks { m.notes = ["Update \(row.label), then trust the hooks in /hooks."] }
        guard let a = row.action, a.kind == "cli", !oldHooks else { return }
        let title = "Review and \(a.label.lowercased())"
        // Only `install <tool>` gets the consent sheet. Any other command stays a plain cli action, which the policy turns away.
        let action: ButtonAction = a.args.count == 2 && a.args[0] == "install" ? .consent(tool: a.args[1]) : .cli(a.args)
        m.buttons = [ButtonSpec(id: "\(row.id).connect", title: title, enabled: true, action: action)]
    }
}

// What a button may do. The contract JSON comes from the CLI (or a fixture), so the app runs only what is listed here.
struct ActionPolicy {
    static let refusal = "This action is not available."
    static let tools = ["claude", "codex", "gemini", "cursor"]
    private let roots: [String]

    init(env: [String: String]) {
        let home = (env["HOME"] ?? "").isEmpty ? NSHomeDirectory() : env["HOME"]!
        var dirs = [stateDir(env).path, Bundle.main.resourceURL?.path ?? "", home + "/Taste"]
        for key in ["TASTE_HOME", "TASTE_EXTENSION_DIR"] {
            if let v = env[key], !v.isEmpty { dirs.append((v as NSString).expandingTildeInPath) }
        }
        roots = dirs.filter { !$0.isEmpty }.map { URL(fileURLWithPath: $0).resolvingSymlinksInPath().standardizedFileURL.path }
    }

    func allows(_ action: ButtonAction) -> Bool {
        switch action {
        case .requestScreen, .openScreenSettings, .openLoginSettings, .copy: return true
        case .cli(let args): return Self.allowsCLI(args)
        case .consent(let tool): return Self.tools.contains(tool)
        case .saveShortcut: return true
        case .open(let target): return Self.allowsURL(target)
        case .reveal(let path): return allowsPath(path)
        }
    }

    static func allowsURL(_ target: String) -> Bool {
        guard let url = URL(string: target), let scheme = url.scheme?.lowercased() else { return false }
        if scheme == "https" { return url.host?.isEmpty == false }
        return scheme == "x-apple.systempreferences"
    }

    func allowsPath(_ raw: String) -> Bool {
        guard raw.hasPrefix("/") || raw.hasPrefix("~") else { return false }
        let path = URL(fileURLWithPath: (raw as NSString).expandingTildeInPath).resolvingSymlinksInPath().standardizedFileURL.path
        return roots.contains { path == $0 || path.hasPrefix($0 + "/") }
    }

    // install <tool|chrome|shim>, doctor --install-speech, setup shortcut-url <url> | --clear, open [id].
    static func allowsCLI(_ args: [String]) -> Bool {
        switch args.first {
        case "install": return args.count == 2 && (tools + ["chrome", "shim"]).contains(args[1])
        case "doctor": return args == ["doctor", "--install-speech"]
        case "setup":
            guard args.count == 3, args[1] == "shortcut-url" else { return false }
            return args[2] == "--clear" || (!args[2].hasPrefix("-") && args[2].count <= 2000)
        case "open": return args.count == 1 || (args.count == 2 && !args[1].hasPrefix("-"))
        default: return false
        }
    }
}
