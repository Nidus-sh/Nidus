import Foundation
import Security

/// Better Auth session tokens, one Keychain item per backend so a dev session
/// is never sent to production (or the other way round).
enum SessionKeychain {
    private static let service = "sh.nidus.app.session"

    static func token(for backend: Backend) -> String? {
        var query = baseQuery(backend)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data
        else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func save(_ token: String, for backend: Backend) {
        let data = Data(token.utf8)
        let update: [String: Any] = [kSecValueData as String: data]
        let status = SecItemUpdate(baseQuery(backend) as CFDictionary, update as CFDictionary)
        if status == errSecItemNotFound {
            var add = baseQuery(backend)
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(add as CFDictionary, nil)
        }
    }

    static func clear(for backend: Backend) {
        SecItemDelete(baseQuery(backend) as CFDictionary)
    }

    private static func baseQuery(_ backend: Backend) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: backend.rawValue,
        ]
    }
}
