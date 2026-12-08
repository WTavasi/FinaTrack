import CryptoKit
import Foundation
import Security

// ADR-0007: the ONLY place in the app that touches cryptographic primitives (CryptoKit,
// Security's key and random APIs). SwiftLint enforces this.
//
// Operations that are not built yet FAIL CLOSED by throwing `.notConfigured` (ADR-0010).
// Never replace a throw with a placeholder that "works".

nonisolated enum CryptoLayerError: Error, Equatable, Sendable {
    case notConfigured
    case invalidArgument
    case randomGenerationFailed
    /// No device key: the device is not set up (or was signed out).
    case noDeviceKey
    /// The Secure Enclave or Keychain refused; treat as "cannot continue".
    case keyUnavailable
}

/// What a device signature is for (ADR-0004 request signing; ADR-0015 Tier 1 results).
nonisolated enum DeviceSignaturePurpose: String, Sendable {
    case request
    case verificationResult
}

/// The answer to a PIN check (DESIGN.md §5.2 app lock).
nonisolated enum PinCheck: Equatable, Sendable {
    case correct
    case wrong(remaining: Int)
    /// Too many wrong PINs: the caller must sign out and wipe the device.
    case lockedOut
}

nonisolated enum CryptoLayer {
    private static let tokenBytes = 16...64
    static let maxPinFailures = 5

    // MARK: Random

    /// Cryptographically random bytes as base64url without padding.
    static func randomToken(byteCount: Int) throws(CryptoLayerError) -> String {
        try randomBytes(byteCount).base64URL
    }

    private static func randomBytes(_ count: Int) throws(CryptoLayerError) -> Data {
        guard tokenBytes.contains(count) else { throw .invalidArgument }
        var bytes = [UInt8](repeating: 0, count: count)
        let status = SecRandomCopyBytes(kSecRandomDefault, count, &bytes)
        guard status == errSecSuccess else { throw .randomGenerationFailed }
        return Data(bytes)
    }

    // MARK: Device key (ADR-0004)

    /// Creates a new Secure Enclave P-256 key for this device, replacing any old one. The
    /// Keychain holds only the Secure Enclave's encrypted handle, usable on this device only.
    /// A new key per account: the server binds a device key to one account.
    static func createDeviceKey(keychain: Keychain = .app) throws(CryptoLayerError) {
        let key = try newEnclaveSigningKey()
        // Self-check before anything is registered with this key.
        let probe = Data("JAMO-DEVICE-KEY-CHECK".utf8)
        guard let signature = try? key.signature(for: probe),
              key.publicKey.isValidSignature(signature, for: probe) else { throw .keyUnavailable }
        do { try keychain.write(.deviceKey, key.dataRepresentation) } catch { throw .keyUnavailable }
    }

    static func hasDeviceKey(keychain: Keychain = .app) -> Bool {
        (try? keychain.read(.deviceKey)) != nil
    }

    static func deleteDeviceKey(keychain: Keychain = .app) throws(CryptoLayerError) {
        do { try keychain.delete(.deviceKey) } catch { throw .keyUnavailable }
    }

    /// The device public key as the server expects it: P-256 SPKI DER, base64url.
    static func devicePublicKey(keychain: Keychain = .app) throws(CryptoLayerError) -> String {
        try deviceKey(keychain).publicKey.derRepresentation.base64URL
    }

    /// Signs with the device's Secure Enclave key: ECDSA P-256, SHA-256, DER signature.
    static func signPayload(
        _ data: Data,
        purpose: DeviceSignaturePurpose,
        keychain: Keychain = .app
    ) throws(CryptoLayerError) -> Data {
        _ = purpose
        do {
            return try deviceKey(keychain).signature(for: data).derRepresentation
        } catch let error as CryptoLayerError {
            throw error
        } catch {
            throw .keyUnavailable
        }
    }

    /// Checks a device signature (DER) against a base64url SPKI public key.
    static func verifyDeviceSignature(_ signatureDER: Data, for data: Data, publicKeySPKI: String) -> Bool {
        guard let der = Data(base64URL: publicKeySPKI),
              let key = try? P256.Signing.PublicKey(derRepresentation: der),
              let signature = try? P256.Signing.ECDSASignature(derRepresentation: signatureDER) else { return false }
        return key.isValidSignature(signature, for: data)
    }

    /// ADR-0004: what the device signs for every request; must match the server exactly:
    /// `JAMO-SIG-V1\n<METHOD>\n<path and query>\n<unix seconds>\n<nonce>\n<base64url SHA-256 of body>`
    static func requestSigningInput(method: String, path: String, timestamp: String, nonce: String, body: Data) -> Data {
        let bodyHash = Data(SHA256.hash(data: body)).base64URL
        return Data(["JAMO-SIG-V1", method, path, timestamp, nonce, bodyHash].joined(separator: "\n").utf8)
    }

    // MARK: App lock PIN (DESIGN.md §5.2)
    //
    // No PIN or plain hash is stored. The check value is derived from a Secure Enclave key
    // agreement, so it can only be recomputed on this device: a copied Keychain cannot be
    // brute-forced elsewhere. The failure count is in the Keychain and counted before each
    // check, so killing the app does not reset it.

    static func hasPin(keychain: Keychain = .app) -> Bool {
        (try? keychain.read(.pinVerifier)) != nil
    }

    static func setPin(_ pin: String, keychain: Keychain = .app) throws(CryptoLayerError) {
        guard isValidPin(pin) else { throw .invalidArgument }
        let enclaveKey: SecureEnclave.P256.KeyAgreement.PrivateKey
        do {
            enclaveKey = try SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl: try enclaveAccess())
        } catch {
            throw .keyUnavailable
        }
        let peer = P256.KeyAgreement.PrivateKey().publicKey.rawRepresentation
        let salt = try randomBytes(16)
        let verifier = try pinVerifier(pin, enclaveKey: enclaveKey, peer: peer, salt: salt)
        do {
            try keychain.write(.pinKey, enclaveKey.dataRepresentation)
            try keychain.write(.pinPeer, peer)
            try keychain.write(.pinSalt, salt)
            try keychain.write(.pinVerifier, verifier)
            try keychain.write(.pinFailures, Data([0]))
        } catch {
            throw .keyUnavailable
        }
    }

    private struct StoredPin {
        let key: Data
        let peer: Data
        let salt: Data
        let verifier: Data
    }

    static func checkPin(_ pin: String, keychain: Keychain = .app) throws(CryptoLayerError) -> PinCheck {
        let failures: Int
        let stored: StoredPin
        do {
            failures = Int(try keychain.read(.pinFailures)?.first ?? UInt8(maxPinFailures))
            guard let key = try keychain.read(.pinKey), let peer = try keychain.read(.pinPeer),
                  let salt = try keychain.read(.pinSalt), let verifier = try keychain.read(.pinVerifier) else {
                throw CryptoLayerError.notConfigured
            }
            stored = StoredPin(key: key, peer: peer, salt: salt, verifier: verifier)
        } catch {
            throw .notConfigured
        }
        guard failures < maxPinFailures else { return .lockedOut }
        // Count the attempt first: a check interrupted half-way still counts.
        do { try keychain.write(.pinFailures, Data([UInt8(failures + 1)])) } catch { throw .keyUnavailable }
        guard isValidPin(pin) else { return result(afterFailures: failures + 1) }

        let enclaveKey: SecureEnclave.P256.KeyAgreement.PrivateKey
        do {
            enclaveKey = try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: stored.key)
        } catch {
            throw .keyUnavailable
        }
        let candidate = try pinVerifier(pin, enclaveKey: enclaveKey, peer: stored.peer, salt: stored.salt)
        guard constantTimeEqual(candidate, stored.verifier) else { return result(afterFailures: failures + 1) }
        do { try keychain.write(.pinFailures, Data([0])) } catch { throw .keyUnavailable }
        return .correct
    }

    static func deletePin(keychain: Keychain = .app) throws(CryptoLayerError) {
        do {
            for item in [Keychain.Item.pinKey, .pinPeer, .pinSalt, .pinVerifier, .pinFailures] {
                try keychain.delete(item)
            }
        } catch {
            throw .keyUnavailable
        }
    }

    static func isValidPin(_ pin: String) -> Bool {
        pin.count == 6 && pin.allSatisfy { ("0"..."9").contains($0) }
    }

    private static func result(afterFailures failures: Int) -> PinCheck {
        failures >= maxPinFailures ? .lockedOut : .wrong(remaining: maxPinFailures - failures)
    }

    private static func pinVerifier(
        _ pin: String,
        enclaveKey: SecureEnclave.P256.KeyAgreement.PrivateKey,
        peer: Data,
        salt: Data
    ) throws(CryptoLayerError) -> Data {
        do {
            let peerKey = try P256.KeyAgreement.PublicKey(rawRepresentation: peer)
            let shared = try enclaveKey.sharedSecretFromKeyAgreement(with: peerKey)
            let key = shared.hkdfDerivedSymmetricKey(
                using: SHA256.self,
                salt: salt,
                sharedInfo: Data("JAMO-PIN-V1\n\(pin)".utf8),
                outputByteCount: 32
            )
            return key.withUnsafeBytes { Data($0) }
        } catch {
            throw .keyUnavailable
        }
    }

    private static func constantTimeEqual(_ lhs: Data, _ rhs: Data) -> Bool {
        guard lhs.count == rhs.count else { return false }
        return zip(lhs, rhs).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
    }

    // MARK: Helpers

    private static func enclaveAccess() throws(CryptoLayerError) -> SecAccessControl {
        guard SecureEnclave.isAvailable,
              let access = SecAccessControlCreateWithFlags(
                  nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, .privateKeyUsage, nil
              ) else { throw .keyUnavailable }
        return access
    }

    private static func newEnclaveSigningKey() throws(CryptoLayerError) -> SecureEnclave.P256.Signing.PrivateKey {
        do {
            return try SecureEnclave.P256.Signing.PrivateKey(accessControl: try enclaveAccess())
        } catch {
            throw .keyUnavailable
        }
    }

    private static func deviceKey(_ keychain: Keychain) throws(CryptoLayerError) -> SecureEnclave.P256.Signing.PrivateKey {
        let blob: Data?
        do { blob = try keychain.read(.deviceKey) } catch { throw .keyUnavailable }
        guard let blob else { throw .noDeviceKey }
        do {
            return try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: blob)
        } catch {
            throw .keyUnavailable
        }
    }

    // MARK: Local cache (Phase 2)

    /// Encrypts a value for the local cache (DESIGN.md §9.6). Phase 2.
    static func encryptField(_ plaintext: Data, context: String) throws(CryptoLayerError) -> Data {
        _ = (plaintext, context)
        throw .notConfigured
    }

    /// Decrypts a value from the local cache. Phase 2.
    static func decryptField(_ envelope: Data, context: String) throws(CryptoLayerError) -> Data {
        _ = (envelope, context)
        throw .notConfigured
    }
}

nonisolated extension Data {
    /// base64url without padding (RFC 4648 §5).
    var base64URL: String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    init?(base64URL text: String) {
        var base64 = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
        self.init(base64Encoded: base64)
    }
}
