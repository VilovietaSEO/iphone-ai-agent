import AppKit
import ApplicationServices
import CoreGraphics
import CryptoKit
import Darwin
import Foundation
import IOKit
import ScreenCaptureKit

private typealias Record = [String: Any]

private struct Blocked: Error {
    let reason: String
    init(_ reason: String) { self.reason = reason }
}

private struct Unknown: Error {
    let reason: String
    init(_ reason: String) { self.reason = reason }
}

private func confirmed(_ value: Any) -> Record { ["status": "confirmed", "value": value] }

private func foregroundSession() -> Record? {
    let root = IORegistryGetRootEntry(kIOMainPortDefault)
    guard root != IO_OBJECT_NULL else { return nil }
    defer { IOObjectRelease(root) }
    var data: Unmanaged<CFMutableDictionary>?
    guard IORegistryEntryCreateCFProperties(root, &data, kCFAllocatorDefault, 0) == KERN_SUCCESS,
          let console = data?.takeRetainedValue() as? Record,
          console["IOConsoleLocked"] as? Bool == false,
          let users = console["IOConsoleUsers"] as? [Record] else { return nil }
    let active = users.filter { $0["kCGSSessionOnConsoleKey"] as? Bool == true }
    return active.count == 1 ? active.first : nil
}

private func epoch() throws -> String {
    let uid = geteuid()
    // The device owner can remain stale after switching users. Match the native
    // graphical session to a current foreground and lock snapshot instead.
    guard uid > 0, let console = foregroundSession(),
          console["kCGSSessionUserIDKey"] as? UInt32 == uid,
          console["kCGSessionLoginDoneKey"] as? Bool == true,
          let session = CGSessionCopyCurrentDictionary() as? Record,
          session["kCGSSessionOnConsoleKey"] as? Bool == true,
          session["kCGSSessionUserIDKey"] as? UInt32 == uid,
          session["kCGSessionLoginDoneKey"] as? Bool == true,
          session["CGSSessionScreenIsLocked"] as? Bool != true,
          let identity = session["CGSSessionUniqueSessionUUID"] as? String, !identity.isEmpty,
          console["CGSSessionUniqueSessionUUID"] as? String == identity else {
        throw Blocked("owner_console_unavailable")
    }
    return identity
}

private func checkSession(_ expected: String, accessibility: Bool = false, capture: Bool = false) throws {
    guard try epoch() == expected else { throw Blocked("stale_desktop_session") }
    if accessibility && !AXIsProcessTrusted() { throw Blocked("accessibility_required") }
    if capture && !CGPreflightScreenCaptureAccess() { throw Blocked("screen_recording_required") }
}

private func appID(_ value: Any?) throws -> String {
    guard let id = value as? String, id.count <= 180,
          id.range(of: #"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$"#, options: .regularExpression) != nil else {
        throw Blocked("invalid_app")
    }
    return id
}

private func appInstallation(_ id: String) -> [URL] {
    NSWorkspace.shared.urlsForApplications(withBundleIdentifier: id)
        .map { $0.resolvingSymlinksInPath().standardizedFileURL }
        .filter { Bundle(url: $0)?.bundleIdentifier == id }
        .reduce(into: [URL]()) { if !$0.contains($1) { $0.append($1) } }
}

private func appIdentity(_ url: URL) throws -> String {
    let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
    guard let device = attributes[.systemNumber] as? NSNumber,
          let inode = attributes[.systemFileNumber] as? NSNumber else {
        throw Blocked("app_identity_unavailable")
    }
    let source = "\(url.path):\(device):\(inode)"
    return SHA256.hash(data: Data(source.utf8)).map { String(format: "%02x", $0) }.joined()
}

private func processes(_ id: String) -> [NSRunningApplication] {
    NSWorkspace.shared.runningApplications.filter { !$0.isTerminated && $0.bundleIdentifier == id }
}

private func processIdentity(_ app: NSRunningApplication) -> Record? {
    guard let started = app.launchDate?.timeIntervalSince1970 else { return nil }
    return ["pid": Int(app.processIdentifier), "started": started]
}

private func inventory(_ id: String) -> Record {
    let urls = appInstallation(id)
    let apps = processes(id)
    var result: Record = [
        "bundle": id, "installed": !urls.isEmpty, "runningInSession": !apps.isEmpty,
        "frontmost": apps.contains { $0.isActive },
        "usableInSession": apps.count == 1 && apps[0].activationPolicy == .regular && !windows(apps[0]).isEmpty,
        "ambiguous": urls.count > 1 || apps.count > 1,
        "process": apps.count == 1 ? (processIdentity(apps[0]) as Any? ?? NSNull()) : NSNull(),
    ]
    if urls.count == 1 { result["identity"] = try? appIdentity(urls[0]) }
    return result
}

private func boundsArray(_ rect: CGRect) -> [Double] {
    [rect.minX, rect.minY, rect.width, rect.height].map(Double.init)
}

private func windows(_ app: NSRunningApplication) -> [Record] {
    guard let bundle = app.bundleIdentifier, let process = processIdentity(app),
          let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [Record] else { return [] }
    return list.compactMap { item in
        guard item[kCGWindowOwnerPID as String] as? Int32 == app.processIdentifier,
              item[kCGWindowLayer as String] as? Int == 0,
              let number = item[kCGWindowNumber as String] as? UInt32,
              let data = item[kCGWindowBounds as String] as? [String: Double],
              let rect = CGRect(dictionaryRepresentation: data as CFDictionary),
              rect.width > 0, rect.height > 0 else { return nil }
        return ["bundle": bundle, "pid": process["pid"]!, "started": process["started"]!,
                "window": number, "bounds": boundsArray(rect)]
    }.prefix(20).map { $0 }
}

private struct Target {
    let app: NSRunningApplication
    let window: UInt32
    let bounds: CGRect
}

private func target(_ request: Record, focused: Bool = false) throws -> Target {
    guard let data = request["target"] as? Record else { throw Blocked("stale_target") }
    let id = try appID(data["bundle"])
    let apps = processes(id)
    guard apps.count == 1, let app = apps.first, !app.isHidden,
          let pid = data["pid"] as? Int32, app.processIdentifier == pid,
          let started = data["started"] as? Double, app.launchDate?.timeIntervalSince1970 == started else {
        throw Blocked("stale_app_process")
    }
    guard let window = data["window"] as? UInt32, let bounds = data["bounds"] as? [Double], bounds.count == 4,
          windows(app).contains(where: { $0["window"] as? UInt32 == window && $0["bounds"] as? [Double] == bounds }) else {
        throw Blocked("stale_window_geometry")
    }
    if focused && NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
        throw Blocked("desktop_target_not_frontmost")
    }
    return Target(app: app, window: window, bounds: CGRect(x: bounds[0], y: bounds[1], width: bounds[2], height: bounds[3]))
}

private func attribute(_ node: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(node, name as CFString, &value) == .success ? value : nil
}

private func element(_ raw: CFTypeRef?) -> AXUIElement? {
    guard let raw, CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
    return (raw as! AXUIElement)
}

private func axBounds(_ node: AXUIElement) -> CGRect? {
    guard let position = attribute(node, kAXPositionAttribute), CFGetTypeID(position) == AXValueGetTypeID(),
          let extent = attribute(node, kAXSizeAttribute), CFGetTypeID(extent) == AXValueGetTypeID() else { return nil }
    var point = CGPoint.zero
    var size = CGSize.zero
    guard AXValueGetValue(position as! AXValue, .cgPoint, &point),
          AXValueGetValue(extent as! AXValue, .cgSize, &size) else { return nil }
    return CGRect(origin: point, size: size)
}

private func axWindow(_ target: Target, focused: Bool = false) throws -> (AXUIElement, AXUIElement) {
    let app = AXUIElementCreateApplication(target.app.processIdentifier)
    AXUIElementSetMessagingTimeout(app, 0.6)
    let matches = (attribute(app, kAXWindowsAttribute) as? [AXUIElement] ?? []).filter {
        axBounds($0) == target.bounds
    }
    guard matches.count == 1, let window = matches.first else { throw Blocked("accessible_window_unavailable_or_ambiguous") }
    if focused && element(attribute(app, kAXFocusedWindowAttribute)).map({ CFEqual($0, window) }) != true {
        throw Blocked("stale_focused_window")
    }
    return (app, window)
}

private func role(_ item: AXUIElement) -> String { attribute(item, kAXRoleAttribute) as? String ?? "" }

private func secure(_ node: AXUIElement) -> Bool {
    let subrole = attribute(node, kAXSubroleAttribute) as? String ?? ""
    return subrole == (kAXSecureTextFieldSubrole as String) || role(node) == (kAXSecureTextFieldSubrole as String)
}

private func control(_ node: AXUIElement, path: [Int]) -> Record? {
    guard !secure(node) else { return nil }
    var actions: CFArray?
    AXUIElementCopyActionNames(node, &actions)
    let presses = (actions as? [String] ?? []).contains(kAXPressAction as String)
    var result: Record = ["path": path, "role": role(node), "press": presses]
    // Titles and labels only. Values, URLs, selected text, and secure entry are excluded.
    for (key, name) in [("title", kAXTitleAttribute), ("label", kAXDescriptionAttribute)] {
        if let title = attribute(node, name) as? String {
            result[key] = String(title.prefix(100))
        }
    }
    if let rect = axBounds(node), rect.width > 0, rect.height > 0 { result["bounds"] = boundsArray(rect) }
    return result
}

private let browserBundles: Set<String> = [
    "com.apple.Safari", "com.google.Chrome", "com.operasoftware.Opera", "com.operasoftware.OperaGX",
]

private func controlDepth(_ bundle: String) -> Int { browserBundles.contains(bundle) ? 16 : 4 }

private func controlChildren(_ node: AXUIElement, startingAt: Int = 0, limit: Int = 16) -> [AXUIElement] {
    var children: CFArray?
    guard AXUIElementCopyAttributeValues(node, kAXChildrenAttribute as CFString, startingAt, limit, &children) == .success else {
        return []
    }
    return children as? [AXUIElement] ?? []
}

private func observe(_ window: AXUIElement, bundle: String) -> [Record] {
    typealias Entry = (element: AXUIElement, path: [Int])
    let browser = browserBundles.contains(bundle)
    let deadline = ProcessInfo.processInfo.systemUptime + 2
    let maximumDepth = controlDepth(bundle)
    let maximumControls = browser ? 48 : 24
    var pending: [Entry] = [(window, [])]
    var result: [Record] = []
    var head = 0
    var visited = 0
    var onPage = false

    while head < pending.count, visited < 220, ProcessInfo.processInfo.systemUptime < deadline {
        let (node, path) = pending[head]
        head += 1
        visited += 1
        guard var item = control(node, path: path) else { continue }

        if browser && !onPage && item["role"] as? String == "AXWebArea" {
            // Keep the real root and paths. Give the page budget to the page, not the tab strip.
            onPage = true
            result = Array(result.prefix(1))
            pending.removeAll(keepingCapacity: true)
            head = 0
        }
        // Browser text nodes can carry their visible text in AXValue, unlike input controls.
        if onPage && item["role"] as? String == "AXStaticText", (item["label"] as? String)?.isEmpty != false,
           let visible = attribute(node, kAXValueAttribute) as? String, !visible.isEmpty {
            item["label"] = String(visible.prefix(100))
        }
        let relevant = !onPage || (item["title"] as? String)?.isEmpty == false || (item["label"] as? String)?.isEmpty == false ||
            item["press"] as? Bool == true || item["role"] as? String == "AXWebArea"
        if relevant && result.count < maximumControls { result.append(item) }
        if result.count >= maximumControls && (!browser || onPage) { break }

        if path.count < maximumDepth {
            let children = controlChildren(node)
            pending.append(contentsOf: children.enumerated().map { ($0.element, path + [$0.offset]) })
        }
    }
    return result
}

private func resolvedControl(_ window: AXUIElement, expected: Record, bundle: String) throws -> AXUIElement {
    guard let path = expected["path"] as? [Int], path.count <= controlDepth(bundle) else { throw Blocked("stale_control") }
    var node = window
    for index in path {
        guard !secure(node), (0..<16).contains(index),
              let child = controlChildren(node, startingAt: index, limit: 1).first else { throw Blocked("stale_control") }
        node = child
    }
    guard let current = control(node, path: path),
          NSDictionary(dictionary: current).isEqual(to: expected), current["press"] as? Bool == true else {
        throw Blocked("stale_control")
    }
    return node
}

private func capture(_ target: Target) async throws -> Data {
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    let matches = content.windows.filter { $0.windowID == target.window &&
        $0.owningApplication?.processID == target.app.processIdentifier && $0.frame == target.bounds }
    guard matches.count == 1, let window = matches.first else { throw Blocked("stale_capture_target") }
    let fit = min(1, 1600 / max(window.frame.width, window.frame.height))
    let config = SCStreamConfiguration()
    config.width = max(1, Int(window.frame.width * fit))
    config.height = max(1, Int(window.frame.height * fit))
    config.ignoreShadowsSingleWindow = true
    config.showsCursor = false
    let image = try await SCScreenshotManager.captureImage(
        contentFilter: SCContentFilter(desktopIndependentWindow: window), configuration: config
    )
    guard let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]),
          png.count <= 1_048_576 else { throw Blocked("window_capture_exceeds_limit") }
    return png
}

private func copyAtPosition(_ app: AXUIElement, point: CGPoint, pid: pid_t) throws {
    var hit: AXUIElement?
    var owner: pid_t = 0
    let system = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(system, 0.6)
    guard AXUIElementCopyElementAtPosition(system, Float(point.x), Float(point.y), &hit) == .success,
          let hit, AXUIElementGetPid(hit, &owner) == .success, owner == pid, !secure(hit),
          let hitWindow = element(attribute(hit, kAXWindowAttribute)),
          let expected = element(attribute(app, kAXFocusedWindowAttribute)), CFEqual(hitWindow, expected) else {
        throw Blocked("stale_coordinate_hit")
    }
}

private func focusedControl(
    _ app: AXUIElement, window: AXUIElement, pid: pid_t, editable: Bool
) throws -> String {
    var owner: pid_t = 0
    guard let focus = element(attribute(app, kAXFocusedUIElementAttribute)),
          AXUIElementGetPid(focus, &owner) == .success, owner == pid, !secure(focus),
          let focusedWindow = element(attribute(focus, kAXWindowAttribute)), CFEqual(focusedWindow, window),
          let rect = axBounds(focus), rect.width > 0, rect.height > 0 else {
        throw Blocked("focused_control_unavailable")
    }
    if editable {
        var valueSettable = DarwinBoolean(false)
        guard AXUIElementIsAttributeSettable(focus, kAXValueAttribute as CFString, &valueSettable) == .success,
              valueSettable.boolValue else { throw Blocked("editable_control_unavailable") }
    }

    func component(_ node: AXUIElement) throws -> Record {
        let kind = role(node)
        let subrole = attribute(node, kAXSubroleAttribute) as? String ?? ""
        let identifier = attribute(node, kAXIdentifierAttribute) as? String ?? ""
        guard !kind.isEmpty, !secure(node), kind.utf8.count <= 128, subrole.utf8.count <= 128,
              identifier.utf8.count <= 512 else { throw Blocked("focused_control_unavailable") }
        return ["role": kind, "subrole": subrole, "id": identifier]
    }

    // An opaque AX object cannot be shared between helper processes. Use its unique,
    // bounded path through this window's AX tree, plus the control's native identity.
    var node = focus
    var ancestry: [Record] = []
    while !CFEqual(node, window) {
        guard ancestry.count < 16, let parent = element(attribute(node, kAXParentAttribute)) else {
            throw Blocked("focused_control_identity_ambiguous")
        }
        var count: CFIndex = 0
        var children: CFArray?
        guard AXUIElementGetAttributeValueCount(parent, kAXChildrenAttribute as CFString, &count) == .success,
              (1...64).contains(count),
              AXUIElementCopyAttributeValues(parent, kAXChildrenAttribute as CFString, 0, count, &children) == .success,
              let siblings = children as? [AXUIElement], siblings.count == count else {
            throw Blocked("focused_control_identity_ambiguous")
        }
        let indexes = siblings.indices.filter { CFEqual(siblings[$0], node) }
        guard indexes.count == 1, let index = indexes.first else {
            throw Blocked("focused_control_identity_ambiguous")
        }
        var identity = try component(node)
        identity["index"] = index
        ancestry.append(identity)
        node = parent
    }
    guard !ancestry.isEmpty, let latest = element(attribute(app, kAXFocusedUIElementAttribute)),
          CFEqual(latest, focus),
          let latestWindow = element(attribute(app, kAXFocusedWindowAttribute)), CFEqual(latestWindow, window) else {
        throw Blocked("focused_control_changed")
    }
    let identity = try JSONSerialization.data(withJSONObject: [
        "ancestry": Array(ancestry.reversed()), "bounds": boundsArray(rect),
    ], options: [.sortedKeys])
    return SHA256.hash(data: identity).map { String(format: "%02x", $0) }.joined()
}

private func matchesKeyboardFocus(
    _ request: Record, app: AXUIElement, window: AXUIElement, pid: pid_t, editable: Bool
) throws {
    guard let expected = request["focusDigest"] as? String, expected.count == 64,
          try focusedControl(app, window: window, pid: pid, editable: editable) == expected else {
        throw Blocked("focused_control_changed")
    }
}

private func keys(_ request: Record) throws -> (CGEvent, CGEvent) {
    let codes: [String: CGKeyCode] = [
        "return": 36, "tab": 48, "escape": 53, "left": 123, "right": 124, "down": 125, "up": 126, "delete": 51,
    ]
    let key = request["key"] as? String
    let text = request["text"] as? String
    if let text {
        guard !text.isEmpty, text.utf16.count <= 512,
              text.unicodeScalars.allSatisfy({ !CharacterSet.controlCharacters.contains($0) }) else {
            throw Blocked("invalid_keyboard_text")
        }
    } else if key.flatMap({ codes[$0] }) == nil {
        throw Blocked("unsupported_key")
    }
    let code = key.flatMap { codes[$0] } ?? 0
    guard let down = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: true),
          let up = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: false) else {
        throw Blocked("keyboard_input_unavailable")
    }
    if let units = text.map({ Array($0.utf16) }) {
        units.withUnsafeBufferPointer {
            down.keyboardSetUnicodeString(stringLength: $0.count, unicodeString: $0.baseAddress)
            up.keyboardSetUnicodeString(stringLength: $0.count, unicodeString: $0.baseAddress)
        }
    }
    return (down, up)
}

private func openApp(_ request: Record, expectedEpoch: String, navigate: Bool) async throws -> Record {
    let id = try appID(request["app"])
    let locations = appInstallation(id)
    guard !locations.isEmpty else { throw Blocked("app_not_installed") }
    guard locations.count == 1, let location = locations.first,
          try appIdentity(location) == request["appIdentity"] as? String else { throw Blocked("app_identity_stale_or_ambiguous") }
    let apps = processes(id)
    let expected = request["appProcess"] as? Record
    guard apps.allSatisfy({ $0.bundleURL?.resolvingSymlinksInPath().standardizedFileURL == location }),
          apps.count <= 1, (apps.isEmpty && expected == nil) ||
        (apps.count == 1 && expected.map { NSDictionary(dictionary: processIdentity(apps[0]) ?? [:]).isEqual(to: $0) } == true) else {
        throw Blocked("stale_app_process")
    }
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = true
    configuration.promptsUserIfNeeded = false
    let launched: NSRunningApplication
    if navigate {
        let supported = ["com.apple.Safari", "com.google.Chrome", "com.operasoftware.Opera", "com.operasoftware.OperaGX"]
        guard supported.contains(id), let raw = request["url"] as? String, raw.count <= 2048,
              let url = URL(string: raw), url.scheme?.lowercased() == "https", url.host != nil,
              url.user == nil, url.password == nil, !raw.contains("\\"),
              raw.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else { throw Blocked("invalid_browser_destination") }
        try checkSession(expectedEpoch, accessibility: true)
        do {
            launched = try await NSWorkspace.shared.open([url], withApplicationAt: location, configuration: configuration)
        } catch { throw Unknown("navigation_dispatch_unconfirmed_do_not_retry") }
        guard (try? epoch()) == expectedEpoch, launched.bundleIdentifier == id,
              launched.processIdentifier == NSWorkspace.shared.frontmostApplication?.processIdentifier,
              let front = windows(launched).first,
              let frontBounds = front["bounds"] as? [Double], let number = front["window"] as? UInt32,
              let (_, focused) = try? axWindow(Target(app: launched, window: number,
                bounds: CGRect(x: frontBounds[0], y: frontBounds[1], width: frontBounds[2], height: frontBounds[3])), focused: true),
              let document = attribute(focused, kAXDocumentAttribute) as? String, URL(string: document) == url else {
            throw Unknown("browser_requested_but_loaded_url_unconfirmed_do_not_retry")
        }
        return confirmed(["bundle": id, "navigation": "loaded"])
    }
    try checkSession(expectedEpoch)
    do {
        launched = try await NSWorkspace.shared.openApplication(at: location, configuration: configuration)
    } catch { throw Unknown("app_open_unconfirmed_do_not_retry") }
    guard (try? epoch()) == expectedEpoch, launched.bundleIdentifier == id,
          launched.processIdentifier == NSWorkspace.shared.frontmostApplication?.processIdentifier else {
        throw Unknown("app_foreground_unconfirmed_do_not_retry")
    }
    return confirmed(["bundle": id, "frontmost": true])
}

private func toggleState(_ node: AXUIElement) -> Int? {
    guard ["AXCheckBox", "AXSwitch"].contains(role(node)),
          let value = attribute(node, kAXValueAttribute) as? Int, (0...1).contains(value) else { return nil }
    return value
}

private func dispatch(_ request: Record) async throws -> Record {
    guard let operation = request["operation"] as? String else { throw Blocked("operation_unsupported") }
    let parameters: [String: Set<String>] = [
        "status": [], "inventory": ["apps"], "windows": ["app"], "observe": ["target"], "screenshot": ["target"],
        "open": ["app", "appIdentity", "appProcess"], "navigate": ["app", "appIdentity", "appProcess", "url"],
        "press": ["target", "control"], "click": ["target", "x", "y", "pixelDigest"],
        "keyboard_focus": ["target", "editable"],
        "type": ["target", "text", "focusDigest"], "key": ["target", "key", "focusDigest"],
    ]
    guard let fields = parameters[operation] else { throw Blocked("operation_unsupported") }
    let expectedFields = fields.union(operation == "status" ? ["operation"] : ["operation", "epoch"])
    guard Set(request.keys) == expectedFields else { throw Blocked("invalid_desktop_request") }
    if operation == "status" {
        return confirmed(["epoch": try epoch(), "ax": AXIsProcessTrusted(), "capture": CGPreflightScreenCaptureAccess()])
    }
    guard let expected = request["epoch"] as? String else { throw Blocked("stale_desktop_session") }
    let ax = ["observe", "press", "click", "key", "type", "navigate", "keyboard_focus"].contains(operation)
    let pixels = ["screenshot", "click"].contains(operation)
    try checkSession(expected, accessibility: ax, capture: pixels)
    switch operation {
    case "inventory":
        guard let apps = request["apps"] as? [String], (1...12).contains(apps.count) else { throw Blocked("invalid_app_selection") }
        return confirmed(try apps.map { inventory(try appID($0)) })
    case "windows":
        let apps = processes(try appID(request["app"]))
        guard apps.count <= 1 else { throw Blocked("app_identity_ambiguous") }
        guard let app = apps.first else { throw Blocked("app_not_running_in_owner_session") }
        return confirmed(windows(app))
    case "open", "navigate":
        return try await openApp(request, expectedEpoch: expected, navigate: operation == "navigate")
    case "screenshot":
        let selected = try target(request)
        let png = try await capture(selected)
        try checkSession(expected, capture: true)
        _ = try target(request)
        return confirmed(png.base64EncodedString())
    case "observe":
        let selected = try target(request)
        let (_, window) = try axWindow(selected)
        let controls = observe(window, bundle: selected.app.bundleIdentifier ?? "")
        try checkSession(expected, accessibility: true)
        _ = try target(request)
        return confirmed(controls)
    case "keyboard_focus":
        guard let editable = request["editable"] as? Bool else { throw Blocked("invalid_desktop_request") }
        let selected = try target(request, focused: true)
        let (app, window) = try axWindow(selected, focused: true)
        return confirmed(try focusedControl(app, window: window, pid: selected.app.processIdentifier, editable: editable))
    case "press", "click", "key", "type":
        let selected = try target(request, focused: true)
        if operation == "press" {
            let (_, window) = try axWindow(selected, focused: true)
            guard let expectedControl = request["control"] as? Record else { throw Blocked("stale_control") }
            let node = try resolvedControl(window, expected: expectedControl, bundle: selected.app.bundleIdentifier ?? "")
            try checkSession(expected, accessibility: true)
            _ = try axWindow(target(request, focused: true), focused: true)
            let prior = toggleState(node)
            let result = AXUIElementPerformAction(node, kAXPressAction as CFString)
            if result == .actionUnsupported { throw Blocked("control_action_unsupported") }
            if result == .success, let prior {
                for _ in 0..<3 {
                    if (try? epoch()) != expected { break }
                    if let current = toggleState(node), current == 1 - prior {
                        return confirmed(["control": "toggle_state_changed"])
                    }
                    try? await Task.sleep(for: .milliseconds(100))
                }
            }
            throw Unknown("control_effect_unconfirmed_do_not_retry")
        }
        guard CGPreflightPostEventAccess() else { throw Blocked("desktop_input_permission_required") }
        let down: CGEvent
        let up: CGEvent
        var point: CGPoint?
        if operation == "click" {
            guard let x = request["x"] as? Int, let y = request["y"] as? Int,
                  x >= 0, y >= 0, Double(x) < selected.bounds.width, Double(y) < selected.bounds.height,
                  let snapshot = request["pixelDigest"] as? String else { throw Blocked("stale_coordinate_observation") }
            let png = try await capture(selected)
            let current = SHA256.hash(data: png).map { String(format: "%02x", $0) }.joined()
            guard current == snapshot else { throw Blocked("stale_coordinate_observation") }
            let location = CGPoint(x: selected.bounds.minX + Double(x), y: selected.bounds.minY + Double(y))
            point = location
            guard let clickDown = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: location, mouseButton: .left),
                  let clickUp = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: location, mouseButton: .left) else {
                throw Blocked("mouse_input_unavailable")
            }
            (down, up) = (clickDown, clickUp)
        } else {
            (down, up) = try keys(request)
        }
        try checkSession(expected, accessibility: true, capture: pixels)
        let (currentApp, currentWindow) = try axWindow(target(request, focused: true), focused: true)
        if let point {
            try copyAtPosition(currentApp, point: point, pid: selected.app.processIdentifier)
        } else {
            try matchesKeyboardFocus(request, app: currentApp, window: currentWindow,
                pid: selected.app.processIdentifier, editable: operation == "type")
        }
        down.postToPid(selected.app.processIdentifier)
        up.postToPid(selected.app.processIdentifier)
        throw Unknown("input_dispatched_effect_unconfirmed_do_not_retry")
    default:
        throw Blocked("operation_unsupported")
    }
}

@main struct ComputerUseHelper {
    static func main() async { await computerUseMain() }
}

private func computerUseMain() async {
    let result: Record
    do {
        var data = Data()
        let maximumRequestBytes = 32_768
        while let chunk = try FileHandle.standardInput.read(upToCount: min(4_096, maximumRequestBytes + 1 - data.count)),
              !chunk.isEmpty {
            data.append(chunk)
            if data.count > maximumRequestBytes { throw Blocked("invalid_desktop_request") }
        }
        guard let request = (try? JSONSerialization.jsonObject(with: data)) as? Record else {
            throw Blocked("invalid_desktop_request")
        }
        result = try await dispatch(request)
    } catch let error as Blocked {
        result = ["status": "blocked", "reason": error.reason]
    } catch let error as Unknown {
        result = ["status": "unknown", "reason": error.reason]
    } catch {
        result = ["status": "blocked", "reason": "native_desktop_operation_failed"]
    }
    if let bytes = try? JSONSerialization.data(withJSONObject: result) {
        FileHandle.standardOutput.write(bytes)
    }
}
