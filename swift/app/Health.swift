import Foundation

// The daemon's /health, read only to pick the menu-bar icon state. The numbers are never shown (DR-23).
struct DaemonHealth {
    var paused = false
    var developing = 0
    var failedRecent = 0
    var stuck = 0
    var needsAttention: Bool { stuck > 0 || failedRecent > 0 }

    static func parse(_ data: Data) -> DaemonHealth? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any], obj["ok"] as? Bool == true else { return nil }
        func int(_ v: Any?) -> Int { (v as? NSNumber)?.intValue ?? 0 }
        var h = DaemonHealth()
        h.paused = (obj["paused"] as? Bool) ?? false
        h.developing = int(obj["developing"])
        h.failedRecent = int(obj["failed_recent"])
        h.stuck = int((obj["queue"] as? [String: Any])?["stuck"])
        return h
    }
}

func daemonPort(_ env: [String: String]) -> Int? {
    let file = stateDir(env).appendingPathComponent("daemon.json")
    if let data = try? Data(contentsOf: file),
       let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
       let port = (obj["port"] as? NSNumber)?.intValue { return port }
    if let p = env["TASTE_PORT"], let n = Int(p) { return n }
    return nil
}

func fetchHealth(_ env: [String: String], _ done: @escaping (DaemonHealth?) -> Void) {
    guard let port = daemonPort(env), let url = URL(string: "http://127.0.0.1:\(port)/health") else { return done(nil) }
    var req = URLRequest(url: url)
    req.timeoutInterval = 1.5
    req.cachePolicy = .reloadIgnoringLocalCacheData
    URLSession.shared.dataTask(with: req) { data, _, _ in
        done(data.flatMap(DaemonHealth.parse))
    }.resume()
}
