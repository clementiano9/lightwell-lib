import AppKit
import Carbon.HIToolbox
import CoreGraphics

// Spike S1 (risk A1): can an ad-hoc-signed agent launched by LaunchServices capture other apps' windows with
// /usr/sbin/screencapture and no Screen Recording dialog? Usage: s1-agent <result.json> <auto|interactive> [x,y,w,h]
setbuf(stdout, nil)
let argv = CommandLine.arguments
let outPath = argv.count > 1 ? argv[1] : NSTemporaryDirectory() + "s1-result.json"
let mode = argv.count > 2 ? argv[2] : "auto"
let region = argv.count > 3 ? argv[3] : "300,300,200,200"

var result: [String: Any] = ["mode": mode, "pid": getpid()]
result["preflight_screen_capture"] = CGPreflightScreenCaptureAccess()

var hotkey: EventHotKeyRef?
let status = RegisterEventHotKey(UInt32(kVK_ANSI_K), UInt32(controlKey | cmdKey), EventHotKeyID(signature: OSType(0x4C57454C), id: 1), GetApplicationEventTarget(), 0, &hotkey)
result["hotkey_status"] = Int(status)

func stats(_ path: String) -> [String: Any] {
    guard let rep = NSBitmapImageRep(data: (try? Data(contentsOf: URL(fileURLWithPath: path))) ?? Data()) else { return ["decoded": false] }
    var sum = 0.0, sumSq = 0.0, n = 0.0
    var center: [Int] = [0, 0, 0]
    for y in stride(from: 0, to: rep.pixelsHigh, by: max(1, rep.pixelsHigh / 40)) {
        for x in stride(from: 0, to: rep.pixelsWide, by: max(1, rep.pixelsWide / 40)) {
            guard let c = rep.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { continue }
            let l = 0.2126 * c.redComponent + 0.7152 * c.greenComponent + 0.0722 * c.blueComponent
            sum += l; sumSq += l * l; n += 1
        }
    }
    if let c = rep.colorAt(x: rep.pixelsWide / 2, y: rep.pixelsHigh / 2)?.usingColorSpace(.sRGB) {
        center = [Int(c.redComponent * 255), Int(c.greenComponent * 255), Int(c.blueComponent * 255)]
    }
    let mean = n > 0 ? sum / n : 0
    return ["decoded": true, "px": [rep.pixelsWide, rep.pixelsHigh], "luma_variance": n > 0 ? sumSq / n - mean * mean : 0, "center_rgb": center]
}

let png = NSTemporaryDirectory() + "s1-capture-\(getpid()).png"
let t0 = Date()
let p = Process()
p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
p.arguments = mode == "interactive" ? ["-i", "-x", png] : ["-x", "-R", region, png]
let errPipe = Pipe()
p.standardError = errPipe
try? p.run()
p.waitUntilExit()
result["screencapture_exit"] = Int(p.terminationStatus)
result["screencapture_stderr"] = String(data: errPipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
result["capture_ms"] = Int(Date().timeIntervalSince(t0) * 1000)
result["file_bytes"] = (try? FileManager.default.attributesOfItem(atPath: png)[.size] as? Int) ?? 0
if (result["file_bytes"] as? Int ?? 0) > 0 { result["pixels"] = stats(png) }
result["png"] = png

let data = (try? JSONSerialization.data(withJSONObject: result, options: [.sortedKeys, .prettyPrinted])) ?? Data()
try? data.write(to: URL(fileURLWithPath: outPath))
