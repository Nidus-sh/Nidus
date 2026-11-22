import AuthenticationServices
import Foundation
import Observation
import SwiftUI

/// App-wide sign-in state for the selected backend.
@Observable
final class SessionStore {
    enum Phase: Equatable {
        case restoring
        case signedOut
        case signedIn
    }

    private(set) var backend: Backend
    private(set) var phase: Phase = .restoring
    private(set) var access: MyAccess?
    private(set) var accessError: String?
    private(set) var convex: ConvexClient
    /// Optional company modules that are on (#86): projects, mileage, time, vehicles.
    private(set) var modules: CompanyModules?
    /// Trips and time saved on the device while offline (#96).
    let drafts = OfflineDrafts()

    private var sessionToken: String?

    /// This session is the public demo (`demo.nidus.sh`). Its token lives only in memory, never in the
    /// Keychain, so quitting the app (or closing its window) leaves the demo. The App Review account
    /// (`apple@nidus.sh`) is in the demo company but the server reports `demo: false`, so it is a normal session.
    private var demoSession = false
    var isDemo: Bool { demoSession || (access?.demo ?? (access?.company?.slug == Self.demoSlug)) }
    /// `DEMO_COMPANY_SLUG` in packages/shared/src/company.ts.
    static let demoSlug = "demo"

    /// Unsaved colors from the "My colors" editor, painted live until saved or discarded.
    var previewTheme: BrandTheme?

    /// What the app paints with: a live preview, else the person's colors, else the company's.
    var theme: BrandTheme { previewTheme ?? BrandTheme(access: access) }

    init() {
        let backend = Backend.saved
        self.backend = backend
        self.sessionToken = SessionKeychain.token(for: backend)
        self.convex = ConvexClient(backend: backend, sessionToken: { nil })
        rebuildClient()
    }

    private var auth: AuthClient { AuthClient(backend: backend) }

    private func rebuildClient() {
        convex = ConvexClient(backend: backend, sessionToken: { [weak self] in self?.sessionToken })
    }

    // MARK: Backend

    /// Only while signed out. Each backend has its own Keychain session.
    func select(_ backend: Backend) {
        guard phase == .signedOut, backend != self.backend else { return }
        self.backend = backend
        Backend.saved = backend
        sessionToken = SessionKeychain.token(for: backend)
        rebuildClient()
        Task { await restore() }
    }

    // MARK: Lifecycle

    func restore() async {
        guard sessionToken != nil else {
            phase = .signedOut
            return
        }
        phase = .restoring
        await loadAccess()
    }

    /// Loads `authz:getMyAccess`. A first sign-in shows "pending" until the
    /// company role sync runs, so this calls `entra:refreshMyAccess` once, like
    /// the web access gate.
    func loadAccess() async {
        accessError = nil
        do {
            var current: MyAccess = try await convex.query("authz:getMyAccess")
            if current.status == .signedOut {
                await endSession(callServer: false)
                return
            }
            if current.status == .pending || current.status == .denied {
                let refreshed: RefreshResult = try await convex.action("entra:refreshMyAccess")
                current = try await convex.query("authz:getMyAccess")
                if refreshed.status != "synced", current.status != .allowed {
                    accessError = refreshed.message
                }
            }
            access = current
            phase = .signedIn
            if let id = current.user?.id {
                UserDefaults.standard.set(id, forKey: lastUserKey)
            }
            await loadModules()
            await syncDrafts()
            #if os(iOS)
            // The Mac app sells nothing; plans are bought on the website.
            connectPurchases()
            #endif
        } catch let error as NidusError where error.status == 401 {
            await endSession(callServer: false)
        } catch {
            // Keep the session: this is usually the network. The home screen offers a retry.
            accessError = error.localizedDescription
            phase = .signedIn
        }
    }

    /// Reloads which modules are on. Off (nil) hides them; the server enforces them either way.
    func loadModules() async {
        modules = (try? await convex.companyModules()) ?? modules
    }

    // MARK: In-app purchase (#100)

    /// People who manage billing send App Store transactions to their company. The demo never does.
    private func connectPurchases() {
        let canManage = !isDemo && (access?.permissions.contains("admin.access") ?? false)
        AppStorePurchases.shared.setClaimer(canManage ? { [convex] jws in try await convex.claimAppStoreTransaction(jws) } : nil)
    }

    // MARK: Offline drafts

    private var lastUserKey: String { "nidus.lastUser.\(backend.rawValue)" }

    /// Whose drafts this device sends: the signed-in person, or the last one
    /// seen on this backend while the session cannot load (offline at launch).
    var draftAccount: String? {
        guard phase == .signedIn else { return nil }
        guard let id = access?.user?.id ?? UserDefaults.standard.string(forKey: lastUserKey) else { return nil }
        return "\(backend.rawValue):\(id)"
    }

    /// Sends drafts saved offline. Returns how many went.
    @discardableResult
    func syncDrafts() async -> Int {
        await drafts.sync(using: convex, account: draftAccount)
    }

    /// Modules that are on before the flags load (`DEFAULT_FEATURES` in packages/shared/src/projects.ts).
    static let defaultModules: Set<String> = ["inventory", "invoices", "discovery", "support", "receipts", "reports", "exports", "imports"]

    /// True while a company module is on. Before the flags load, core modules count as on.
    func has(_ feature: String) -> Bool {
        modules?.has(feature) ?? Self.defaultModules.contains(feature)
    }

    // MARK: Sign in

    func signInOptions(slug: String) async throws -> SignInOptions {
        try await convex.query("companyUsers:signInOptions", SlugArgs(slug: slug))
    }

    func companyPreview(slug: String) async -> CompanyPreview? {
        try? await convex.query("tenants:previewBySlug", SlugArgs(slug: slug))
    }

    /// Returns false when the account needs a two-step verification code.
    func signInWithPassword(slug: String, email: String, password: String, code: String?) async throws -> Bool {
        switch try await auth.signInWithPassword(slug: slug, email: email, password: password, code: code) {
        case .secondFactorRequired:
            return false
        case let .signedIn(token, _):
            await begin(token)
            return true
        }
    }

    func signInWithMicrosoft(slug: String, using webAuth: WebAuthenticationSession) async throws {
        let pkce = PKCE()
        let start = auth.microsoftStartURL(slug: slug, challenge: pkce.challenge)
        let callback: URL
        do {
            callback = try await webAuth.authenticate(
                using: start,
                callback: backend.usesUniversalLinkCallback
                    ? .https(host: "nidus.sh", path: "/mobile/sso/callback")
                    : .customScheme("nidus"),
                preferredBrowserSession: .ephemeral,
                additionalHeaderFields: [:]
            )
        } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
            throw CancellationError()
        }
        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if let failure = items.first(where: { $0.name == "error" })?.value {
            throw NidusError(message: Self.microsoftMessage(failure), code: failure)
        }
        guard let code = items.first(where: { $0.name == "code" })?.value else {
            throw NidusError(message: "Microsoft sign-in did not complete. Try again.")
        }
        let token = try await auth.exchangeMicrosoftCode(code, verifier: pkce.verifier)
        await begin(token)
    }

    #if os(macOS)
    /// The PKCE verifier of a Microsoft sign-in waiting in the default browser (Mac).
    private var pendingMicrosoft: (verifier: String, startedAt: Date)?

    /// Mac: Microsoft sign-in runs in the person's default browser, which returns to `nidus://sso?code=…`.
    /// Returns the page to open. The code is useless without this app's PKCE verifier, and the server only
    /// hands it off to the browser that started the sign-in (signed cookie), so another app that claims
    /// `nidus://` gets nothing it can use.
    func startMicrosoftInBrowser(slug: String) -> URL {
        let pkce = PKCE()
        pendingMicrosoft = (pkce.verifier, Date())
        return auth.microsoftStartURL(slug: slug, challenge: pkce.challenge, universalLink: false)
    }

    var microsoftPending: Bool { pendingMicrosoft != nil }

    func cancelMicrosoftInBrowser() { pendingMicrosoft = nil }

    /// A `nidus://sso?…` link from the browser. True when it was a sign-in callback.
    @discardableResult
    func finishMicrosoftInBrowser(_ url: URL) async throws -> Bool {
        guard url.scheme == "nidus", url.host() == "sso" else { return false }
        guard let pending = pendingMicrosoft, Date().timeIntervalSince(pending.startedAt) < 10 * 60 else {
            pendingMicrosoft = nil
            throw NidusError(message: "That sign-in link is from an earlier attempt. Choose Sign In with Microsoft again.")
        }
        pendingMicrosoft = nil
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if let failure = items.first(where: { $0.name == "error" })?.value {
            throw NidusError(message: Self.microsoftMessage(failure), code: failure)
        }
        guard let code = items.first(where: { $0.name == "code" })?.value else {
            throw NidusError(message: "Microsoft sign-in did not complete. Try again.")
        }
        let token = try await auth.exchangeMicrosoftCode(code, verifier: pending.verifier)
        await begin(token)
        return true
    }
    #endif

    // MARK: Create a company (#100)

    func requestSignup(name: String, slug: String, ownerName: String, email: String, password: String) async throws {
        try await auth.requestSignup(name: name, slug: slug, ownerName: ownerName, email: email, password: password)
    }

    func checkSignupSlug(_ slug: String) async throws -> SlugCheck {
        try await convex.checkSignupSlug(slug)
    }

    /// A signup confirmation link reached the app (Universal Link, or pasted).
    /// Set while signed out; the sign-in screen confirms it.
    var pendingSignupToken: String?

    /// Confirms the emailed link and signs the new owner in. False when the link was
    /// already used: the company exists, and the owner signs in with their password
    /// (its subdomain is saved as the last company, so sign-in is prefilled).
    func confirmSignup(token: String) async throws -> Bool {
        switch try await auth.confirmSignup(token: token) {
        case let .signedIn(session, slug):
            UserDefaults.standard.set(slug, forKey: "nidus.lastCompany")
            await begin(session)
            return true
        case let .alreadyConfirmed(slug):
            if let slug { UserDefaults.standard.set(slug, forKey: "nidus.lastCompany") }
            return false
        }
    }

    /// The token in a `https://nidus.sh/start/confirm?token=…` link, or nil for any other URL.
    static func signupToken(in url: URL) -> String? {
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.path == "/start/confirm",
              let token = components.queryItems?.first(where: { $0.name == "token" })?.value,
              (20...128).contains(token.count)
        else { return nil }
        return token
    }

    /// Opens the shared demo company. Nothing is saved to the Keychain.
    func signInDemo() async throws {
        let token = try await auth.signInDemo()
        demoSession = true
        sessionToken = token
        convex.resetToken()
        await loadAccess()
    }

    /// Leaves the demo and returns to sign-in.
    func exitDemo() async {
        await endSession(callServer: true)
    }

    func changePassword(current: String, new: String) async throws {
        guard let sessionToken else { throw NidusError.unauthorized }
        if let rotated = try await auth.changePassword(session: sessionToken, current: current, new: new) {
            store(rotated)
        }
        await loadAccess()
    }

    /// Saves the person's own colors. A color equal to the company's is stored
    /// as "follow the company" (null), like the web, so later branding changes reach it.
    func setAppearance(primary: RGB?, accent: RGB?) async throws {
        struct Args: Encodable {
            let primaryColor: String?
            let accentColor: String?
            func encode(to encoder: Encoder) throws {
                var c = encoder.container(keyedBy: CodingKeys.self)
                try c.encode(primaryColor, forKey: .primaryColor)
                try c.encode(accentColor, forKey: .accentColor)
            }
            enum CodingKeys: String, CodingKey { case primaryColor, accentColor }
        }
        let company = access?.company
        let primaryHex = primary.map(\.hex).flatMap { $0 == RGB(hex: company?.primaryColor)?.hex ? nil : $0 }
        let accentHex = accent.map(\.hex).flatMap { $0 == RGB(hex: company?.accentColor)?.hex ? nil : $0 }
        let _: Ignored = try await convex.mutation("profile:setMyAppearance", Args(primaryColor: primaryHex, accentColor: accentHex))
        await loadAccess()
        previewTheme = nil
    }

    /// Owner recovery password and verification-app confirm (`lib/ownerRecoveryPlugin.ts`).
    func ownerRecoveryPost(_ path: String, _ body: [String: String]) async throws {
        guard let sessionToken, let slug = access?.company?.slug else { throw NidusError.unauthorized }
        try await auth.post("owner-recovery/\(path)", slug: slug, session: sessionToken, json: body)
    }

    func signOut() async {
        await endSession(callServer: true)
    }

    // MARK: Private

    /// A fresh sign-in stays on the sign-in screen (its button shows progress) until access loads; only a
    /// restore at launch shows the splash.
    private func begin(_ token: String) async {
        demoSession = false
        store(token)
        await loadAccess()
    }

    private func store(_ token: String) {
        sessionToken = token
        // A rotated demo token stays in memory too.
        if !demoSession { SessionKeychain.save(token, for: backend) }
        convex.resetToken()
    }

    /// Registers this device's APNs token so alerts with the push channel reach it.
    func registerPushDevice(_ token: String) async {
        // The demo user is shared by every visitor: its alerts must not reach this device.
        guard !isDemo else { return }
        struct Args: Encodable { let token: String; let environment: String; let bundleId: String? }
        let args = Args(token: token, environment: APNsEnvironment.current, bundleId: Bundle.main.bundleIdentifier)
        let _: Ignored? = try? await convex.mutation("push:registerDevice", args)
    }

    private func endSession(callServer: Bool) async {
        if callServer, let token = PushDevice.currentToken {
            struct Args: Encodable { let token: String }
            let _: Ignored? = try? await convex.mutation("push:unregisterDevice", Args(token: token))
        }
        if callServer, let sessionToken {
            await auth.signOut(session: sessionToken)
        }
        sessionToken = nil
        demoSession = false
        AppStorePurchases.shared.setClaimer(nil)
        SessionKeychain.clear(for: backend)
        convex.resetToken()
        access = nil
        modules = nil
        accessError = nil
        previewTheme = nil
        phase = .signedOut
    }

    private static func microsoftMessage(_ code: String) -> String {
        switch code {
        case "access_denied": "Microsoft sign-in was cancelled or not allowed."
        case "no_session", "handoff_failed": "Microsoft sign-in did not finish. Try again."
        case "start_failed": "Microsoft sign-in is not available for this company."
        default: "Microsoft sign-in failed (\(code))."
        }
    }
}
