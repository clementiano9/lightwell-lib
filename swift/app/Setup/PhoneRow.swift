import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation

// The phone row: the watched folders and a QR code for the Shortcut link (`phone.shortcut_url`).
// The row's state comes from the CLI. The QR is drawn while the row is not done, so a phone can get the Shortcut from the screen.
enum PhoneRow {
    static func apply(_ m: inout RowModel, _ row: SetupRow) {
        m.notes = folderLines(row)
        let url = row.string("shortcut_url")
        let done = row.state == .ok
        let prompt = "Paste your Shortcut's iCloud link here"
        if let url = url {
            if !done { m.qrURL = url }
            if !done { m.notes.append("Scan the code with your phone to get the Shortcut.") }
        } else {
            m.notes.append(prompt)
        }
        m.field = FieldSpec(id: "phone_inbox.shortcut_url", placeholder: prompt, value: url ?? "")
        if let a = row.action, a.kind == "open", let t = a.target {
            m.buttons = [ButtonSpec(id: "phone_inbox.open", title: a.label, enabled: true, action: SetupModel.openAction(t))]
        } else if let url = url, !done {
            m.buttons = [ButtonSpec(id: "phone_inbox.copy_link", title: "Copy Shortcut link", enabled: true, action: .copy(url, done: "Copied the Shortcut link."))]
        }
        m.buttons.append(ButtonSpec(id: "phone_inbox.save_link", title: "Save", enabled: true, action: .saveShortcut))
        if url != nil { m.buttons.append(ButtonSpec(id: "phone_inbox.clear_link", title: "Remove link", enabled: true, action: .cli(["setup", "shortcut-url", "--clear"]))) }
    }

    static func folderLines(_ row: SetupRow) -> [String] {
        guard let folders = row.extra["folders"] as? [[String: Any]] else { return [] }
        return folders.map { f in
            guard let path = f["path"] as? String else { return "Not watched in this run" }
            let status = f["status"] as? String ?? "missing"
            let words: String
            switch status {
            case "ok": words = "ready"
            case "blocked": words = "macOS blocks it"
            default: words = "not created yet"
            }
            let waiting = (f["waiting"] as? Int).map { $0 > 0 ? ", \($0) waiting" : "" } ?? ""
            return "\(tildePath(path)): \(words)\(waiting)"
        }
    }

    static func tildePath(_ path: String) -> String {
        let home = NSHomeDirectory()
        return path.hasPrefix(home + "/") ? "~" + path.dropFirst(home.count) : path
    }
}

enum QRCode {
    private static let context = CIContext(options: [.useSoftwareRenderer: true])

    // Black modules on white with a four-module quiet zone, drawn with sharp edges at `scale` pixels per module.
    static func image(for text: String, scale: CGFloat = 6) -> CGImage? {
        guard !text.isEmpty else { return nil }
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let code = filter.outputImage else { return nil }
        let sized = code.samplingNearest().transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        let pad = 4 * scale
        let canvas = sized.extent.insetBy(dx: -pad, dy: -pad)
        let white = CIImage(color: .white).cropped(to: canvas)
        return context.createCGImage(sized.composited(over: white), from: canvas)
    }

    static func decode(_ image: CGImage) -> String? {
        guard let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: context, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh]) else { return nil }
        let features = detector.features(in: CIImage(cgImage: image))
        return features.compactMap { ($0 as? CIQRCodeFeature)?.messageString }.first
    }
}
