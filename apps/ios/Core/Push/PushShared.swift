import Foundation
import Observation

/// This install's APNs token, shared by the iOS and Mac app delegates.
enum PushDevice {
    /// The last token APNs gave this install, so sign-out can unregister it.
    static var currentToken: String?
}

/// A notification the person tapped, waiting for the signed-in app to open it. A tap that launches the app arrives
/// before sign-in is restored, so it is held here until `AppShell` appears.
nonisolated struct PushTap: Equatable, Sendable {
    let id = UUID()
    let href: String?
    let notificationId: String?
}

@Observable
final class PushTaps {
    static let shared = PushTaps()
    var pending: PushTap?
}

/// Which APNs gateway this install's token belongs to. It follows how the app was signed, not the build
/// configuration: a Release build run from Xcode is signed for development and gets sandbox tokens, while TestFlight
/// and App Store builds get production ones. Sending a token to the wrong gateway fails with `BadDeviceToken`, and
/// the server then disables the device.
enum APNsEnvironment {
    static let current: String = {
        #if targetEnvironment(simulator)
        return "sandbox"
        #else
        // iPhone and iPad keep the profile as embedded.mobileprovision; a Mac app keeps it in Contents/.
        let candidates = [
            Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
            Bundle.main.bundleURL.appending(path: "Contents/embedded.provisionprofile"),
        ]
        for url in candidates.compactMap({ $0 }) {
            if let value = apsEnvironment(inProfileAt: url) {
                return value == "development" ? "sandbox" : "production"
            }
        }
        // App Store and TestFlight installs have no embedded profile, and always use production.
        return "production"
        #endif
    }()

    /// The `aps-environment` entitlement in a provisioning profile (a signed plist).
    private static func apsEnvironment(inProfileAt url: URL) -> String? {
        guard let data = try? Data(contentsOf: url),
              let text = String(data: data, encoding: .isoLatin1),
              let start = text.range(of: "<?xml"),
              let end = text.range(of: "</plist>", range: start.upperBound ..< text.endIndex),
              let plist = try? PropertyListSerialization.propertyList(from: Data(text[start.lowerBound ..< end.upperBound].utf8), format: nil) as? [String: Any],
              let entitlements = plist["Entitlements"] as? [String: Any]
        else { return nil }
        return (entitlements["aps-environment"] ?? entitlements["com.apple.developer.aps-environment"]) as? String
    }
}

