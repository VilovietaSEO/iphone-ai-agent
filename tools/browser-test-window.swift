import AppKit
import ApplicationServices
import Darwin
import Foundation

@main struct BrowserTestWindow {
    @MainActor static func main() async {
        // A parent crash closes both pipes. Loss of the reporting pipe must
        // not stop the helper from reaching EOF-driven browser cleanup.
        signal(SIGPIPE, SIG_IGN)
        let args = CommandLine.arguments
        let supported = ["com.apple.Safari", "com.google.Chrome", "com.operasoftware.Opera", "com.operasoftware.OperaGX"]
        guard args.count == 3, supported.contains(args[1]),
              let url = URL(string: args[2]), url.scheme == "http", url.host == "127.0.0.1",
              url.port != nil, url.user == nil, url.password == nil,
              URLComponents(url: url, resolvingAgainstBaseURL: false)?.query == nil,
              url.fragment == nil, UUID(uuidString: String(url.path.dropFirst())) != nil,
              AXIsProcessTrusted(),
              let session = CGSessionCopyCurrentDictionary() as? [String: Any],
              session["kCGSSessionOnConsoleKey"] as? Bool == true,
              session["kCGSSessionUserIDKey"] as? UInt32 == geteuid(),
              session["CGSSessionScreenIsLocked"] as? Bool != true,
              NSRunningApplication.runningApplications(withBundleIdentifier: args[1]).isEmpty else {
            report("blocked", "test_window_preflight_failed")
            return
        }
        let locations = Set(NSWorkspace.shared.urlsForApplications(withBundleIdentifier: args[1])
            .map { $0.resolvingSymlinksInPath().standardizedFileURL })
        guard locations.count == 1, let location = locations.first else {
            report("blocked", "test_browser_installation_ambiguous")
            return
        }

        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        config.createsNewApplicationInstance = true
        config.promptsUserIfNeeded = false
        do {
            let app = try await NSWorkspace.shared.open([url], withApplicationAt: location, configuration: config)
            guard app.bundleIdentifier == args[1], app.bundleURL?.resolvingSymlinksInPath().standardizedFileURL == location else {
                report("unknown", "test_browser_launch_identity_unconfirmed")
                return
            }
            report("launched")
            // EOF also arrives when the parent exits unexpectedly.
            await Task.detached { _ = FileHandle.standardInput.readDataToEndOfFile() }.value
            if !app.isTerminated { _ = app.terminate() }
            for _ in 0..<40 {
                if app.isTerminated {
                    report("closed")
                    return
                }
                try? await Task.sleep(for: .milliseconds(200))
            }
            report("unknown", "test_browser_cleanup_unconfirmed")
        } catch {
            report("unknown", "test_browser_launch_unconfirmed")
        }
    }

    static func report(_ status: String, _ reason: String? = nil) {
        var value = ["status": status]
        if let reason { value["reason"] = reason }
        guard let json = try? JSONSerialization.data(withJSONObject: value) else { return }
        let line = json + Data([10])
        _ = line.withUnsafeBytes { bytes in
            Darwin.write(STDOUT_FILENO, bytes.baseAddress, bytes.count)
        }
    }
}
