import AppKit
import Foundation
import ImageIO
import QuartzCore

// "add a line" opens the image with the note field focused.
func openLoupe(_ uid: String?) {
    guard let uid = uid else { return }
    openLightwell(route: "#/loupe/\(uid)?note=1")
}

// One keep, one tile (DR-08). The tile is drawn before `taste add` runs and says "kept" only after it has returned.
// The events `taste stats` reads: "mark" is trigger to tile on screen, "kept" is trigger to the file written.
final class Confirmation {
    private let t0: Date
    private let via: String
    private let count: Int
    private var panel: MarkPanel?
    let markMs: Int

    init(since t0: Date, via: String, files: [URL] = [], ui: Bool) {
        self.t0 = t0
        self.via = via
        count = max(files.count, 1)
        // A small picture is usually ready for the first draw; a large one fills in when it is decoded.
        let loaded = DispatchSemaphore(value: 0)
        let box = ThumbBox()
        let first = files.first
        DispatchQueue.global(qos: .userInteractive).async {
            let image = first.flatMap(fileThumbnail)
            let late = box.put(image)
            loaded.signal()
            if late, let image = image { DispatchQueue.main.async { box.panel?.setThumb(image) } }
        }
        _ = loaded.wait(timeout: .now() + 0.15)
        let thumb = box.take()
        if ui {
            panel = MarkPanel.pending(thumb: thumb, note: files.count > 1 ? "\(files.count) files" : nil)
            box.panel = panel
            CATransaction.flush()
        }
        markMs = Int(Date().timeIntervalSince(t0) * 1000)
        appendEvent(appEnv, "mark", ["via": via, "ms": markMs, "count": count, "picture": thumb != nil])
    }

    // Returns the milliseconds to "kept", or nil when nothing was kept.
    @discardableResult
    func settle(_ r: KeepResult, detail: String? = nil) -> Int? {
        let ms = Int(Date().timeIntervalSince(t0) * 1000)
        appendEvent(appEnv, "capture", ["via": via, "ms": r.addMs, "duplicate": r.duplicate])
        if r.kept { appendEvent(appEnv, "kept", ["via": via, "ms": ms, "count": count]) }
        let uid = r.uid
        let addLine: (() -> Void)? = r.kept && uid != nil ? { openLoupe(uid) } : nil
        panel?.settle(label: r.label, detail: detail ?? r.note, ok: r.kept, count: count, onAddLine: addLine)
        return r.kept ? ms : nil
    }
}

// `taste add` starts before the tile is drawn, so waiting for the picture never delays the keep.
final class Keeping {
    private let group = DispatchGroup()
    private var result: KeepResult?

    init(_ run: @escaping () -> KeepResult) {
        DispatchQueue.global(qos: .userInitiated).async(group: group) { self.result = run() }
    }

    func then(_ f: @escaping (KeepResult) -> Void) { group.notify(queue: .main) { f(self.result!) } }

    func wait() -> KeepResult {
        group.wait()
        return result!
    }
}

// Hands the thumbnail from the decoding thread to the main thread, whichever side gets there first.
private final class ThumbBox {
    private let lock = NSLock()
    private var image: NSImage?
    private var taken = false
    weak var panel: MarkPanel?

    // True when the tile was drawn without waiting for this picture.
    func put(_ i: NSImage?) -> Bool {
        lock.lock(); defer { lock.unlock() }
        image = i
        return taken
    }

    func take() -> NSImage? {
        lock.lock(); defer { lock.unlock() }
        taken = true
        return image
    }
}

// The file's own picture, grey and small. ImageIO reads only as much as the thumbnail needs; nil for files without pixels.
func fileThumbnail(_ url: URL) -> NSImage? {
    let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageIfAbsent: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 96]
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
          let grey = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0,
                               space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
    let rect = CGRect(x: 0, y: 0, width: image.width, height: image.height)
    grey.setFillColor(gray: 1, alpha: 1)
    grey.fill(rect)
    grey.draw(image, in: rect)
    return grey.makeImage().map { NSImage(cgImage: $0, size: rect.size) }
}

func frontApp() -> (name: String?, bundleID: String?) {
    let app = NSWorkspace.shared.frontmostApplication
    return (app?.localizedName, app?.bundleIdentifier)
}

// Called on the main thread at the drop or the Service. Several files are one `taste add` and one tile.
func keepFilesAsync(_ urls: [URL], via: String) {
    let t0 = Date()
    let front = frontApp()
    let source = sourceMoment(app: front.name, bundleID: front.bundleID, files: urls, appEnv)
    let keeping = Keeping { keepFiles(urls, simulate: false, via: via, source: source, appEnv) }
    let tile = Confirmation(since: t0, via: via, files: urls, ui: true)
    keeping.then { tile.settle($0) }
}

func keepTextAsync(_ text: String, via: String) {
    let t0 = Date()
    let front = frontApp()
    let source = sourceMoment(app: front.name, bundleID: front.bundleID, appEnv)
    let keeping = Keeping { keepText(text, via: via, source: source, appEnv) }
    let tile = Confirmation(since: t0, via: via, ui: true)
    keeping.then { tile.settle($0) }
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
