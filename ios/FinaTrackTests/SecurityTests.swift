import Foundation
import Testing
@testable import FinaTrack

extension Keychain {
    /// A namespace of its own for one test. Pair with `defer { try? scratch.deleteAll() }`.
    static func scratch() -> Keychain { Keychain(service: "test.\(UUID().uuidString)") }
}

@Suite("Device key and request signing (ADR-0004)")
struct DeviceKeyTests {
    @Test("Signing input matches the server's vector")
    func signingInputVector() {
        let input = CryptoLayer.requestSigningInput(
            method: "POST", path: "/v1/sign-in", timestamp: "1765195200", nonce: "abcdefghijklmnopqrstuv", body: Data("{}".utf8)
        )
        // SHA-256 of "{}" in base64url, the same value the gateway's tests use.
        let expected = "FT-SIG-V1\nPOST\n/v1/sign-in\n1765195200\nabcdefghijklmnopqrstuv\nRBNvo1WzZ4oRRq0W9-hknpT7T8If536DEMBg9hyq_4o"
        #expect(String(bytes: input, encoding: .utf8) == expected)
    }

    @Test("An empty body hashes like the server's empty body")
    func emptyBody() {
        let input = CryptoLayer.requestSigningInput(method: "GET", path: "/v1/me", timestamp: "1", nonce: "n", body: Data())
        #expect(String(bytes: input, encoding: .utf8)?.hasSuffix("\n47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU") == true)
    }

    @Test("A new device key signs, and the signature verifies against its SPKI")
    func signAndVerify() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try CryptoLayer.createDeviceKey(keychain: scratch)
        #expect(CryptoLayer.hasDeviceKey(keychain: scratch))

        let spki = try CryptoLayer.devicePublicKey(keychain: scratch)
        #expect((80...200).contains(spki.count))
        let message = Data("hello".utf8)
        let signature = try CryptoLayer.signPayload(message, purpose: .request, keychain: scratch)
        #expect(CryptoLayer.verifyDeviceSignature(signature, for: message, publicKeySPKI: spki))
        #expect(!CryptoLayer.verifyDeviceSignature(signature, for: Data("hellO".utf8), publicKeySPKI: spki))
    }

    @Test("Each new device key is different, and deleting it fails closed")
    func freshKeyPerAccount() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try CryptoLayer.createDeviceKey(keychain: scratch)
        let first = try CryptoLayer.devicePublicKey(keychain: scratch)
        try CryptoLayer.createDeviceKey(keychain: scratch)
        #expect(try CryptoLayer.devicePublicKey(keychain: scratch) != first)

        try CryptoLayer.deleteDeviceKey(keychain: scratch)
        #expect(!CryptoLayer.hasDeviceKey(keychain: scratch))
        #expect(throws: CryptoLayerError.noDeviceKey) {
            try CryptoLayer.signPayload(Data([1]), purpose: .request, keychain: scratch)
        }
    }

    @Test("Malformed keys and signatures do not verify")
    func malformedInputs() {
        #expect(!CryptoLayer.verifyDeviceSignature(Data([1, 2, 3]), for: Data(), publicKeySPKI: "not-a-key"))
    }
}

@Suite("App lock PIN (DESIGN.md §5.2)")
struct PinTests {
    @Test("Only six ASCII digits are a PIN", arguments: [
        ("482915", true), ("48291", false), ("4829150", false), ("48291a", false), ("٤٨٢٩١٥", false), ("", false)
    ])
    func validPins(pin: String, valid: Bool) {
        #expect(CryptoLayer.isValidPin(pin) == valid)
    }

    @Test("The right PIN unlocks and resets the count")
    func correctPin() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try CryptoLayer.setPin("482915", keychain: scratch)
        #expect(CryptoLayer.hasPin(keychain: scratch))
        #expect(try CryptoLayer.checkPin("111111", keychain: scratch) == .wrong(remaining: 4))
        #expect(try CryptoLayer.checkPin("482915", keychain: scratch) == .correct)
        #expect(try CryptoLayer.checkPin("111111", keychain: scratch) == .wrong(remaining: 4))
    }

    @Test("Five wrong PINs lock out, and the right PIN no longer helps")
    func lockout() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try CryptoLayer.setPin("482915", keychain: scratch)
        for remaining in [4, 3, 2, 1] {
            #expect(try CryptoLayer.checkPin("000000", keychain: scratch) == .wrong(remaining: remaining))
        }
        #expect(try CryptoLayer.checkPin("000000", keychain: scratch) == .lockedOut)
        #expect(try CryptoLayer.checkPin("482915", keychain: scratch) == .lockedOut)
    }

    @Test("A malformed entry still counts as an attempt")
    func malformedCounts() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try CryptoLayer.setPin("482915", keychain: scratch)
        #expect(try CryptoLayer.checkPin("12", keychain: scratch) == .wrong(remaining: 4))
    }

    @Test("The count survives a restart: it lives in the Keychain")
    func countPersists() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try CryptoLayer.setPin("482915", keychain: scratch)
        _ = try CryptoLayer.checkPin("000000", keychain: scratch)
        // A second Keychain value with the same service is what a relaunch sees.
        let relaunched = Keychain(service: scratch.service)
        #expect(try CryptoLayer.checkPin("000000", keychain: relaunched) == .wrong(remaining: 3))
    }

    @Test("A missing failure count fails closed")
    func missingCountLocks() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try CryptoLayer.setPin("482915", keychain: scratch)
        try scratch.delete(.pinFailures)
        #expect(try CryptoLayer.checkPin("482915", keychain: scratch) == .lockedOut)
    }

    @Test("No stored PIN cannot be checked", .tags(.failClosed))
    func noPin() {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        #expect(!CryptoLayer.hasPin(keychain: scratch))
        #expect(throws: CryptoLayerError.notConfigured) {
            try CryptoLayer.checkPin("482915", keychain: scratch)
        }
    }

    @Test("The PIN itself is never stored")
    func notStored() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try CryptoLayer.setPin("482915", keychain: scratch)
        let pin = Data("482915".utf8)
        for item in Keychain.Item.allCases {
            if let value = try scratch.read(item) {
                #expect(value.range(of: pin) == nil, "\(item.rawValue) holds the PIN")
            }
        }
    }

    @Test("Deleting the PIN removes every part")
    func deletePin() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try CryptoLayer.setPin("482915", keychain: scratch)
        try CryptoLayer.deletePin(keychain: scratch)
        for item in [Keychain.Item.pinKey, .pinPeer, .pinSalt, .pinVerifier, .pinFailures] {
            #expect(try scratch.read(item) == nil)
        }
    }
}

@Suite("Keychain (DESIGN.md §9.6)")
struct KeychainTests {
    @Test("Items are this-device-only and readable only while unlocked")
    func protectionClass() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try scratch.write(.sessionToken, Data("token".utf8))
        #expect(scratch.protectionClass(of: .sessionToken) == Keychain.whenUnlockedThisDeviceOnly)
    }

    @Test("Write replaces, delete removes, deleteAll removes everything")
    func lifecycle() throws {
        let scratch = Keychain.scratch()
        defer { try? scratch.deleteAll() }
        try scratch.write(.sessionToken, Data("one".utf8))
        try scratch.write(.sessionToken, Data("two".utf8))
        #expect(try scratch.read(.sessionToken) == Data("two".utf8))
        try scratch.write(.pinSalt, Data([1]))
        try scratch.deleteAll()
        for item in Keychain.Item.allCases {
            #expect(try scratch.read(item) == nil)
        }
        try scratch.delete(.sessionToken)
    }

    @Test("Services do not see each other's items")
    func isolation() throws {
        let first = Keychain.scratch()
        defer { try? first.deleteAll() }
        let second = Keychain.scratch()
        defer { try? second.deleteAll() }
        try first.write(.sessionToken, Data("a".utf8))
        #expect(try second.read(.sessionToken) == nil)
    }
}

extension Tag {
    @Tag static var failClosed: Self
}
