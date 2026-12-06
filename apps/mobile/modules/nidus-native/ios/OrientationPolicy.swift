import ExpoModulesCore
import UIKit

/// Which way the app may turn: iPad and a foldable iPhone (one with a hinge) turn freely,
/// every other iPhone stays portrait. Info.plist allows every orientation so this decides.
@MainActor
final class OrientationPolicy {
    static let shared = OrientationPolicy()

    /// Set once a hinge reports in. UIKit has no "is foldable" flag, only hinge updates on a view.
    private(set) var hasHinge = false
    private weak var watchedWindow: UIWindow?
    private var interaction: (any UIInteraction)?

    var mask: UIInterfaceOrientationMask {
        UIDevice.current.userInterfaceIdiom == .pad || hasHinge ? .all : .portrait
    }

    /// Attach a hinge observer to the key window so a foldable iPhone unlocks landscape.
    func watchHinge() {
        guard #available(iOS 27.1, *), !hasHinge, UIDevice.current.userInterfaceIdiom == .phone else { return }
        let window = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first { $0.isKeyWindow }
        guard let window, window !== watchedWindow else { return }
        if let interaction { watchedWindow?.removeInteraction(interaction) }
        let hinge = UIHingeInteraction { [weak self] _, update in
            guard update.hinge != nil else { return }
            MainActor.assumeIsolated { self?.foundHinge() }
        }
        window.addInteraction(hinge)
        interaction = hinge
        watchedWindow = window
    }

    private func foundHinge() {
        guard !hasHinge else { return }
        hasHinge = true
        if let interaction { watchedWindow?.removeInteraction(interaction) }
        interaction = nil
        for scene in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }) {
            for window in scene.windows {
                window.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
            }
        }
    }
}

public final class OrientationAppDelegateSubscriber: ExpoAppDelegateSubscriber {
    public func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        MainActor.assumeIsolated { OrientationPolicy.shared.mask }
    }

    public func applicationDidBecomeActive(_ application: UIApplication) {
        MainActor.assumeIsolated { OrientationPolicy.shared.watchHinge() }
    }
}
