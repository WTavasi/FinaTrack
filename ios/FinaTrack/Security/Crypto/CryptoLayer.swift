import Foundation
import Security

// ADR-0007: the ONLY place in the app that touches cryptographic primitives (CryptoKit,
// Security's key and random APIs). SwiftLint enforces this.
//
// Phase 0 skeleton: the interface is final, but operations that need the Secure Enclave
// device key or server-issued keys are not wired yet and FAIL CLOSED by throwing
// `.notConfigured` (ADR-0010). Never replace a throw with a placeholder that "works".

nonisolated enum CryptoLayerError: Error, Equatable, Sendable {
    case notConfigured
    case invalidArgument
    case randomGenerationFailed
}

/// What a device signature is for (ADR-0004 request signing; ADR-0015 Tier 1 results).
nonisolated enum DeviceSignaturePurpose: String, Sendable {
    case request
    case verificationResult
}

nonisolated enum CryptoLayer {
    private static let tokenBytes = 16...64

    /// Cryptographically random bytes as base64url without padding.
    static func randomToken(byteCount: Int) throws(CryptoLayerError) -> String {
        guard tokenBytes.contains(byteCount) else { throw .invalidArgument }
        var bytes = [UInt8](repeating: 0, count: byteCount)
        let status = SecRandomCopyBytes(kSecRandomDefault, byteCount, &bytes)
        guard status == errSecSuccess else { throw .randomGenerationFailed }
        return Data(bytes).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// Signs with the device's Secure Enclave P-256 key (ADR-0004). Phase 1.
    static func signPayload(_ data: Data, purpose: DeviceSignaturePurpose) throws(CryptoLayerError) -> Data {
        _ = (data, purpose)
        throw .notConfigured
    }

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
