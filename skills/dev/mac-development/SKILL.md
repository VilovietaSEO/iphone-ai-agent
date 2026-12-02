---
name: mac-development
description: "Evaluate, plan, build, or review native macOS app lifecycle, resource use, Dock and menu bar presence, floating UI, and icon behavior. Use when Mac-specific behavior matters: 'why does my app show two Dock icons', 'should this be a menu bar app', 'my Mac app burns CPU when idle', 'is this helper process a zombie', 'review how the app starts at login', 'plan the floating panel'. Preserve the boundary between read-only review and implementation."
---

# Mac Development

In this assistant this is a thinking and review skill. You have no shell and you cannot see the Mac's screen. A probe or a build named below runs only through `site_command`, when the owner has switched that program on for the site tools and the app's source is one of your projects; otherwise the owner runs it and sends you the output or a screenshot. Say which states you inspected yourself, which you know only from what the owner sent, and which nobody observed.

## Purpose

Make Mac apps feel native while keeping their process tree, background work, and visible surfaces understandable and inexpensive. The finished interaction should be calm and clear: one useful glance, fuller context and actions on demand, and consistent identity across surfaces. Use this as a mental model and a checklist, adapting its depth to the change.

## Instruction

- Identify whether the user asked to evaluate, plan, implement, or verify. Inspection does not authorize changing or terminating a running app. Implementation does not imply release authorization.
- Treat source, built executable, signed bundle, installed bundle, LaunchServices registration, running process, and observed UI as distinct states. Prove the state relevant to the request.
- Prefer supported AppKit, SwiftUI, Foundation, ServiceManagement, and launchd facilities. Check version-sensitive behavior against current Apple documentation and the target macOS build. Judge the experience separately from the implementation; a polished interface does not prove its internal architecture or resource cost is suitable here.
- A screenshot is evidence of a symptom. Resolve process identity, launch path, window state, and ownership before naming a cause or applying cleanup.
- Give each worker, observer, timer, status item, and floating surface one owner and a teardown path.

- When changing packaged startup or resource lookup, exercise the first asset-dependent view from the assembled app with developer build paths unavailable. Use the artifact checks in the `systems-design` skill: load it with its resource `references/operations-and-verification.md` and read "Journey-oriented qualification".
- When a login item or helper can outlive the UI, measure its physical footprint separately across warm idle, repeated work and UI close. If footprint keeps growing, use the memory guidance in the `systems-design` skill to trace ownership: load it with its resource `references/memory-and-ffi.md` and read "Measure unattended owners over their actual lifetime".

## Mental model: six layers

| Layer | Question | Evidence |
| --- | --- | --- |
| Product identity | Which bundle ID, signature, icon, and app path does macOS recognize? | `Info.plist`, `codesign`, built/installed bundles, LaunchServices view |
| Process ownership | Which process is the app, helper, service, or client, and who keeps it alive? | PID, executable path, parent/launchd label, sockets, shutdown path |
| Work | What triggers work, how fresh must the result be, and what stops it? | Notifications, timers, queues, cache, cancellation, measured CPU/memory/wakeups |
| Surface | Should the user see a Dock tile, status item, window, floating panel, or a combination? | Activation policy, window lifecycle, status item owner, screenshot and accessibility tree |
| Permission | Which signed process actually requests Calendar, audio, screen, automation, or accessibility access? | Bundle signature, TCC state, request path, denial behavior |
| Delivery | Is the tested behavior in source, bundle, running process, or installed release? | Build exit, signature, process path, live functional proof |

Dock, menu bar, and floating overlay solve different problems. A regular app may need a Dock tile and main window; a menu bar utility may need an `NSStatusItem` or `MenuBarExtra`; a short-lived floating panel can expose active work while the app is in the background. Decide which surfaces serve the actual task. Close, hide, miniaturize, deactivate, and quit are different transitions; test the ones the design supports.

## Decision checklist

### Process and zombie safety

- Map every long-lived process and helper to its owner, expected lifetime, transport, and exit condition. Record whether detachment is intentional. Reparenting to `launchd`, age, duplicate count, or low CPU alone does not prove a worker is abandoned.
- For cleanup, prove the worker has lost its live owner or transport and cannot serve future work. Preserve connected or intentionally standalone jobs. Scope cleanup to known identities and verify the targeted PID or socket is gone. Avoid broad name-based `pkill` as a lifecycle mechanism.
- Define what happens to child processes on normal quit, crash, relaunch, failed start, and login. Decide whether each should stop, reconnect, or be supervised separately. Use `SMAppService`/launchd for independent login work and XPC for an on-demand helper when those lifecycles fit; avoid a permanent process for occasional checks.
- A bundled helper may be attributed to the enclosing app by LaunchServices. Inspect the *actual* executable path and registration before changing Dock settings or bundle layout. Apple permits helpers under `Contents/MacOS` or `Contents/Helpers`; placement alone does not prove the cause of duplicate icons.
- One pinned Dock entry plus two foreground registrations under the same bundle ID points toward helper registration rather than two pins. Verify the actual executable and ownership before changing packaging; a connected helper must remain live while its client needs it. A helper with `ppid=1` can also be intentional, so parent ID alone is not a zombie verdict.

### Resource and recurring-work design

| Need | Usual primitive | Constraint |
| --- | --- | --- |
| State changes already announced | Notification, delegate, file event, stream, callback | Coalesce bursts; recover missed changes after wake/reconnect. |
| Minute-level display, such as a countdown | Lightweight timer over cached state | Recompute text, not the Calendar or database query. Stop when its surface is gone. |
| Deferrable maintenance or refresh | `NSBackgroundActivityScheduler` or tolerant timer | Let macOS schedule; use low QoS and bounded work. |
| Work that outlives the UI app or runs at login | ServiceManagement/launchd | Define ownership, permission identity, logs, recovery. |
| Work needed only while visible or hovered | State-scoped timer/task | Start on entry, cancel on exit; avoid a permanent fast loop. |

- Choose cadence from the user's freshness requirement. Cache the smallest display state, fetch incrementally where possible, cap result size, debounce change storms, and prevent overlapping scans. Keep I/O off the main thread; return display state to it.
- Set a resource budget appropriate to the feature: idle CPU/wakeups, resident memory, query duration, disk/network activity, and process count. Compare before and after under idle, active, background, wake, and repeated reopen conditions. A green build or one idle snapshot does not prove efficiency.
- Give deferrable timers tolerance. Invalidate timers, observers, streams, and tasks when their owner ends. Do not spend one-second polling on a minute countdown.

### Dock, menu bar, floating UI, and icon aesthetic

- Choose activation policy intentionally: `.regular` gives Dock presence; `.accessory` omits the Dock while allowing window or programmatic activation. Check menus, reopening, accessibility, and the expected identity. [Apple activation policies](https://developer.apple.com/documentation/appkit/nsapplication/activationpolicy-swift.enum).
- Give each app one menu-bar owner. Use `NSStatusBar.system.statusItem(withLength:)` or SwiftUI `MenuBarExtra`; retain it for the intended app lifetime and remove it on teardown. Make the visible label answer the next useful question at a glance, with context and primary actions one click away. Keep title width bounded and permission-denied/icon-only states useful. Provide another way to reach essential controls because menu-bar space is finite. [Apple status items](https://developer.apple.com/documentation/appkit/nsstatusitem) and [status bar guidance](https://developer.apple.com/documentation/appkit/nsstatusbar).
- Specify the precise trigger for a floating effect: minimized window, inactive app, active recording, or another state. A background-only pill is not inherently a minimize effect. A small nonactivating `NSPanel` can show status without taking focus; make it dismissible, keep it within the current screen, and stop hover/update work when hidden. Reopen the existing main window rather than creating another. [Minimize notification](https://developer.apple.com/documentation/appkit/nswindow/didminiaturizenotification).
- Make Dock icon, menu glyph, and floating badge related but suited to different sizes and backgrounds. Check silhouette at actual size, light/dark contrast, Retina sharpness, state changes, and accessible names. A template-style monochrome glyph often fits the menu bar; keep a distinctive full-color Dock icon. Do not treat two identical Dock tiles as an art problem until process registration is checked. [Apple app-icon guidance](https://developer.apple.com/design/human-interface-guidelines/app-icons).
- Diagnose duplicate presence in this order: count tiles/items; inspect pinned/recent Dock entries; list running app registrations by bundle ID, bundle path, executable path, and PID; inspect parent/launch source; compare status-item creation paths. Distinguish two app instances, a foreground helper, a pinned alias, two status items from one process, and two products with similar art. Fix ownership or registration, then verify one intended presence across launch, close, reopen, and relaunch. Do not kill connected workers just to hide an icon.
- Useful read-only probes include `lsappinfo list`, `pgrep -f <executable>` for PIDs, `ps -p <pid> -o pid,ppid,etime,%cpu,rss,comm`, the Dock's `persistent-apps` and `recent-apps` preferences, and the bundle's `Info.plist` and code signature. Summarize only needed fields; full command lines or environments can contain private data. Use two resource samples and the actual executable path; one process name or one screenshot is inconclusive.

## Supporting capabilities and sources

- When the real process, window, or tool path is unclear, trace it from the code and the evidence before anything else. Tracing separates what is known from what is assumed; it does not authorize a fix.
- When asked to find or stop stale local processes, bring corroborated candidate evidence for each one and require the owner's confirmation per item before anything is terminated. A sweep does not define an app's desired lifecycle.
- Write down lasting choices about ownership, permissions, helper packaging, startup, or UI convention where the project keeps its decisions. Use `make-changelog` for verified product changes in the proper changelog. Use `systems-design` when the question is about execution across components rather than about the Mac.
- Check current Apple primary docs for version-sensitive choices. Starting points: [bundle layout](https://developer.apple.com/documentation/bundleresources/placing-content-in-a-bundle), [background activity](https://developer.apple.com/documentation/foundation/nsbackgroundactivityscheduler), [timer tolerance](https://developer.apple.com/documentation/foundation/timer/tolerance), [ServiceManagement](https://developer.apple.com/documentation/servicemanagement/smappservice), and [XPC](https://developer.apple.com/documentation/xpc).

## Format for Skill Output

Return a compact Mac development decision record, scaled to the request:

1. **State and scope:** requested mode and source, bundle, installed, and running versions actually inspected.
2. **Model:** relevant process owner, work trigger, permissions, and visible surfaces.
3. **Decision or change:** chosen primitive and reason; changed files if implementation was requested.
4. **Checklist:** lifecycle, idle work, menu/Dock/floating behavior, icon quality, and duplicate-presence checks marked `PASS`, `OPEN`, or `NOT APPLICABLE`, with evidence for material claims.
5. **Proof and limits:** build/tests, live UI and behavior, resource comparison, uncertainty, and delivery state.

For each workflow step below, write a short unit receipt with objective, output, evidence, verdict (`PASS`, `BLOCKED`, `FAIL`), and next eligible step. A later summary cannot replace a missing receipt. If a repair changes evidence used by a later step, rerun that dependent check.

## Workflow

### Step 1. Establish the actual Mac state

Inspect repository instructions, source paths, bundle metadata/signature, relevant installed bundle, launch registration, running process tree, permissions, and visible surfaces. Output a state map and a unit receipt citing exact evidence. Exit `PASS` when the claimed state is separated from assumptions; otherwise `BLOCKED` with the missing observation. For a read-only evaluation, continue only with read-only work.

### Step 2. Choose the surface and work model

Use the state map to choose the Dock/menu bar/window/floating surfaces the user needs and how work is triggered, cached, scheduled, and stopped. Specify what belongs in the glance state, what appears on demand, and how the user returns to the main window. Output a small design with ownership, freshness, resource budget, permission behavior, and duplicate-presence risk. Report evidence and `PASS` when reviewable. An evaluate-only or plan-only request may end here with implementation checks `OPEN`.

### Step 3. Implement the authorized change

When requested, change the smallest owning code and bundle configuration, preserving unrelated live work. Pair creation with teardown and test non-obvious selection or transition rules. Output changed paths and build/test receipts. Mark `PASS` only when source and assembled bundle reflect the change; a build script that hides a compiler failure is insufficient. If implementation was not requested, mark `NOT APPLICABLE` in the final checklist.

### Step 4. Verify live behavior and resource cost

Exercise the installed/running artifact through promised transitions: launch, permission states if relevant, active/background, minimize or close, wake/reconnect, reopen, and quit. Inspect Dock/menu items and process identities before and after; compare idle and active resource samples at the requested scale. Output live evidence and a unit receipt. Mark `PASS` only for states actually observed; distinguish a working menu title from unverified refresh or helper cleanup.

### Step 5. Deliver the terminal state

Reconcile prior receipts, record consequential decisions and changelog entries, and report what is verified, merely built, or still open. Output the compact record above. Exit `PASS` when the user can identify the running app and remaining work. Do not equate a signed bundle, running process, visible icon, and released product.

## Final Verification

- Each involved process, timer, observer, status item, and floating panel has one owner and teardown path.
- No cleanup decision rests only on age, low activity, process count, or `ppid=1`; intentional detached work remains intact.
- Idle work has a freshness budget, bounded fetches, and no overlapping fast scan.
- Dock, menu bar, window, and floating states match the chosen model; duplicate icons are explained from registration and process evidence.
- Icons are legible and accessible at actual size and in light/dark appearance.
- The glance state, on-demand detail, primary actions, and return path form one coherent interaction; no surface competes with a duplicate of the same control.
- The report names exact source/build/install/live state and leaves untested transitions open.

## Report Format or Wrap-Up

Lead with the outcome the user can see or act on. Give the short checklist with evidence and exact terminal state. For a plan, state the decision and verification needed before implementation. For an implementation, link changed files and summarize meaningful tests and live checks. Record material risks or limits; the skill itself does not prove a product was fixed.
