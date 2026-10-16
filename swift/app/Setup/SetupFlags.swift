import AppKit
import Foundation

// Headless entry points for tests. None of them opens a window, and none of them calls TCC, ServiceManagement or a real install
// unless the run is neither a sandbox run nor a fixture run.
//   --setup-dump [--setup-fixture <file>] [--setup-press <button id>] [--setup-qr-out <png>]
//        (--setup-value <text> is the text typed in the phone row's field) prints {source, summary, rows[], platform_calls} as one JSON line and exits
//   --setup-route <url>        prints whether the lightwell:// URL opens the checklist
//   --setup-launch-policy      prints whether this run may touch the login item and the first-launch marker
//   --setup-first-launch       prints whether this is the first launch for the state folder, and marks it
func runSetupFlag(_ argv: [String], _ env: [String: String]) {
    func value(_ flag: String) -> String? {
        guard let i = argv.firstIndex(of: flag), i + 1 < argv.count else { return nil }
        return argv[i + 1]
    }
    func emit(_ obj: [String: Any]) -> Never {
        let data = (try? JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys])) ?? Data("{}".utf8)
        print(String(decoding: data, as: UTF8.self))
        exit(0)
    }

    if let raw = value("--setup-route") {
        emit(["url": raw, "opens_setup": URL(string: raw).map(SetupRoute.isSetup) ?? false])
    }
    if argv.contains("--setup-launch-policy") {
        let test = isSetupTestRun(env, argv.filter { $0 != "--setup-launch-policy" })
        emit(["setup_test_run": test, "login_item": test ? "skipped" : "allowed", "first_launch_marker": test ? "untouched" : "allowed"])
    }
    if argv.contains("--setup-first-launch") {
        emit(["first_launch": SetupFirstLaunch.consume(env), "marker": SetupFirstLaunch.marker(env).path])
    }
    guard argv.contains("--setup-dump") else { return }

    let backend = SetupBackend.make(env: env, argv: argv)
    let snap: SetupSnapshot
    switch backend.fetch() {
    case .success(let s): snap = s
    case .failure(let e):
        FileHandle.standardError.write(Data("lightwell: \(e.message)\n".utf8))
        exit(1)
    }
    let models = SetupModel.models(snap)
    var out: [String: Any] = ["schema": 1, "source": backend.sourceName, "summary": SetupModel.summary(models)]
    var qrImage: CGImage?
    out["rows"] = models.map { m -> [String: Any] in
        var row: [String: Any] = [
            "id": m.id, "state": m.state.rawValue, "state_word": m.stateWord, "label": m.label, "detail": m.detail, "notes": m.notes,
            "buttons": m.buttons.map { ["id": $0.id, "title": $0.title, "enabled": $0.enabled] as [String: Any] },
        ]
        if let f = m.field { row["field"] = ["id": f.id, "placeholder": f.placeholder, "value": f.value] }
        if let url = m.qrURL {
            let image = QRCode.image(for: url)
            if qrImage == nil { qrImage = image }
            row["qr"] = ["url": url, "width": image?.width ?? 0, "height": image?.height ?? 0, "decoded": image.flatMap(QRCode.decode) ?? NSNull()] as [String: Any]
        }
        return row
    }

    if let path = value("--setup-qr-out"), let image = qrImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }

    if let id = value("--setup-press") {
        let spec = models.flatMap { $0.buttons }.first { $0.id == id }
        var pressed: [String: Any] = ["id": id, "found": spec != nil]
        if let spec = spec {
            switch spec.action {
            case .cli(let args):
                if case .failure(let e) = backend.run(args) { pressed["error"] = e.message } else { pressed["ran"] = args }
            case .consent(let tool):
                switch backend.dryRun(tool) {
                case .success(let files): pressed["preview_files"] = files.map { $0.path }
                case .failure(let e): pressed["error"] = e.message
                }
            case .saveShortcut:
                let text = (value("--setup-value") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if text.isEmpty { pressed["error"] = "Paste the link first." } else if let args = SetupModel.shortcutSaveArgs(text) {
                    if case .failure(let e) = backend.run(args) { pressed["error"] = e.message }
                } else { pressed["error"] = ActionPolicy.refusal }
            default:
                if let note = spec.action.performNow(backend) { pressed["note"] = note }
            }
        }
        out["pressed"] = pressed
    }

    let log = CallLog.shared
    out["platform_calls"] = ["tcc": log.tcc, "service_management": log.serviceManagement, "skipped": log.skipped] as [String: Any]
    emit(out)
}

// A fixture run or any --setup-* test flag behaves like SC7: no login item, no first-launch marker.
func isSetupTestRun(_ env: [String: String], _ argv: [String]) -> Bool {
    isSandboxRun(env) || argv.contains { $0.hasPrefix("--setup-") }
}
