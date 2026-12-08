import Foundation
import Security

nonisolated enum KeychainError: Error, Equatable, Sendable {
    case unavailable(OSStatus)
}

/// The app's Keychain items (DESIGN.md §5.3, §9.6): `WhenUnlockedThisDeviceOnly`, never
/// synchronised to iCloud and never in backups. Only code under `Security/` uses it.
nonisolated struct Keychain: Sendable {
    /// Every item the app stores. One place, so sign-out can remove them all.
    enum Item: String, CaseIterable, Sendable {
        case sessionToken = "session-token"
        case deviceKey = "device-key"
        case pinKey = "pin-key"
        case pinPeer = "pin-peer"
        case pinSalt = "pin-salt"
        case pinVerifier = "pin-verifier"
        case pinFailures = "pin-failures"
    }

    /// Tests use their own service, so they never touch the app's items.
    let service: String

    static let app = Self(service: "com.finatrack.app")

    func read(_ item: Item) throws(KeychainError) -> Data? {
        var query = baseQuery(item)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        switch status {
        case errSecSuccess: return result as? Data
        case errSecItemNotFound: return nil
        default: throw .unavailable(status)
        }
    }

    func write(_ item: Item, _ data: Data) throws(KeychainError) {
        let attributes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        let status = SecItemUpdate(baseQuery(item) as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            var add = baseQuery(item)
            add.merge(attributes) { _, new in new }
            let added = SecItemAdd(add as CFDictionary, nil)
            guard added == errSecSuccess else { throw .unavailable(added) }
        } else if status != errSecSuccess {
            throw .unavailable(status)
        }
    }

    func delete(_ item: Item) throws(KeychainError) {
        let status = SecItemDelete(baseQuery(item) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw .unavailable(status) }
    }

    /// Tries every item even if one fails, so a sign-out never leaves the rest behind; then
    /// reports the first failure.
    func deleteAll() throws(KeychainError) {
        var firstFailure: KeychainError?
        for item in Item.allCases {
            do { try delete(item) } catch { firstFailure = firstFailure ?? error }
        }
        if let firstFailure { throw firstFailure }
    }

    /// The protection class actually stored for an item, for tests (DESIGN.md §9.6).
    func protectionClass(of item: Item) -> String? {
        var query = baseQuery(item)
        query[kSecReturnAttributes as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let attributes = result as? [String: Any] else { return nil }
        return attributes[kSecAttrAccessible as String] as? String
    }

    static var whenUnlockedThisDeviceOnly: String {
        kSecAttrAccessibleWhenUnlockedThisDeviceOnly as String
    }

    private func baseQuery(_ item: Item) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: item.rawValue,
            kSecAttrSynchronizable as String: false,
            kSecUseDataProtectionKeychain as String: true
        ]
    }
}
