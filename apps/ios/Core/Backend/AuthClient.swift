import Foundation

struct NidusError: LocalizedError, Equatable {
    let message: String
    var code: String?
    var status: Int?

    var errorDescription: String? { message }

    static let network = NidusError(message: "Could not reach Nidus. Check your connection and try again.")
    static let unauthorized = NidusError(message: "Your session ended. Sign in again.", code: "UNAUTHORIZED", status: 401)
}

enum PasswordSignInResult {
    case signedIn(token: String, mustChangePassword: Bool)
    case secondFactorRequired
}

/// Better Auth on the Convex site (`https://<deployment>.convex.site/api/auth`).
///
/// No cookies: the session token comes back in Better Auth's `set-auth-token`
/// header (bearer plugin) and goes out as `Authorization: Bearer`. The company
/// is picked with the same `x-itam-company` header the web sign-in sends.
struct AuthClient {
    let backend: Backend

    static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.urlCache = nil
        config.timeoutIntervalForRequest = 30
        return URLSession(configuration: config)
    }()

    private func url(_ path: String) -> URL {
        backend.siteURL.appending(path: "api/auth").appending(path: path)
    }

    // MARK: Company email and password

    func signInWithPassword(slug: String, email: String, password: String, code: String?) async throws -> PasswordSignInResult {
        var body: [String: String] = ["email": email, "password": password]
        if let code, !code.isEmpty { body["code"] = code }
        let (data, response) = try await send("company/sign-in", method: "POST", slug: slug, json: body)
        let payload = try? JSONDecoder().decode(PasswordPayload.self, from: data)
        if payload?.secondFactorRequired == true {
            return .secondFactorRequired
        }
        guard let token = response.value(forHTTPHeaderField: "set-auth-token"), !token.isEmpty else {
            throw NidusError(message: "Sign-in failed. Check the company, email and password.")
        }
        return .signedIn(token: token, mustChangePassword: payload?.mustChangePassword == true)
    }

    private struct PasswordPayload: Decodable {
        var ok: Bool?
        var secondFactorRequired: Bool?
        var mustChangePassword: Bool?
    }

    /// Returns the new session token: the server rotates this device's session.
    func changePassword(session: String, current: String, new: String) async throws -> String? {
        let (_, response) = try await send(
            "company/change-password", method: "POST", bearer: session,
            json: ["currentPassword": current, "newPassword": new]
        )
        return response.value(forHTTPHeaderField: "set-auth-token")
    }

    // MARK: Public demo

    /// Signs in as the shared demo user (`lib/demoSignInPlugin.ts`). No credentials; the server rate limits it.
    func signInDemo() async throws -> String {
        let (_, response) = try await send("demo/sign-in", method: "POST", json: [String: String]())
        guard let token = response.value(forHTTPHeaderField: "set-auth-token"), !token.isEmpty else {
            throw NidusError(message: "The demo could not open. Try again in a minute.")
        }
        return token
    }

    // MARK: Create a company (#100, `lib/signupPlugin.ts`)

    /// Emails the owner a confirmation link. Nothing is created until it is opened.
    /// The app always starts the 14-day Business trial; plans are bought in the app afterwards.
    func requestSignup(name: String, slug: String, ownerName: String, email: String, password: String) async throws {
        struct Plan: Encodable { let kind = "trial" }
        struct Body: Encodable {
            let name: String
            let slug: String
            let ownerName: String
            let email: String
            let password: String
            let plan = Plan()
            let client = "ios"
        }
        _ = try await send(
            "signup/request", method: "POST",
            json: Body(name: name, slug: slug, ownerName: ownerName, email: email, password: password)
        )
    }

    enum SignupConfirmation {
        case signedIn(token: String, slug: String)
        /// The link was used before (or the session could not start): sign in with the password.
        case alreadyConfirmed(slug: String?)
    }

    /// Uses the emailed link: creates the company and signs the owner in.
    func confirmSignup(token: String) async throws -> SignupConfirmation {
        let (data, response) = try await send("signup/confirm", method: "POST", json: ["token": token])
        struct Payload: Decodable { let ok: Bool?; let slug: String? }
        let payload = try? JSONDecoder().decode(Payload.self, from: data)
        if payload?.ok == true, let slug = payload?.slug,
           let session = response.value(forHTTPHeaderField: "set-auth-token"), !session.isEmpty {
            return .signedIn(token: session, slug: slug)
        }
        return .alreadyConfirmed(slug: payload?.slug)
    }

    // MARK: Microsoft (ASWebAuthenticationSession handoff)

    /// The page the sign-in sheet opens. See `packages/convex/convex/lib/mobileAuthPlugin.ts`.
    /// `universalLink` false sends the browser back to `nidus://sso` (the Mac app, which signs in in the default browser).
    func microsoftStartURL(slug: String, challenge: String, universalLink: Bool? = nil) -> URL {
        var components = URLComponents(
            url: backend.ssoOrigin(slug: slug).appending(path: "api/auth/mobile/sso/start"),
            resolvingAgainstBaseURL: false
        )!
        components.queryItems = [
            URLQueryItem(name: "company", value: slug),
            URLQueryItem(name: "challenge", value: challenge),
        ]
        // Production returns through the https Universal Link only this app can claim.
        if universalLink ?? backend.usesUniversalLinkCallback {
            components.queryItems?.append(URLQueryItem(name: "callback", value: "https"))
        }
        return components.url!
    }

    func exchangeMicrosoftCode(_ code: String, verifier: String) async throws -> String {
        let (data, _) = try await send("mobile/sso/exchange", method: "POST", json: ["code": code, "verifier": verifier])
        struct Payload: Decodable { let token: String }
        guard let payload = try? JSONDecoder().decode(Payload.self, from: data), !payload.token.isEmpty else {
            throw NidusError(message: "Microsoft sign-in did not complete. Try again.")
        }
        return payload.token
    }

    // MARK: Session

    /// A short-lived Convex JWT for this session (`@convex-dev/better-auth`).
    func convexToken(session: String) async throws -> String {
        let (data, _) = try await send("convex/token", method: "GET", bearer: session)
        struct Payload: Decodable { let token: String? }
        guard let token = (try? JSONDecoder().decode(Payload.self, from: data))?.token, !token.isEmpty else {
            throw NidusError.unauthorized
        }
        return token
    }

    func signOut(session: String) async {
        _ = try? await send("sign-out", method: "POST", bearer: session, json: [String: String]())
    }

    /// A signed-in POST to a Better Auth plugin endpoint (owner recovery).
    func post(_ path: String, slug: String, session: String, json: [String: String]) async throws {
        _ = try await send(path, method: "POST", slug: slug, bearer: session, json: json)
    }

    // MARK: Transport

    private func send(
        _ path: String,
        method: String,
        slug: String? = nil,
        bearer: String? = nil,
        json: (any Encodable)? = nil
    ) async throws -> (Data, HTTPURLResponse) {
        var request = URLRequest(url: url(path))
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "accept")
        if let slug { request.setValue(slug, forHTTPHeaderField: "x-itam-company") }
        if let bearer { request.setValue("Bearer \(bearer)", forHTTPHeaderField: "authorization") }
        if let json {
            request.setValue("application/json", forHTTPHeaderField: "content-type")
            request.httpBody = try JSONEncoder().encode(json)
        }
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await Self.session.data(for: request)
        } catch {
            throw NidusError.network
        }
        guard let http = response as? HTTPURLResponse else { throw NidusError.network }
        guard (200..<300).contains(http.statusCode) else {
            throw Self.error(from: data, status: http.statusCode)
        }
        return (data, http)
    }

    static func error(from data: Data, status: Int) -> NidusError {
        struct Payload: Decodable { let message: String?; let code: String? }
        let payload = try? JSONDecoder().decode(Payload.self, from: data)
        if status == 401, payload?.message == nil { return .unauthorized }
        return NidusError(
            message: payload?.message ?? "Something went wrong (\(status)).",
            code: payload?.code,
            status: status
        )
    }
}
