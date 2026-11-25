import Foundation

/// `companyUsers:signInOptions`
nonisolated struct SignInOptions: Decodable {
    let found: Bool
    let ssoAddonEnabled: Bool
    let ssoConfigured: Bool
    let microsoftEnabled: Bool
    let passwordEnabled: Bool

    /// Same rule as the web (`apps/web/src/lib/sign-in-mode.ts`).
    var usesMicrosoft: Bool { found && microsoftEnabled && ssoConfigured }
    var unconfigured: Bool { found && !passwordEnabled && !usesMicrosoft }
}

/// `tenants:previewBySlug` (subset).
nonisolated struct CompanyPreview: Decodable {
    let name: String
    let brandName: String
    let primaryColor: String
    let accentColor: String
}

/// `authz:getMyAccess` (subset).
nonisolated struct MyAccess: Decodable {
    enum Status: String, Decodable {
        case signedOut = "signed_out"
        case pending
        case denied
        case allowed
        case passwordChangeRequired = "password_change_required"
    }

    struct User: Decodable {
        let id: String
        let displayName: String
        let email: String?
        let membershipSyncError: String?
    }

    struct Company: Decodable {
        let slug: String
        let name: String
        let brandName: String
        let primaryColor: String
        let accentColor: String
        let logoUrl: String?
        let logoBackgroundColor: String?
        /// The browser-tab icon (Admin → Branding). Missing on older servers.
        let faviconUrl: String?
        let faviconBackgroundColor: String?
        let faviconUseLogo: Bool?
    }

    /// The person's own color overrides; a null color follows the company.
    struct Appearance: Decodable {
        let primaryColor: String?
        let accentColor: String?
    }

    struct Role: Decodable {
        let key: String
        let name: String?
    }

    let status: Status
    let user: User?
    let company: Company?
    let roles: [Role]
    let permissions: [String]
    let mustChangePassword: Bool
    let sessionRevoked: Bool?
    /// The shared public demo user. False for the App Review account, which gets the normal app.
    let demo: Bool?
    let appearance: Appearance?
    /// Null means every location; otherwise the locations this person is limited to.
    let locationScope: LocationScope?

    struct LocationScope: Decodable {
        struct Place: Decodable { let name: String; let path: String }
        let locations: [Place]
    }
}

/// `entra:refreshMyAccess`
nonisolated struct RefreshResult: Decodable {
    let status: String
    let roleCount: Double
    let message: String
}

nonisolated struct SlugArgs: Encodable { let slug: String }
