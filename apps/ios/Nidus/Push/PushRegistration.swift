import SwiftUI
import UserNotifications

/// Receives the APNs device token and shows alerts while the app is open.
final class NidusAppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    /// Set by `PushRegistration.start`; called on the main actor with the hex token.
    static var onToken: ((String) -> Void)?
    /// The last token APNs gave this install, so sign-out can unregister it.
    static var currentToken: String?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        Self.currentToken = hex
        Self.onToken?(hex)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
        // Simulators and unsigned builds land here; alerts still arrive by email and in the app.
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }
}

/// Asks once for permission after sign-in, then registers this device with Nidus.
enum PushRegistration {
    static func start(_ store: SessionStore) async {
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        if settings.authorizationStatus == .notDetermined {
            let granted = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            guard granted else { return }
        } else if settings.authorizationStatus != .authorized && settings.authorizationStatus != .provisional {
            return
        }
        NidusAppDelegate.onToken = { token in
            Task { await store.registerPushDevice(token) }
        }
        UIApplication.shared.registerForRemoteNotifications()
    }
}
