import Foundation

/// `companyUsers:signInOptions`
struct SignInOptions: Decodable {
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
struct CompanyPreview: Decodable {
    let name: String
    let brandName: String
    let primaryColor: String
    let accentColor: String
}

/// `authz:getMyAccess` (subset).
struct MyAccess: Decodable {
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
}

/// `entra:refreshMyAccess`
struct RefreshResult: Decodable {
    let status: String
    let roleCount: Double
    let message: String
}

struct SlugArgs: Encodable { let slug: String }
