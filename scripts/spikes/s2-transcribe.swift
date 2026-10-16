import AVFoundation
import Foundation
import Speech

// Spike S2: usage `s2-transcribe <analyzer|sfspeech|status> <audio> [locale]`; JSON on stdout.
let args = Array(CommandLine.arguments.dropFirst())
let engine = args.first ?? "status"
let path = args.count > 1 ? args[1] : ""
let localeId = args.count > 2 ? args[2] : "en-US"
let started = Date()

func emit(_ object: [String: Any]) {
    var out = object
    out["ms"] = Int(Date().timeIntervalSince(started) * 1000)
    out["engine"] = engine
    let data = try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys, .withoutEscapingSlashes])
    print(String(data: data, encoding: .utf8)!)
}

func authName(_ s: SFSpeechRecognizerAuthorizationStatus) -> String {
    switch s {
    case .notDetermined: return "notDetermined"
    case .denied: return "denied"
    case .restricted: return "restricted"
    case .authorized: return "authorized"
    @unknown default: return "unknown"
    }
}

func runAnalyzer(_ url: URL) async {
    let locale = Locale(identifier: localeId)
    let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [])
    let installed = await SpeechTranscriber.installedLocales.map { $0.identifier }
    let supported = await SpeechTranscriber.supportedLocales.map { $0.identifier }
    let localeInstalled = installed.contains { $0.replacingOccurrences(of: "_", with: "-") == localeId }
    if !localeInstalled && ProcessInfo.processInfo.environment["S2_ALLOW_DOWNLOAD"] == "1" {
        do {
            if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
                try await request.downloadAndInstall()
            }
        } catch {
            emit(["error": "asset_install_failed", "detail": "\(error)"])
            exit(1)
        }
    } else if !localeInstalled {
        emit(["error": "locale_not_installed", "installed": installed, "supported_count": supported.count])
        exit(5)
    }
    do {
        let file = try AVAudioFile(forReading: url)
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let collector = Task { () -> String in
            var text = ""
            for try await result in transcriber.results { text += String(result.text.characters) }
            return text
        }
        if let last = try await analyzer.analyzeSequence(from: file) {
            try await analyzer.finalizeAndFinish(through: last)
        } else {
            await analyzer.cancelAndFinishNow()
        }
        let text = try await collector.value
        emit(["text": text.trimmingCharacters(in: .whitespacesAndNewlines), "installed": installed])
    } catch {
        emit(["error": "analyzer_failed", "detail": "\(error)"])
        exit(1)
    }
}

func runSFSpeech(_ url: URL) {
    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeId)) else {
        emit(["error": "no_recognizer"])
        exit(5)
    }
    var status = SFSpeechRecognizer.authorizationStatus()
    let statusBefore = authName(status)
    if status == .notDetermined {
        let group = DispatchGroup()
        group.enter()
        SFSpeechRecognizer.requestAuthorization { newStatus in
            status = newStatus
            group.leave()
        }
        if group.wait(timeout: .now() + 20) == .timedOut {
            emit(["error": "auth_prompt_timeout", "status_before": statusBefore])
            exit(6)
        }
    }
    guard status == .authorized else {
        emit(["error": "not_authorized", "status_before": statusBefore, "status_after": authName(status)])
        exit(6)
    }
    let request = SFSpeechURLRecognitionRequest(url: url)
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = false
    var finished = false
    let onDevice = recognizer.supportsOnDeviceRecognition
    recognizer.recognitionTask(with: request) { result, error in
        if let result, result.isFinal {
            emit(["text": result.bestTranscription.formattedString, "on_device_supported": onDevice,
                  "status_before": statusBefore, "status_after": authName(status)])
            finished = true
        } else if let error {
            emit(["error": "recognition_failed", "detail": "\(error)", "on_device_supported": onDevice,
                  "status_before": statusBefore, "status_after": authName(status)])
            finished = true
        }
    }
    let deadline = Date().addingTimeInterval(60)
    while !finished && Date() < deadline { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.1)) }
    if !finished { emit(["error": "timeout"]) }
    exit(finished ? 0 : 7)
}

switch engine {
case "status":
    emit(["sf_auth": authName(SFSpeechRecognizer.authorizationStatus()),
          "sf_on_device": SFSpeechRecognizer(locale: Locale(identifier: localeId))?.supportsOnDeviceRecognition ?? false])
case "analyzer":
    guard FileManager.default.fileExists(atPath: path) else { emit(["error": "not_found"]); exit(3) }
    let sem = DispatchSemaphore(value: 0)
    Task { await runAnalyzer(URL(fileURLWithPath: path)); sem.signal() }
    while sem.wait(timeout: .now() + 0.05) == .timedOut { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
case "sfspeech":
    guard FileManager.default.fileExists(atPath: path) else { emit(["error": "not_found"]); exit(3) }
    runSFSpeech(URL(fileURLWithPath: path))
default:
    emit(["error": "usage"])
    exit(2)
}
