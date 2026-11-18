import Foundation
import Security

/// Better Auth session tokens, one Keychain item per backend so a dev session
/// is never sent to production (or the other way round).
///
/// On a Mac the token lives in the data protection keychain, which is shared by every build signed by the
/// same team. The older login keychain ties an item to the exact build that wrote it, so each update asked
/// for the keychain password ("wants to use your confidential information"). A token found there is moved
/// once, then deleted. A build that can't use the data protection keychain (unsigned local builds) keeps
/// using the login keychain.
enum SessionKeychain {
    private static let service = "sh.nidus.app.session"

    static func token(for backend: Backend) -> String? {
        if let token = read(baseQuery(backend)) { return token }
        #if os(macOS)
        // Move a token an earlier build left in the login keychain (this may ask once).
        if let token = read(legacyQuery(backend)) {
            if write(token, baseQuery(backend)) {
                SecItemDelete(legacyQuery(backend) as CFDictionary)
            }
            return token
        }
        #endif
        return nil
    }

    static func save(_ token: String, for backend: Backend) {
        if write(token, baseQuery(backend)) { return }
        #if os(macOS)
        _ = write(token, legacyQuery(backend))
        #endif
    }

    static func clear(for backend: Backend) {
        SecItemDelete(baseQuery(backend) as CFDictionary)
        #if os(macOS)
        SecItemDelete(legacyQuery(backend) as CFDictionary)
        #endif
    }

    // MARK: Internals

    private static func read(_ base: [String: Any]) -> String? {
        var query = base
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data
        else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// False when the keychain refused (for example, no entitlement for the data protection keychain).
    private static func write(_ token: String, _ base: [String: Any]) -> Bool {
        let data = Data(token.utf8)
        let status = SecItemUpdate(base as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecSuccess { return true }
        guard status == errSecItemNotFound else { return false }
        var add = base
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    private static func baseQuery(_ backend: Backend) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: backend.rawValue,
            // Always the case on iPhone and iPad; on a Mac it avoids the login keychain's per-build prompts.
            kSecUseDataProtectionKeychain as String: true,
        ]
    }

    #if os(macOS)
    private static func legacyQuery(_ backend: Backend) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: backend.rawValue,
        ]
    }
    #endif
}
