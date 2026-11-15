import Foundation

/// The Convex deployment the app talks to.
///
/// Release builds compile only `.production`: the development case, its URLs and
/// the picker do not exist in that binary, so a shipped app cannot reach the dev
/// database. Debug builds set `NIDUS_DEV_BACKENDS` (Build Settings → Active
/// Compilation Conditions) and can switch while signed out. Each backend keeps
/// its own session in the Keychain, and a session from one deployment is not
/// valid on the other (separate Better Auth secrets and JWT keys).
enum Backend: String, CaseIterable, Identifiable {
    case production
    #if NIDUS_DEV_BACKENDS
    case development
    #endif

    var id: String { rawValue }

    var label: String {
        switch self {
        case .production: "Production"
        #if NIDUS_DEV_BACKENDS
        case .development: "Development"
        #endif
        }
    }

    /// Convex deployment name, shown in the backend picker and on the home screen.
    var deployment: String {
        switch self {
        case .production: "tangible-hummingbird-508"
        #if NIDUS_DEV_BACKENDS
        case .development: "flippant-puma-801"
        #endif
        }
    }

    /// `https://<deployment>.convex.cloud`: queries, mutations and actions.
    var convexURL: URL { URL(string: "https://\(deployment).convex.cloud")! }

    /// `https://<deployment>.convex.site`: Better Auth (`/api/auth/*`).
    var siteURL: URL { URL(string: "https://\(deployment).convex.site")! }

    var isProduction: Bool { self == .production }

    /// Where the Microsoft sign-in sheet opens. It must be the web origin whose
    /// `/api/auth/callback/microsoft` is registered in Entra, which is the
    /// company subdomain on production (the same host the web sign-in uses).
    /// Dev's SITE_URL is the local web dev server, so dev SSO needs
    /// `pnpm dev:web` running and works in the Simulator only.
    func ssoOrigin(slug: String) -> URL {
        switch self {
        case .production: URL(string: "https://\(slug).nidus.sh")!
        #if NIDUS_DEV_BACKENDS
        case .development: URL(string: "http://127.0.0.1:43123")!
        #endif
        }
    }

    /// Microsoft sign-in returns to https://nidus.sh/mobile/sso/callback (a
    /// Universal Link, see apple-app-site-association on the web) instead of
    /// nidus://, which any app could register. Dev's local web server is not
    /// https, so it keeps the custom scheme.
    var usesUniversalLinkCallback: Bool { self == .production }

    /// True when this build can talk to more than one backend.
    static var isSelectable: Bool { allCases.count > 1 }

    private static let defaultsKey = "nidus.backend"

    /// The saved choice. Always production in a Release build.
    static var saved: Backend {
        get {
            #if NIDUS_DEV_BACKENDS
            if let raw = UserDefaults.standard.string(forKey: defaultsKey), let backend = Backend(rawValue: raw) {
                return backend
            }
            return .development
            #else
            return .production
            #endif
        }
        set {
            UserDefaults.standard.set(newValue.rawValue, forKey: defaultsKey)
        }
    }
}
