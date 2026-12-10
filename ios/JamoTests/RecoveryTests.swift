import Foundation
import Testing
@testable import Jamo

// Account recovery (DESIGN.md §5.5, ADR-0027, ADR-0028), against GatewayStub.

@MainActor
@Suite("Account recovery")
struct RecoveryTests {
    /// A signed-out app on a scratch Keychain, talking to the stub gateway.
    private func makeSession(_ keychain: Keychain) throws -> AppSession {
        let client = GatewayClient(
            baseURL: try #require(URL(string: "https://gateway.test")),
            keychain: keychain,
            session: GatewayClient.makeSession(protocolClasses: [GatewayStub.self])
        )
        let defaults = try #require(UserDefaults(suiteName: "test.\(UUID().uuidString)"))
        return AppSession(api: AuthAPI(client: client), keychain: keychain, defaults: defaults)
    }

    @Test("A typed recovery code is tidied into the server's form, or refused", arguments: [
        ("abcde-fghjk", "abcde-fghjk"),
        ("ABCDE FGHJK", "abcde-fghjk"),
        ("abcdefghjk", "abcde-fghjk"),
        (" ab cde-fg hjk ", "abcde-fghjk")
    ])
    func tidiesRecoveryCode(typed: String, expected: String) {
        #expect(RecoveryFlow.normalisedRecoveryCode(typed) == expected)
    }

    @Test("Codes that can't be recovery codes are refused before sending", arguments: [
        "", "abcde", "abcde-fghjkm", "abcde-fghjl", "abcde-fghjo", "abcde-fghj!"
    ])
    func refusesBadRecoveryCode(typed: String) {
        #expect(RecoveryFlow.normalisedRecoveryCode(typed) == nil)
    }

    @Test("Lost authenticator: code and password, then a new authenticator, ends signed in")
    func codePath() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let session = try makeSession(keychain)
        let flow = RecoveryFlow(method: .recoveryCode, session: session)
        flow.email = "Amina@Example.com "
        flow.password = GatewayStub.rightPassword
        flow.recoveryCode = "ABCDE FGHJK"
        #expect(flow.detailsAreValid)

        await flow.submitCodeDetails()
        #expect(flow.message == nil)
        #expect(flow.step == .newAuthenticator)
        #expect(flow.totp?.secret.count == 32)
        // The password and code are not kept once they have been used.
        #expect(flow.password.isEmpty && flow.recoveryCode.isEmpty)

        await flow.submitNewAuthenticatorCode("123456")
        #expect(session.sessionToken() == GatewayStub.recoveredToken)
        #expect(session.phase != .signedOut)
    }

    @Test("Wrong details get one plain answer and nothing moves on", .tags(.failClosed))
    func codePathRefused() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let session = try makeSession(keychain)
        let flow = RecoveryFlow(method: .recoveryCode, session: session)
        flow.email = "amina@example.com"
        flow.password = "not the password"
        flow.recoveryCode = "abcde-fghjk"

        await flow.submitCodeDetails()
        #expect(flow.step == .details)
        #expect(flow.message == AuthMessages.text(for: .unauthenticated, in: .recoveryCode))
        #expect(session.sessionToken() == nil)
    }

    @Test("Forgotten password: email, both codes, then a new password, ends signed in")
    func emailPath() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let session = try makeSession(keychain)
        let flow = RecoveryFlow(method: .email, session: session)
        flow.email = "amina@example.com"

        await flow.submitEmail()
        #expect(flow.step == .emailCodes)

        await flow.submitEmailCodes(emailCode: "654321", totpCode: "000000")
        #expect(flow.step == .emailCodes)
        #expect(flow.message == AuthMessages.text(for: .unauthenticated, in: .recoveryEmailCode))

        await flow.submitEmailCodes(emailCode: "654321", totpCode: "123456")
        #expect(flow.message == nil)
        #expect(flow.step == .newPassword)

        await flow.submitNewPassword("a brand new long passphrase")
        #expect(session.sessionToken() == GatewayStub.recoveredToken)
    }

    @Test("Another device: the password here, then a code to show; signed in once it is approved")
    func approvalPath() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let session = try makeSession(keychain)
        let flow = RecoveryFlow(method: .otherDevice, session: session)
        flow.email = "approved@example.com"
        flow.password = GatewayStub.rightPassword
        #expect(flow.detailsAreValid)

        await flow.submitApprovalDetails()
        #expect(flow.message == nil)
        #expect(flow.step == .awaitingApproval)
        #expect(flow.approvalCode == GatewayStub.approvalCode)
        #expect(flow.password.isEmpty)

        await flow.checkApproval()
        #expect(session.sessionToken() == GatewayStub.recoveredToken)
        #expect(flow.approvalCode == nil)
    }

    @Test("Until the other device approves, Continue says so and nothing changes")
    func approvalWaits() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let session = try makeSession(keychain)
        let flow = RecoveryFlow(method: .otherDevice, session: session)
        flow.email = "amina@example.com"
        flow.password = GatewayStub.rightPassword
        await flow.submitApprovalDetails()

        await flow.checkApproval()
        #expect(flow.step == .awaitingApproval)
        #expect(flow.message != nil)
        #expect(session.sessionToken() == nil)
    }

    @Test("A wrong password does not start an approval request", .tags(.failClosed))
    func approvalRefused() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let flow = RecoveryFlow(method: .otherDevice, session: try makeSession(keychain))
        flow.email = "amina@example.com"
        flow.password = "not the password"

        await flow.submitApprovalDetails()
        #expect(flow.step == .details)
        #expect(flow.approvalCode == nil)
        #expect(flow.message == AuthMessages.text(for: .unauthenticated, in: .approvalDetails))
    }

    @Test("Starting over forgets the recovery")
    func startOver() async throws {
        let keychain = Keychain.scratch()
        defer { try? keychain.deleteAll() }
        let flow = RecoveryFlow(method: .email, session: try makeSession(keychain))
        flow.email = "amina@example.com"
        await flow.submitEmail()
        flow.startOver()
        #expect(flow.step == .details)
        await flow.submitEmailCodes(emailCode: "654321", totpCode: "123456")
        #expect(flow.step == .details)
    }
}
