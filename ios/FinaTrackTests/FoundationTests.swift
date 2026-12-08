import Foundation
import Testing
@testable import FinaTrack

@Suite("Crypto layer (ADR-0007)")
struct CryptoLayerTests {
    @Test("randomToken returns base64url of the requested length")
    func tokenLength() throws {
        let token = try CryptoLayer.randomToken(byteCount: 32)
        #expect(token.allSatisfy { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" })
        // 32 bytes -> 43 base64url characters without padding.
        #expect(token.count == 43)
    }

    @Test("randomToken does not repeat")
    func tokensAreUnique() throws {
        let tokens = try Set((0..<500).map { _ in try CryptoLayer.randomToken(byteCount: 16) })
        #expect(tokens.count == 500)
    }

    @Test("randomToken rejects out-of-range sizes", arguments: [0, 8, 15, 65, -1])
    func rejectsBadSizes(byteCount: Int) {
        #expect(throws: CryptoLayerError.invalidArgument) {
            try CryptoLayer.randomToken(byteCount: byteCount)
        }
    }

    @Test("Key operations fail closed without a key (ADR-0010)")
    func failsClosed() {
        let empty = Keychain.scratch()
        #expect(throws: CryptoLayerError.noDeviceKey) {
            try CryptoLayer.signPayload(Data([1]), purpose: .request, keychain: empty)
        }
        #expect(throws: CryptoLayerError.noDeviceKey) {
            try CryptoLayer.devicePublicKey(keychain: empty)
        }
        #expect(throws: CryptoLayerError.notConfigured) {
            try CryptoLayer.encryptField(Data([1]), context: "cache")
        }
        #expect(throws: CryptoLayerError.notConfigured) {
            try CryptoLayer.decryptField(Data([1]), context: "cache")
        }
    }
}

@Suite("Design tokens (DESIGN.md §14)")
struct DesignTokenTests {
    @Test("Spacing scale matches the design document")
    func spacingScale() {
        #expect(Spacing.scale == [4, 8, 12, 16, 20, 24, 32])
    }

    @Test("Screen margin is 16 pt, 20 pt on larger phones")
    func screenMargin() {
        #expect(Spacing.screenMargin(for: 393) == 16)
        #expect(Spacing.screenMargin(for: 440) == 20)
    }

    @Test("Touch targets are at least 44 pt")
    func touchTarget() {
        #expect(TouchTarget.minimum >= 44)
    }

    @Test("Four tabs plus search, in order (§14.7)")
    func tabs() {
        #expect(AppTab.allCases == [.home, .accounts, .activity, .invest, .search])
    }

    @Test("Greeting follows the time of day")
    func greeting() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try #require(TimeZone(identifier: "Africa/Nairobi"))
        func at(_ hour: Int) throws -> Date {
            try #require(calendar.date(from: DateComponents(year: 2026, month: 12, day: 8, hour: hour)))
        }
        #expect(Greeting.forNow(try at(8), calendar: calendar).key == "Good morning")
        #expect(Greeting.forNow(try at(14), calendar: calendar).key == "Good afternoon")
        #expect(Greeting.forNow(try at(21), calendar: calendar).key == "Good evening")
    }
}
