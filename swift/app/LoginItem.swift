import Foundation
import ServiceManagement

// The login item is on by default at the first launch of the installed app, once. After that the owner's choice in
// System Settings stands: the app never registers again and never opens System Settings. SC7 runs never touch it.
enum LoginItem {
    private static let appliedKey = "loginItemDefaultApplied"

    private static var isInstalledApp: Bool { Bundle.main.bundleURL.pathExtension == "app" }

    static func registerByDefault(_ env: [String: String]) {
        if isSandboxRun(env) || !isInstalledApp { return }
        let defaults = UserDefaults.standard
        if defaults.bool(forKey: appliedKey) { return }
        defaults.set(true, forKey: appliedKey)
        let service = SMAppService.mainApp
        guard service.status == .notRegistered else { return }
        do { try service.register() } catch { logLine("login item not registered: \(error.localizedDescription)") }
    }

    // `Lightwell --unregister-login-item`. Returns the line to print.
    static func unregister(_ env: [String: String]) -> String {
        if isSandboxRun(env) { return "login item skipped (TASTE_HOME or TASTE_STATE is set)" }
        guard isInstalledApp else { return "login item skipped (not running from an app bundle)" }
        UserDefaults.standard.set(true, forKey: appliedKey)
        let service = SMAppService.mainApp
        guard service.status == .enabled || service.status == .requiresApproval else { return "login item was not registered" }
        do {
            try service.unregister()
            return "login item removed"
        } catch {
            return "login item not removed: \(error.localizedDescription)"
        }
    }
}
