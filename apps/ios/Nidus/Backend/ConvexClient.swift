import Foundation

/// Minimal Convex client over the HTTP API (`POST /api/query|mutation|action`).
///
/// Auth is the Better Auth Convex JWT, fetched from the session token and
/// cached until shortly before it expires. A 401 forces one refresh and retry.
/// Swap for the official `convex-swift` package when live subscriptions are needed.
final class ConvexClient {
    let backend: Backend
    private let sessionToken: () -> String?
    private var jwt: (value: String, expires: Date)?

    init(backend: Backend, sessionToken: @escaping () -> String?) {
        self.backend = backend
        self.sessionToken = sessionToken
    }

    func query<Result: Decodable>(_ path: String, _ args: some Encodable = NoArgs()) async throws -> Result {
        try await call("query", path, args)
    }

    func mutation<Result: Decodable>(_ path: String, _ args: some Encodable = NoArgs()) async throws -> Result {
        try await call("mutation", path, args)
    }

    func action<Result: Decodable>(_ path: String, _ args: some Encodable = NoArgs()) async throws -> Result {
        try await call("action", path, args)
    }

    /// Drops the cached JWT so the next call fetches a fresh one.
    func resetToken() { jwt = nil }

    // MARK: Internals

    private struct Envelope<Args: Encodable>: Encodable {
        let path: String
        let args: Args
        let format = "json"
    }

    private struct Reply<Value: Decodable>: Decodable {
        let status: String
        /// Non-optional on purpose: an optional `Result` still decodes `null`.
        let value: Value
    }

    private struct ErrorReply: Decodable {
        let status: String
        let errorMessage: String?
    }

    private func call<Result: Decodable>(_ kind: String, _ path: String, _ args: some Encodable) async throws -> Result {
        do {
            return try await perform(kind, path, args, forceRefresh: false)
        } catch let error as NidusError where error.status == 401 {
            return try await perform(kind, path, args, forceRefresh: true)
        }
    }

    private func perform<Result: Decodable>(
        _ kind: String, _ path: String, _ args: some Encodable, forceRefresh: Bool
    ) async throws -> Result {
        var request = URLRequest(url: backend.convexURL.appending(path: "api/\(kind)"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        if let token = try await authToken(forceRefresh: forceRefresh) {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
        }
        request.httpBody = try JSONEncoder().encode(Envelope(path: path, args: args))

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await AuthClient.session.data(for: request)
        } catch {
            throw NidusError.network
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 || status == 403 {
            jwt = nil
            throw NidusError.unauthorized
        }
        if let failure = try? JSONDecoder().decode(ErrorReply.self, from: data), failure.status == "error" {
            throw NidusError(message: Self.clean(failure.errorMessage), status: status)
        }
        guard (200..<300).contains(status) else {
            throw NidusError(message: "Convex request failed (\(status)).", status: status)
        }
        do {
            return try JSONDecoder().decode(Reply<Result>.self, from: data).value
        } catch {
            throw NidusError(message: "Unexpected response from \(path): \(error.localizedDescription)")
        }
    }

    private func authToken(forceRefresh: Bool) async throws -> String? {
        guard let session = sessionToken() else { return nil }
        if !forceRefresh, let jwt, jwt.expires.timeIntervalSinceNow > 60 {
            return jwt.value
        }
        let token = try await AuthClient(backend: backend).convexToken(session: session)
        jwt = (token, Self.expiry(of: token) ?? Date().addingTimeInterval(5 * 60))
        return token
    }

    /// Server errors look like "[Request ID: …] Server Error\nUncaught ConvexError: message".
    private static func clean(_ message: String?) -> String {
        guard let message, !message.isEmpty else { return "Something went wrong." }
        let lastLine = message.split(separator: "\n").last.map(String.init) ?? message
        if let range = lastLine.range(of: "Error: ") {
            return String(lastLine[range.upperBound...])
        }
        return lastLine
    }

    private static func expiry(of jwt: String) -> Date? {
        let parts = jwt.split(separator: ".")
        guard parts.count == 3 else { return nil }
        var payload = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while payload.count % 4 != 0 { payload += "=" }
        guard let data = Data(base64Encoded: payload),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let exp = object["exp"] as? TimeInterval
        else { return nil }
        return Date(timeIntervalSince1970: exp)
    }
}

nonisolated struct NoArgs: Encodable {}

/// Decodes and ignores any value (for calls whose result is not needed).
nonisolated struct Ignored: Decodable {
    init(from decoder: Decoder) throws {}
}
