import AppKit
import ApplicationServices
import Darwin
import Foundation
import IOKit

private enum Effect: String {
    case loud, confetti

    var name: String {
        switch self {
        case .loud: "Loud"
        case .confetti: "Confetti"
        }
    }
}

private enum ProofBlocked: Error {
    case beforeSend(String)
    case dispatchUnknown
}

private func activeConsole() -> Bool {
    let root = IORegistryGetRootEntry(kIOMainPortDefault)
    guard root != IO_OBJECT_NULL else { return false }
    defer { IOObjectRelease(root) }
    var properties: Unmanaged<CFMutableDictionary>?
    guard IORegistryEntryCreateCFProperties(root, &properties, kCFAllocatorDefault, 0) == KERN_SUCCESS,
          let state = properties?.takeRetainedValue() as? [String: Any],
          state["IOConsoleLocked"] as? Bool == false,
          let users = state["IOConsoleUsers"] as? [[String: Any]],
          let session = CGSessionCopyCurrentDictionary() as? [String: Any] else { return false }
    let active = users.filter { $0["kCGSSessionOnConsoleKey"] as? Bool == true }
    return active.count == 1 && geteuid() > 0 &&
        session["kCGSSessionUserIDKey"] as? UInt32 == geteuid() &&
        active[0]["kCGSSessionUserIDKey"] as? UInt32 == geteuid() &&
        session["kCGSSessionOnConsoleKey"] as? Bool == true &&
        session["kCGSessionLoginDoneKey"] as? Bool == true &&
        session["CGSSessionScreenIsLocked"] as? Bool != true
}

private func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(element, key as CFString, &value) == .success ? value : nil
}

private func axElement(_ value: CFTypeRef?) -> AXUIElement? {
    guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

private func textValue(_ value: CFTypeRef?) -> String? {
    if let value = value as? String { return value }
    return (value as? NSAttributedString)?.string
}

private func labels(_ element: AXUIElement) -> [String] {
    [kAXTitleAttribute, kAXDescriptionAttribute].compactMap { attribute(element, $0) as? String }
}

private func descendants(_ root: AXUIElement, limit: Int = 900) -> [AXUIElement] {
    var queue = [root]
    var offset = 0
    while offset < queue.count && queue.count < limit {
        var children: CFArray?
        var count = 0
        if AXUIElementGetAttributeValueCount(queue[offset], kAXChildrenAttribute as CFString, &count) == .success,
           count > 0,
           AXUIElementCopyAttributeValues(queue[offset], kAXChildrenAttribute as CFString, 0,
                                            min(count, 75, limit - queue.count), &children) == .success,
           let elements = children as? [AXUIElement] {
            queue.append(contentsOf: elements)
        }
        offset += 1
    }
    return queue
}

private func unique(_ elements: [AXUIElement], where matches: (AXUIElement) -> Bool) -> AXUIElement? {
    var found: AXUIElement?
    for element in elements where matches(element) {
        if let found, !CFEqual(found, element) { return nil }
        found = element
    }
    return found
}

private func waitFor<T>(_ seconds: TimeInterval, read: () -> T?) -> T? {
    let end = ProcessInfo.processInfo.systemUptime + seconds
    repeat {
        if let result = read() { return result }
        Thread.sleep(forTimeInterval: 0.1)
    } while ProcessInfo.processInfo.systemUptime < end
    return nil
}

private func focusedMessages() throws -> (NSRunningApplication, AXUIElement, AXUIElement) {
    guard activeConsole() else { throw ProofBlocked.beforeSend("active_desktop_required") }
    guard AXIsProcessTrusted() else { throw ProofBlocked.beforeSend("accessibility_required") }
    guard let messages = NSWorkspace.shared.frontmostApplication,
          messages.bundleIdentifier == "com.apple.MobileSMS" else {
        throw ProofBlocked.beforeSend("messages_foreground_required")
    }
    let ui = AXUIElementCreateApplication(messages.processIdentifier)
    AXUIElementSetMessagingTimeout(ui, 0.65)
    guard let window = axElement(attribute(ui, kAXFocusedWindowAttribute)) else {
        throw ProofBlocked.beforeSend("focused_window_required")
    }
    return (messages, ui, window)
}

private func run(effect: Effect, anchor: String, recipient: String?, draft: String, send: Bool) throws {
    let (messages, ui, window) = try focusedMessages()
    func sameWindow() -> Bool {
        activeConsole() && messages.isActive &&
            attribute(ui, kAXFocusedWindowAttribute).map { CFEqual($0, window) } == true
    }
    func press(_ element: AXUIElement) -> Bool {
        sameWindow() && AXUIElementPerformAction(element, kAXPressAction as CFString) == .success
    }
    func matchesChat(_ controls: [AXUIElement]) -> Bool {
        if let recipient {
            let digits = recipient.filter(\.isNumber)
            guard (attribute(window, kAXTitleAttribute) as? String)?.filter(\.isNumber) == digits else { return false }
            return unique(controls, where: {
                guard attribute($0, kAXRoleAttribute) as? String == kAXPopUpButtonRole else { return false }
                let values = labels($0) + [textValue(attribute($0, kAXValueAttribute)) ?? ""]
                let copies = values.flatMap { $0.split(separator: ",").map { $0.filter(\.isNumber) } }
                    .filter { !$0.isEmpty }
                return !copies.isEmpty && copies.allSatisfy { $0 == digits }
            }) != nil
        }

        return controls.contains {
            let visibleText = labels($0) + [textValue(attribute($0, kAXValueAttribute)) ?? ""]
            return attribute($0, kAXIdentifierAttribute) as? String != "messageBodyField" &&
                visibleText.contains { $0.contains(anchor) }
        }
    }
    let controls = descendants(window)
    guard matchesChat(controls) else { throw ProofBlocked.beforeSend("test_chat_anchor_missing") }

    guard let composer = unique(controls, where: {
        attribute($0, kAXIdentifierAttribute) as? String == "messageBodyField"
    }), let apps = unique(controls, where: {
        attribute($0, kAXDescriptionAttribute) as? String == "Apps"
    }) else { throw ProofBlocked.beforeSend("ambiguous_composer") }

    var previous: CFTypeRef?
    let read = AXUIElementCopyAttributeValue(composer, kAXValueAttribute as CFString, &previous)
    guard read == .noValue || (read == .success && textValue(previous) == "") else {
        throw ProofBlocked.beforeSend("composer_not_empty")
    }

    var staged = false
    var dispatchAttempted = false
    func clearOwnedDraft() {
        guard staged, sameWindow(), textValue(attribute(composer, kAXValueAttribute)) == draft else { return }
        if let cancel = unique(descendants(ui), where: {
            attribute($0, kAXRoleAttribute) as? String == kAXButtonRole && labels($0).contains("Cancel effect")
        }) { _ = press(cancel) }
        if sameWindow() && textValue(attribute(composer, kAXValueAttribute)) == draft {
            _ = AXUIElementSetAttributeValue(composer, kAXValueAttribute as CFString, "" as CFString)
        }
    }
    defer {
        // Leave a possibly dispatched draft intact until the operator reconciles the exact receipt.
        if !dispatchAttempted { clearOwnedDraft() }
    }
    guard sameWindow(),
          AXUIElementSetAttributeValue(composer, kAXValueAttribute as CFString, draft as CFString) == .success else {
        throw ProofBlocked.beforeSend("draft_or_apps_picker_unavailable")
    }
    staged = true
    guard textValue(attribute(composer, kAXValueAttribute)) == draft, press(apps) else {
        throw ProofBlocked.beforeSend("draft_or_apps_picker_unavailable")
    }

    guard let effects = waitFor(1.5, read: {
        unique(descendants(ui), where: {
            attribute($0, kAXRoleAttribute) as? String == kAXMenuItemRole &&
                labels($0).contains("Message Effects")
        })
    }), press(effects), let choice = waitFor(1.5, read: {
        unique(descendants(ui), where: {
            attribute($0, kAXRoleAttribute) as? String == kAXButtonRole &&
                labels($0).contains("Effect: " + effect.name)
        })
    }), press(choice) else { throw ProofBlocked.beforeSend("effect_control_unavailable") }

    guard waitFor(1.5, read: {
        attribute(choice, kAXSelectedAttribute) as? Bool == true ? true : nil
    }) == true else { throw ProofBlocked.beforeSend("effect_selection_not_confirmed") }
    guard let sendButton = waitFor(1.5, read: {
        unique(descendants(ui), where: {
            attribute($0, kAXRoleAttribute) as? String == kAXButtonRole &&
                attribute($0, kAXIdentifierAttribute) as? String == "sendButton" &&
                attribute($0, kAXEnabledAttribute) as? Bool == true &&
                labels($0).contains("Send with " + effect.name + " effect")
        })
    }) else { throw ProofBlocked.beforeSend("named_effect_send_control_missing") }
    guard sameWindow() else { throw ProofBlocked.beforeSend("focused_window_changed") }
    if let recipient {
        // The effects sheet hides the recipient pop-up on macOS 15.1. Require the original window and its exact address title.
        guard (attribute(window, kAXTitleAttribute) as? String)?.filter(\.isNumber) == recipient.filter(\.isNumber) else {
            throw ProofBlocked.beforeSend("recipient_window_title_changed_after_effect_selection")
        }
    } else if !matchesChat(descendants(window)) {
        throw ProofBlocked.beforeSend("test_chat_anchor_not_visible_after_effect_selection")
    }
    guard textValue(attribute(composer, kAXValueAttribute)) == draft else {
        throw ProofBlocked.beforeSend("draft_not_visible_after_effect_selection")
    }

    guard send else {
        clearOwnedDraft()
        guard waitFor(1, read: {
            guard sameWindow() else { return nil as Bool? }
            var value: CFTypeRef?
            let status = AXUIElementCopyAttributeValue(composer, kAXValueAttribute as CFString, &value)
            return status == .noValue || (status == .success && textValue(value) == "") ? true : nil
        }) == true else { throw ProofBlocked.beforeSend("preview_cleanup_unconfirmed") }
        staged = false
        print("preview_verified \(effect.rawValue)")
        return
    }

    guard attribute(choice, kAXSelectedAttribute) as? Bool == true else {
        throw ProofBlocked.beforeSend("effect_selection_not_confirmed")
    }
    dispatchAttempted = true
    guard press(sendButton), waitFor(3, read: {
        guard sameWindow() else { return nil as Bool? }
        var value: CFTypeRef?
        let reply = AXUIElementCopyAttributeValue(composer, kAXValueAttribute as CFString, &value)
        return reply == .noValue || (reply == .success && textValue(value) == "") ? true : nil
    }) == true else { throw ProofBlocked.dispatchUnknown }
    print("draft_consumed")
}

private func validRecipient(_ value: String) -> Bool {
    value.range(of: #"^\+[0-9]{8,15}$"#, options: .regularExpression) != nil
}

private func report(_ action: () throws -> Void) {
    do { try action() }
    catch ProofBlocked.beforeSend(let reason) { print("blocked_before_send \(reason)"); exit(2) }
    catch { print("dispatch_unknown"); exit(3) }
}

let args = Array(CommandLine.arguments.dropFirst())
if args == ["--readiness"] {
    report {
        _ = try focusedMessages()
        print("desktop_ready")
    }
    exit(0)
}
if args == ["--worker"] {
    let bytes = FileHandle.standardInput.readData(ofLength: 2049)
    guard bytes.count <= 2048,
          let request = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: String],
          Set(request.keys) == ["recipient", "effect", "text"],
          let recipient = request["recipient"], validRecipient(recipient),
          let choice = request["effect"], let effect = Effect(rawValue: choice),
          let text = request["text"], (1...200).contains(text.utf16.count),
          text == text.trimmingCharacters(in: .whitespacesAndNewlines),
          !text.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else {
        print("blocked_before_send invalid_request")
        exit(2)
    }
    report { try run(effect: effect, anchor: "", recipient: recipient, draft: text, send: true) }
    exit(0)
}

let recipient = args.count == 6 && args[4] == "--verified-recipient" ? args[5] : nil
guard (args.count == 4 || recipient.map(validRecipient) == true),
      ["--preview", "--send"].contains(args[0]),
      let effect = Effect(rawValue: args[1]),
      (12...100).contains(args[2].count), !args[2].contains(where: \.isNewline),
      args[3].range(of: #"^[A-Z0-9]{6,20}$"#, options: .regularExpression) != nil else {
    print("usage: message-effect-proof --preview|--send loud|confetti <recent test chat anchor> <unique token> [--verified-recipient <number>]")
    exit(64)
}

report {
    try run(effect: effect, anchor: args[2], recipient: recipient,
            draft: "Native delivery check \(args[3]). No reply needed.", send: args[0] == "--send")
}
