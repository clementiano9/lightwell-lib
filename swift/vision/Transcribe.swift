import AVFoundation
import Foundation
import Speech

// On-device transcription with SpeechTranscriber (macOS 26). Spike S2: no authorization prompt, works from launchd and offline.
// SFSpeechRecognizer is deliberately not used: it prompts for Speech Recognition permission under the helper's own identity.
// Exit codes: 0 ok, 3 file missing, 4 audio unreadable, 5 speech unavailable (also the locale model not installed), 1 other failure, 7 timeout.

private struct TranscribeOptions {
    var path: String?
    var locale = ProcessInfo.processInfo.environment["LIGHTWELL_SPEECH_LOCALE"] ?? "en-US"
    var installModel = false
    var status = false
}

private func parseTranscribeArgs(_ args: [String]) -> TranscribeOptions {
    var options = TranscribeOptions()
    var index = 0
    while index < args.count {
        switch args[index] {
        case "--locale":
            guard index + 1 < args.count else { fail(2, "usage: transcribe <audio> [--locale en-US] [--install-model] | transcribe --status") }
            options.locale = args[index + 1]
            index += 1
        case "--install-model": options.installModel = true
        case "--status": options.status = true
        default:
            if args[index].hasPrefix("--") { fail(2, "unknown option \(args[index])") }
            options.path = args[index]
        }
        index += 1
    }
    return options
}

private func normalized(_ identifier: String) -> String { identifier.replacingOccurrences(of: "_", with: "-").lowercased() }

private func joinSegments(_ segments: [String]) -> String {
    var text = ""
    for segment in segments {
        if let last = text.last, !last.isWhitespace, let first = segment.first, !first.isWhitespace { text += " " }
        text += segment
    }
    return text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
}

@available(macOS 26.0, *)
private func transcribeMain(_ options: TranscribeOptions, started: Date) async -> Int32 {
    func out(_ object: [String: Any]) {
        var withTime = object
        withTime["ms"] = Int(Date().timeIntervalSince(started) * 1000)
        emit(withTime)
    }
    let wanted = normalized(options.locale)
    let transcriber = SpeechTranscriber(locale: Locale(identifier: options.locale), transcriptionOptions: [], reportingOptions: [], attributeOptions: [])
    let supported = await SpeechTranscriber.supportedLocales.map { normalized($0.identifier) }
    var installed = await SpeechTranscriber.installedLocales.map { normalized($0.identifier) }
    let isSupported = supported.contains(wanted)
    let available = SpeechTranscriber.isAvailable && isSupported

    if options.status {
        out(["available": available, "locale": options.locale, "supported": isSupported, "model_installed": installed.contains(wanted), "on_device": true])
        return 0
    }
    guard available else {
        out(["error": "speech-unavailable", "reason": isSupported ? "framework" : "locale-unsupported", "locale": options.locale])
        return 5
    }
    if !installed.contains(wanted) {
        guard options.installModel else {
            out(["error": "speech-unavailable", "reason": "model-not-installed", "locale": options.locale])
            return 5
        }
        do {
            if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
                try await request.downloadAndInstall()
            }
        } catch {
            out(["error": "speech-unavailable", "reason": "model-download-failed", "detail": "\(error)", "locale": options.locale])
            return 5
        }
        installed = await SpeechTranscriber.installedLocales.map { normalized($0.identifier) }
        if options.path == nil {
            out(["installed": installed.contains(wanted), "locale": options.locale])
            return installed.contains(wanted) ? 0 : 5
        }
    }
    guard let path = options.path else {
        out(["error": "usage: transcribe <audio> [--locale en-US] [--install-model] | transcribe --status"])
        return 2
    }
    guard FileManager.default.fileExists(atPath: path) else {
        out(["error": "not_found"])
        return 3
    }
    let file: AVAudioFile
    do {
        file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
    } catch {
        out(["error": "unreadable_audio", "detail": "\(error)"])
        return 4
    }
    do {
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let collector = Task { () -> [String] in
            var segments: [String] = []
            for try await result in transcriber.results { segments.append(String(result.text.characters)) }
            return segments
        }
        if let last = try await analyzer.analyzeSequence(from: file) {
            try await analyzer.finalizeAndFinish(through: last)
        } else {
            await analyzer.cancelAndFinishNow()
        }
        let text = joinSegments(try await collector.value)
        out(["text": text, "on_device": true, "engine": "speech-transcriber", "locale": options.locale])
        return 0
    } catch {
        out(["error": "analyzer_failed", "detail": "\(error)"])
        return 1
    }
}

func runTranscribe(_ args: [String]) -> Never {
    let options = parseTranscribeArgs(args)
    let started = Date()
    guard #available(macOS 26.0, *) else {
        emit(["error": "speech-unavailable", "reason": "macos-version"])
        exit(5)
    }
    DispatchQueue.global().asyncAfter(deadline: .now() + 110) {
        emit(["error": "timeout"])
        exit(7)
    }
    Task {
        let code = await transcribeMain(options, started: started)
        exit(code)
    }
    while true { RunLoop.main.run(mode: .default, before: .distantFuture) }
}
