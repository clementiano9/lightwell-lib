import Foundation

// Runs `<taste> daemon run --supervised` and keeps it alive (the M2 contract).
//   - Exit 7 means another daemon holds the state folder: show it, retry every 60 s, never loop.
//   - <state>/daemon.paused stops the daemon and keeps it stopped until the flag is gone.
//   - Any other exit restarts with a backoff of 1 s, 2 s, 4 s ... capped at 30 s.
// The daemon watches its own parent, so it also ends if this process is killed. Everything here runs on the main queue.

func logLine(_ s: String) {
    FileHandle.standardError.write(Data("lightwell: \(s)\n".utf8))
}

final class Supervisor {
    enum State: String {
        case idle, starting, running, paused, conflict, backoff, missingBinary
    }

    static let conflictRetry: TimeInterval = 60
    static let maxBackoff: TimeInterval = 30
    static let stableAfter: TimeInterval = 60

    private let env: [String: String]
    let pausedFlag: URL
    private(set) var failures = 0
    private(set) var state: State = .idle {
        didSet {
            if state == oldValue { return }
            daemonRunning = state == .running
            logLine("daemon \(state.rawValue)")
            onChange?(state)
        }
    }
    var onChange: ((State) -> Void)?

    private var child: Process?
    private var startedAt = Date()
    private var backoff: TimeInterval = 1
    private var retry: DispatchWorkItem?
    private var stopping = false
    private var terminating = false
    private var watcher: DispatchSourceFileSystemObject?
    private var tick: DispatchSourceTimer?

    var isPaused: Bool { FileManager.default.fileExists(atPath: pausedFlag.path) }
    var childPID: pid_t? { child?.isRunning == true ? child?.processIdentifier : nil }

    init(_ env: [String: String]) {
        self.env = env
        pausedFlag = stateDir(env).appendingPathComponent("daemon.paused")
    }

    func start() {
        let dir = stateDir(env)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let fd = open(dir.path, O_EVTONLY)
        if fd >= 0 {
            let src = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: [.write, .delete, .rename], queue: .main)
            src.setEventHandler { [weak self] in self?.reconcile() }
            src.setCancelHandler { close(fd) }
            src.resume()
            watcher = src
        }
        let t = DispatchSource.makeTimerSource(queue: .main)
        t.schedule(deadline: .now() + 1, repeating: 1)
        t.setEventHandler { [weak self] in self?.reconcile() }
        t.resume()
        tick = t
        reconcile()
    }

    func pause() {
        FileManager.default.createFile(atPath: pausedFlag.path, contents: Data())
        reconcile()
    }

    func resume() {
        try? FileManager.default.removeItem(at: pausedFlag)
        reconcile()
    }

    private func reconcile() {
        if stopping { return }
        if isPaused {
            retry?.cancel()
            retry = nil
            if let c = child, c.isRunning { terminate(c) } else { child = nil; state = .paused }
            return
        }
        if child != nil || retry != nil { return }
        launch()
    }

    private func schedule(after delay: TimeInterval) {
        retry?.cancel()
        let item = DispatchWorkItem { [weak self] in
            self?.retry = nil
            self?.reconcile()
        }
        retry = item
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
    }

    private func launch() {
        guard let bin = findTaste(env) else {
            logLine("the taste binary was not found; trying again in 30 s")
            state = .missingBinary
            schedule(after: Supervisor.maxBackoff)
            return
        }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: bin)
        p.arguments = ["daemon", "run", "--supervised", "--parent-pid", String(ProcessInfo.processInfo.processIdentifier)]
        p.environment = childEnvironment(env)
        p.standardInput = FileHandle.nullDevice
        if let log = openLog() {
            p.standardOutput = log
            p.standardError = log
        }
        p.terminationHandler = { [weak self] proc in
            DispatchQueue.main.async { self?.exited(proc) }
        }
        do {
            try p.run()
        } catch {
            logLine("could not start \(bin): \(error)")
            failures += 1
            state = .backoff
            schedule(after: nextDelay())
            return
        }
        child = p
        terminating = false
        startedAt = Date()
        state = .starting
        logLine("daemon pid \(p.processIdentifier)")
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self, weak p] in
            guard let self = self, let p = p, self.child === p, p.isRunning, self.state == .starting else { return }
            self.state = .running
        }
    }

    private func nextDelay() -> TimeInterval {
        let d = backoff
        backoff = min(Supervisor.maxBackoff, backoff * 2)
        return d
    }

    private func openLog() -> FileHandle? {
        let dir = logsDir(env)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let file = dir.appendingPathComponent("daemon.log")
        if !FileManager.default.fileExists(atPath: file.path) { FileManager.default.createFile(atPath: file.path, contents: nil) }
        guard let h = try? FileHandle(forWritingTo: file) else { return nil }
        h.seekToEndOfFile()
        return h
    }

    private func terminate(_ c: Process) {
        if terminating { return }
        terminating = true
        c.terminate()
        let pid = c.processIdentifier
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self, weak c] in
            if let c = c, c.isRunning, self?.child === c { kill(pid, SIGKILL) }
        }
    }

    private func exited(_ proc: Process) {
        guard child === proc else { return }
        child = nil
        terminating = false
        if stopping { return }
        let status = proc.terminationStatus
        logLine("daemon exited status \(status)")
        if isPaused {
            state = .paused
            return
        }
        if status == 7 {
            state = .conflict
            schedule(after: Supervisor.conflictRetry)
            return
        }
        if Date().timeIntervalSince(startedAt) > Supervisor.stableAfter {
            backoff = 1
            failures = 0
        }
        failures += 1
        state = .backoff
        schedule(after: nextDelay())
    }

    // Ends the daemon and waits up to 3 s for it. Called when the app quits.
    func shutdown() {
        stopping = true
        retry?.cancel()
        tick?.cancel()
        watcher?.cancel()
        guard let c = child, c.isRunning else { return }
        c.terminate()
        let pid = c.processIdentifier
        for _ in 0..<60 {
            if !c.isRunning { return }
            usleep(50_000)
        }
        kill(pid, SIGKILL)
    }
}
