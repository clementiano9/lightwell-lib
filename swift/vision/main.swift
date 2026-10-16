import AppKit
import CoreText
import Foundation
import ImageIO
import NaturalLanguage
import UniformTypeIdentifiers
import Vision

let toolVersion = "0.1.0"

func emit(_ object: Any) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys, .withoutEscapingSlashes]),
          let text = String(data: data, encoding: .utf8) else { return }
    print(text)
}

func fail(_ code: Int32, _ message: String) -> Never {
    emit(["error": message])
    exit(code)
}

func requireFile(_ path: String) -> URL {
    guard FileManager.default.fileExists(atPath: path) else { fail(3, "not_found") }
    return URL(fileURLWithPath: path)
}

func performVision(_ url: URL, _ request: VNRequest) {
    let handler = VNImageRequestHandler(url: url, options: [:])
    do {
        try handler.perform([request])
    } catch {
        fail(1, "vision_failed: \(error.localizedDescription)")
    }
}

func decimal(_ value: Double, _ places: Int) -> NSDecimalNumber { NSDecimalNumber(string: String(format: "%.\(places)f", value)) }

func runOCR(_ path: String) {
    let url = requireFile(path)
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    performVision(url, request)
    var lines: [[String: Any]] = []
    for observation in request.results ?? [] {
        guard let top = observation.topCandidates(1).first else { continue }
        let box = observation.boundingBox
        lines.append([
            "text": top.string,
            "conf": decimal(Double(top.confidence), 3),
            "box": [decimal(box.minX, 4), decimal(box.minY, 4), decimal(box.width, 4), decimal(box.height, 4)],
        ])
    }
    let text = lines.compactMap { $0["text"] as? String }.joined(separator: "\n")
    emit(["text": text, "lines": lines])
}

func runClassify(_ path: String) {
    let url = requireFile(path)
    let request = VNClassifyImageRequest()
    performVision(url, request)
    let labels = (request.results ?? [])
        .filter { $0.confidence >= 0.02 }
        .sorted { $0.confidence > $1.confidence }
        .prefix(25)
        .map { ["label": $0.identifier, "conf": decimal(Double($0.confidence), 3)] as [String: Any] }
    emit(["labels": Array(labels)])
}

func runFeaturePrint(_ path: String) {
    let url = requireFile(path)
    let request = VNGenerateImageFeaturePrintRequest()
    performVision(url, request)
    guard let observation = request.results?.first else { fail(1, "no_featureprint") }
    emit(["dims": observation.elementCount, "data_b64": observation.data.base64EncodedString()])
}

func runEmbedText(_ text: String) {
    guard let embedding = NLEmbedding.sentenceEmbedding(for: .english) else { fail(5, "unavailable") }
    guard let vector = embedding.vector(for: text) else { fail(1, "no_vector") }
    let floats = vector.map { Float($0) }
    let data = floats.withUnsafeBufferPointer { Data(buffer: $0) }
    emit(["dims": floats.count, "data_b64": data.base64EncodedString()])
}

// A long-lived form of embed-text for the daemon: one JSON string per input line, one JSON object per output line.
// The model loads once, so a warm call costs a few milliseconds instead of a process start.
func runEmbedServe() {
    guard let embedding = NLEmbedding.sentenceEmbedding(for: .english) else { fail(5, "unavailable") }
    while let line = readLine(strippingNewline: true) {
        guard let data = line.data(using: .utf8),
              let text = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) as? String,
              let vector = embedding.vector(for: text) else {
            emit(["error": "no_vector"])
            fflush(stdout)
            continue
        }
        let floats = vector.map { Float($0) }
        let bytes = floats.withUnsafeBufferPointer { Data(buffer: $0) }
        emit(["dims": floats.count, "data_b64": bytes.base64EncodedString()])
        fflush(stdout)
    }
}

func runRenderText(_ args: [String]) {
    guard args.count >= 2 else { fail(2, "usage: render-text <text> <out.png> [--w 800 --h 300 --pct 12]") }
    var width = 800, height = 300
    var pct = 12.0
    var index = 2
    while index + 1 < args.count {
        switch args[index] {
        case "--w": width = Int(args[index + 1]) ?? width
        case "--h": height = Int(args[index + 1]) ?? height
        case "--pct": pct = Double(args[index + 1]) ?? pct
        default: fail(2, "unknown option \(args[index])")
        }
        index += 2
    }
    let lines = args[0].replacingOccurrences(of: "\\n", with: "\n").components(separatedBy: "\n")
    let fontSize = CGFloat(height) * CGFloat(pct) / 100
    let font = CTFontCreateWithName("HelveticaNeue-Bold" as CFString, fontSize, nil)
    let space = CGColorSpaceCreateDeviceRGB()
    guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
        fail(1, "context_failed")
    }
    context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    let attributes: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: CGColor(red: 0, green: 0, blue: 0, alpha: 1),
    ]
    let lineHeight = fontSize * 1.35
    let blockHeight = lineHeight * CGFloat(lines.count)
    var baseline = (CGFloat(height) + blockHeight) / 2 - lineHeight + (lineHeight - fontSize) / 2
    for line in lines {
        let ctLine = CTLineCreateWithAttributedString(NSAttributedString(string: line, attributes: attributes))
        let bounds = CTLineGetBoundsWithOptions(ctLine, [])
        context.textPosition = CGPoint(x: (CGFloat(width) - bounds.width) / 2 - bounds.minX, y: baseline)
        CTLineDraw(ctLine, context)
        baseline -= lineHeight
    }
    guard let image = context.makeImage(),
          let destination = CGImageDestinationCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        fail(1, "write_failed")
    }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { fail(1, "write_failed") }
    emit(["path": args[1], "w": width, "h": height])
}

let arguments = Array(CommandLine.arguments.dropFirst())
guard let command = arguments.first else { fail(2, "usage: lightwell-vision <version|ocr|classify|featureprint|embed-text|transcribe|render-text>") }
let rest = Array(arguments.dropFirst())

switch command {
case "version":
    print("lightwell-vision \(toolVersion)")
case "ocr":
    guard let path = rest.first else { fail(2, "usage: ocr <img>") }
    runOCR(path)
case "classify":
    guard let path = rest.first else { fail(2, "usage: classify <img>") }
    runClassify(path)
case "featureprint":
    guard let path = rest.first else { fail(2, "usage: featureprint <img>") }
    runFeaturePrint(path)
case "embed-text":
    if rest.first == "--serve" {
        runEmbedServe()
    } else {
        guard let text = rest.first else { fail(2, "usage: embed-text <text> | embed-text --serve") }
        runEmbedText(text)
    }
case "transcribe":
    runTranscribe(rest)
case "render-text":
    runRenderText(rest)
default:
    fail(2, "unknown command \(command)")
}
