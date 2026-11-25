import Foundation

/// Sends optional fields only when set (Convex `v.optional`), so `nil` never arrives as `null`.
nonisolated struct Args: Encodable {
    var values: [String: AnyEncodable] = [:]
    subscript(key: String) -> (any Encodable)? {
        get { values[key]?.value }
        set { values[key] = newValue.map(AnyEncodable.init) }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Key.self)
        for (key, value) in values { try c.encode(value, forKey: Key(stringValue: key)!) }
    }
    struct Key: CodingKey {
        var stringValue: String
        var intValue: Int? { nil }
        init?(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }
}

nonisolated struct AnyEncodable: Encodable {
    let value: any Encodable
    init(_ value: any Encodable) { self.value = value }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}

extension ConvexClient {
    func call(_ kind: String, _ path: String, _ args: Args = Args()) async throws {
        switch kind {
        case "action": let _: Ignored = try await action(path, args)
        default: let _: Ignored = try await mutation(path, args)
        }
    }
}
