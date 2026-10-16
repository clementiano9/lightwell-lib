import AppKit

// The "Keep in Lightwell" Service (NSServices in Info.plist). Files go in with --via finder, selected text with --via hotkey.
// The text is whatever the other app handed over on the pasteboard; nothing is read from that app directly.
final class ServicesProvider: NSObject {
    @objc func keepInLightwell(_ pboard: NSPasteboard, userData: String, error: AutoreleasingUnsafeMutablePointer<NSString>) {
        let files = (pboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]) ?? []
        if !files.isEmpty {
            keepFilesAsync(files, via: "finder")
            return
        }
        if let s = pboard.string(forType: .string), !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            keepTextAsync(s, via: "hotkey")
            return
        }
        error.pointee = "Nothing to keep."
    }
}
