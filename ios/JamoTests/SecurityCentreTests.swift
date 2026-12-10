import Foundation
import Testing
@testable import Jamo

// Step-up and the Security Centre (DESIGN.md §5.4, §6.2, §14.8), against GatewayStub.

@MainActor
@Suite("Step-up and Security Centre")
struct SecurityCentreTests {
    /// A signed-in session on a scratch Keychain, talking to the stub gateway.
    private func makeSession(_ keychain: Keychain, token: String) throws -> AppSession {
        try CryptoLayer.createDeviceKey(keychain: keychain)
        try keychain.write(.sessionToken, Data(token.utf8))
        let client = GatewayClient(
            baseURL: try #require(URL(string: "https://gateway.test")),
            keychain: keychain,
            session: GatewayClient.makeSession(protocolClasses: [GatewayStub.self])
        )
        let defaults = try #require(UserDefaults(suiteName: "test.\(UUID().uuidString)"))
        return AppSession(api: AuthAPI(client: client), keychain: keychain, defaults: defaults)
    }

    @Test("Step-up replaces the stored token with the rotated one")
    func stepUpRotates() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let session = try makeSession(keychain, token: GatewayStub.freshToken)

        try await session.stepUp(code: "123456")
        #expect(session.sessionToken() == GatewayStub.rotatedToken)
    }

    @Test("A session the server has ended signs this phone out", .tags(.failClosed))
    func endedSessionSignsOut() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let session = try makeSession(keychain, token: "ended-token")

        await #expect(throws: GatewayError.unauthenticated) { try await session.stepUp(code: "123456") }
        #expect(session.phase == .signedOut)
        #expect(session.signedOutReason == .sessionEnded)
        #expect(session.sessionToken() == nil)
        #expect(!CryptoLayer.hasDeviceKey(keychain: keychain))
    }

    @Test("The overview decodes, and a device in cooling-off can remove only itself")
    func coolingOffRules() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let model = SecurityCentre(session: try makeSession(keychain, token: GatewayStub.freshToken))
        await model.load()

        let overview = try #require(model.overview)
        #expect(overview.recoveryCodesRemaining == 9)
        let this = try #require(model.thisDevice)
        let other = try #require(overview.devices.first { !$0.current })
        #expect(model.isCoolingOff(this))
        #expect(!model.isCoolingOff(other))
        #expect(model.canRemove(this))
        #expect(!model.canRemove(other))
    }

    @Test("When the server asks for step-up, the action waits for it; no error is shown")
    func stepUpRequired() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let model = SecurityCentre(session: try makeSession(keychain, token: GatewayStub.freshToken))

        await model.perform(.newRecoveryCodes)
        #expect(model.stepUpFor == .newRecoveryCodes)
        #expect(model.message == nil)
        #expect(model.newCodes == nil)
    }

    @Test("A sign-in request is shown; only the code the new device shows approves it (ADR-0028)")
    func approval() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let model = SecurityCentre(session: try makeSession(keychain, token: GatewayStub.freshToken))
        await model.load()
        #expect(model.overview?.approvalRequest?.deviceName == "Amina's new iPhone")

        #expect(await model.approve(code: "000000") == AuthMessages.text(for: .server("validation_failed"), in: .approvalCode))
        #expect(await model.approve(code: GatewayStub.approvalCode) == nil)
        await model.decline()
        #expect(model.message == nil)
    }

    @Test("Approving asks for the app lock again: the PIN, with the same attempt counter", .tags(.failClosed))
    func approvalNeedsPin() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let session = try makeSession(keychain, token: GatewayStub.freshToken)
        try CryptoLayer.setPin("482915", keychain: keychain)

        #expect(session.confirmPin("111111") == .wrong(remaining: 4))
        #expect(session.confirmPin("482915") == .correct)
        // Face ID is off, so it never stands in for the PIN.
        #expect(await session.confirmWithBiometrics(reason: "test") == false)
    }

    @Test("A refused removal shows a plain message and keeps the device signed in")
    func coolingOffRefusal() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let session = try makeSession(keychain, token: GatewayStub.freshToken)
        let model = SecurityCentre(session: session)
        await model.load()
        let other = try #require(model.overview?.devices.first { !$0.current })

        await model.perform(.remove(other))
        #expect(model.message == AuthMessages.text(for: .server("cooling_off"), in: .general))
        #expect(model.stepUpFor == nil)
        #expect(session.sessionToken() == GatewayStub.freshToken)
    }
}

@Suite("Gateway dates")
struct GatewayDateTests {
    private struct Stamp: Decodable { let time: Date }

    @Test("ISO 8601 with or without milliseconds")
    func accepted() throws {
        let withMillis = try GatewayClient.decoder.decode(Stamp.self, from: Data(#"{"time":"2026-12-08T07:00:00.250Z"}"#.utf8))
        let without = try GatewayClient.decoder.decode(Stamp.self, from: Data(#"{"time":"2026-12-08T07:00:00Z"}"#.utf8))
        #expect(withMillis.time.timeIntervalSince(without.time) == 0.25)
    }

    @Test("Anything else fails the response", .tags(.failClosed), arguments: [
        #"{"time":"yesterday"}"#, #"{"time":"2026-12-08"}"#, #"{"time":1765177200}"#, #"{"time":null}"#
    ])
    func refused(json: String) {
        #expect(throws: (any Error).self) { try GatewayClient.decoder.decode(Stamp.self, from: Data(json.utf8)) }
    }
}

@Suite("Security messages")
struct SecurityMessageTests {
    @Test("Step-up, cooling-off and not-found read as plain words, never codes", arguments: [
        "step_up_required", "cooling_off", "not_found"
    ])
    func plain(code: String) {
        let text = AuthMessages.text(for: .server(code), in: .general)
        #expect(!text.contains(code))
        #expect(text != AuthMessages.text(for: .unexpected, in: .general))
    }

    @Test("An approval that has ended says so, not that a device is missing")
    func approvalEnded() {
        #expect(AuthMessages.text(for: .server("not_found"), in: .approvalCode)
            != AuthMessages.text(for: .server("not_found"), in: .general))
    }
}
