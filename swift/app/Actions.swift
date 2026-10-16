import AppKit
import Foundation

func openLoupe(_ uid: String?) {
    guard let uid = uid, let bin = findTaste(appEnv) else { return }
    let p = Process()
    p.executableURL = URL(fileURLWithPath: bin)
    p.arguments = ["open", uid]
    p.environment = childEnvironment(appEnv)
    try? p.run()
}

// Shows the mark for a result and logs the two events `taste stats` reads. Returns the milliseconds from `since` to the mark.
@discardableResult
func present(_ r: KeepResult, since t0: Date, ui: Bool, via: String = "hotkey", detail: String? = nil) -> Int {
    appendEvent(appEnv, "capture", ["via": via, "ms": r.addMs, "duplicate": r.duplicate])
    if ui {
        let uid = r.uid
        MarkPanel.show(label: r.label, detail: detail, thumb: r.thumb, ok: r.kept, onAddLine: r.kept ? { openLoupe(uid) } : nil)
    }
    let ms = Int(Date().timeIntervalSince(t0) * 1000)
    appendEvent(appEnv, "mark", ["via": via, "ms": ms])
    return ms
}

// Keeps each file with `taste add --via <via>` off the main thread, then shows one mark: the first failure, else the last keep.
func keepFilesAsync(_ urls: [URL], via: String) {
    let t0 = Date()
    DispatchQueue.global(qos: .userInitiated).async {
        let results = urls.map { keepFile($0, simulate: false, via: via, appEnv) }
        guard let shown = results.first(where: { !$0.kept }) ?? results.last else { return }
        DispatchQueue.main.async { present(shown, since: t0, ui: true, via: via) }
    }
}

func keepTextAsync(_ text: String, via: String) {
    let t0 = Date()
    DispatchQueue.global(qos: .userInitiated).async {
        let r = keepText(text, via: via, appEnv)
        DispatchQueue.main.async { present(r, since: t0, ui: true, via: via) }
    }
}

func showFailure(_ label: String, detail: String? = nil) {
    MarkPanel.show(label: label, detail: detail, thumb: nil, ok: false, onAddLine: nil)
}

func firstLine(_ s: String) -> String? {
    s.split(separator: "\n").first.map { String($0).trimmingCharacters(in: .whitespaces) }
}

// route is a web app fragment such as "#/setup". Without one, `taste open` opens the browser itself.
func openLightwell(route: String? = nil) {
    DispatchQueue.global(qos: .userInitiated).async {
        let r = runTaste(route == nil ? ["open"] : ["open", "--print"], appEnv)
        DispatchQueue.main.async {
            guard r.exit == 0 else {
                showFailure("Lightwell did not open", detail: firstLine(r.stderr))
                return
            }
            if let route = route, let url = URL(string: r.stdout.trimmingCharacters(in: .whitespacesAndNewlines) + route) { NSWorkspace.shared.open(url) }
        }
    }
}
