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
        /// `ConvexError` payloads; the server's `itamError` sends `{ code, message }`.
        struct ErrorData: Decodable {
            let code: String?
            let message: String?
        }

        let status: String
        let errorMessage: String?
        let errorData: ErrorData?

        private enum CodingKeys: String, CodingKey { case status, errorMessage, errorData }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            status = try container.decode(String.self, forKey: .status)
            errorMessage = try? container.decodeIfPresent(String.self, forKey: .errorMessage)
            if let data = try? container.decodeIfPresent(ErrorData.self, forKey: .errorData) {
                errorData = data
            } else if let text = try? container.decodeIfPresent(String.self, forKey: .errorData) {
                errorData = ErrorData(code: nil, message: text)
            } else {
                errorData = nil
            }
        }
    }

    private func call<Result: Decodable>(_ kind: String, _ path: String, _ args: some Encodable) async throws -> Result {
        do {
            return try await perform(kind, path, args, forceRefresh: false)
        } catch let error as NidusError where error.status == 401 || error.code == "UNAUTHENTICATED" {
            // An expired Convex JWT comes back as HTTP 200 with an UNAUTHENTICATED ConvexError.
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
            if let data = failure.errorData, let message = data.message?.nilIfBlank {
                throw NidusError(message: message, code: data.code, status: status)
            }
            throw NidusError(message: Self.clean(failure.errorMessage), status: status)
        }
        guard (200..<300).contains(status) else {
            throw NidusError(message: "Convex request failed (\(status)).", status: status)
        }
        do {
            return try JSONDecoder().decode(Reply<Result>.self, from: data).value
        } catch {
            throw NidusError(message: "Unexpected response from \(path): \(Self.describe(error))")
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

    /// Server errors look like "[Request ID: …] Server Error\nUncaught Error: message\n    at handler (…)".
    /// Dev deployments append a stack trace, so take the "Uncaught …Error:" line, not the last one.
    static func clean(_ message: String?) -> String {
        guard let message, !message.isEmpty else { return "Something went wrong." }
        let lines = message.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }
        let line = lines.first { $0.hasPrefix("Uncaught ") }
            ?? lines.first { !$0.hasPrefix("[Request ID") && !$0.hasPrefix("at ") && $0 != "Server Error" }
        guard let line else { return "Something went wrong on the server. Try again." }
        if let range = line.range(of: "Error: ") {
            return String(line[range.upperBound...])
        }
        return line
    }

    /// A decoding failure with the field it happened at, so a shape mismatch is easy to find.
    private static func describe(_ error: Error) -> String {
        func path(_ context: DecodingError.Context) -> String {
            context.codingPath.map { $0.intValue.map { "[\($0)]" } ?? $0.stringValue }.joined(separator: ".")
        }
        switch error as? DecodingError {
        case let .keyNotFound(key, context): return "missing \(path(context)).\(key.stringValue)"
        case let .typeMismatch(_, context), let .valueNotFound(_, context), let .dataCorrupted(context):
            return "\(path(context)): \(context.debugDescription)"
        default: return error.localizedDescription
        }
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
