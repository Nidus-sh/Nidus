import AppKit
import SwiftUI
import UserNotifications

@main
struct NidusMacApp: App {
    @NSApplicationDelegateAdaptor(MacAppDelegate.self) private var appDelegate
    @State private var store = SessionStore()
    @State private var reloader = Reloader()

    var body: some Scene {
        WindowGroup("Nidus for IT", id: "main") {
            MacRootView()
                .environment(store)
                .environment(reloader)
                .frame(minWidth: 960, minHeight: 600)
        }
        .defaultSize(width: 1360, height: 860)
        .handlesExternalEvents(matching: ["*"])
        .commands { NidusCommands(store: store, reloader: reloader) }

        // A record opened in its own window (File → Open in New Window, or a double-click in a table).
        WindowGroup("Record", id: "record", for: MacRoute.self) { $route in
            RecordWindow(route: route)
                .environment(store)
                .environment(reloader)
                .frame(minWidth: 640, minHeight: 480)
        }
        .defaultSize(width: 900, height: 760)
        .handlesExternalEvents(matching: [])

        Window("Software Update", id: "updates") {
            SoftwareUpdateView()
                .environment(store)
                .tint(store.theme.tint)
        }
        .windowResizability(.contentSize)
        .handlesExternalEvents(matching: [])

        Settings {
            MacSettingsView()
                .environment(store)
                .environment(reloader)
                .tint(store.theme.tint)
                .environment(\.brand, store.theme)
        }
    }
}

/// Bumped by View → Reload (⌘R). Screens reload with `.task(id: reloader.tick)`.
@Observable
final class Reloader {
    var tick = 0
    func reload() { tick += 1 }
}

/// Receives the APNs device token and shows alerts while the app is open.
final class MacAppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    static var onToken: ((String) -> Void)?

    func applicationDidFinishLaunching(_ notification: Notification) {
        UNUserNotificationCenter.current().delegate = self
    }

    func application(_ application: NSApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        PushDevice.currentToken = hex
        Self.onToken?(hex)
    }

    func application(_ application: NSApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
        // Unsigned builds land here; alerts still arrive by email and in the inbox.
    }

    /// The demo ends when the app quits: its token is never saved.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        if info["kind"] as? String == MacUpdater.notificationKind {
            await MainActor.run { MacUpdater.shared.openRequested = true }
            return
        }
        let tap = PushTap(href: info["href"] as? String, notificationId: info["notificationId"] as? String)
        await MainActor.run { PushTaps.shared.pending = tap }
    }
}

/// Asks once for permission after sign-in, then registers this Mac with Nidus.
enum MacPushRegistration {
    static func start(_ store: SessionStore) async {
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        if settings.authorizationStatus == .notDetermined {
            let granted = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            guard granted else { return }
        } else if settings.authorizationStatus != .authorized && settings.authorizationStatus != .provisional {
            return
        }
        MacAppDelegate.onToken = { token in
            Task { await store.registerPushDevice(token) }
        }
        NSApplication.shared.registerForRemoteNotifications()
    }
}
