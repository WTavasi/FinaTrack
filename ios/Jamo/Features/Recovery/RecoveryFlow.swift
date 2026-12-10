import Foundation
import Observation

/// Account recovery (DESIGN.md §5.5, ADR-0027, ADR-0028). Three paths, each a few server calls
/// bound to this device's key; the server keeps the progress for a short while (30 minutes, or
/// 10 for an approval), so going back means starting over. Every path ends signed in on this
/// device, which starts its 24-hour cooling-off.
@MainActor
@Observable
final class RecoveryFlow {
    enum Method: Equatable, Sendable {
        /// New phone: the password here, approved from a device that is already signed in.
        case otherDevice
        /// Lost authenticator: a recovery code and the password, then a new authenticator.
        case recoveryCode
        /// Forgotten password: a code sent by email and an authenticator code, then a new password.
        case email
    }

    enum Step: Equatable {
        case details, newAuthenticator, emailCodes, newPassword, awaitingApproval
    }

    let method: Method
    private(set) var step: Step = .details
    private(set) var isBusy = false
    var message: String?

    var email = ""
    var password = ""
    var recoveryCode = ""
    private(set) var totp: TotpSetup?
    /// Approval path: the code to type on the other device.
    private(set) var approvalCode: String?
    private var recoveryId: String?

    private let session: AppSession

    init(method: Method, session: AppSession) {
        self.method = method
        self.session = session
    }

    var detailsAreValid: Bool {
        switch method {
        case .recoveryCode:
            SignUpFlow.looksLikeEmail(email) && !password.isEmpty && Self.normalisedRecoveryCode(recoveryCode) != nil
        case .email:
            SignUpFlow.looksLikeEmail(email)
        case .otherDevice:
            SignUpFlow.looksLikeEmail(email) && !password.isEmpty
        }
    }

    private var normalisedEmail: String {
        email.trimmingCharacters(in: .whitespaces).lowercased()
    }

    // MARK: Lost authenticator

    func submitCodeDetails() async {
        guard let code = Self.normalisedRecoveryCode(recoveryCode) else { return }
        await run(.recoveryCode) { api in
            try self.prepareDeviceKey()
            let started = try await api.startCodeRecovery(RecoverWithCodeRequest(
                email: self.normalisedEmail, password: self.password, recoveryCode: code
            ))
            self.password = ""
            self.recoveryCode = ""
            self.recoveryId = started.recoveryId
            self.totp = started.totp
            self.step = .newAuthenticator
        }
    }

    func submitNewAuthenticatorCode(_ code: String) async {
        guard let recoveryId else { return startOver() }
        await run(.authenticatorCode) { api in
            let signedIn = try await api.completeCodeRecovery(RecoverCompleteCodeRequest(
                recoveryId: recoveryId, totpCode: code, deviceName: SignUpFlow.deviceName()
            ))
            self.finish(token: signedIn.sessionToken)
        }
    }

    // MARK: Forgotten password

    func submitEmail() async {
        await run(.general) { api in
            try self.prepareDeviceKey()
            let started = try await api.startEmailRecovery(email: self.normalisedEmail)
            self.recoveryId = started.recoveryId
            self.step = .emailCodes
        }
    }

    func submitEmailCodes(emailCode: String, totpCode: String) async {
        guard let recoveryId else { return startOver() }
        await run(.recoveryEmailCode) { api in
            try await api.verifyEmailRecovery(RecoverVerifyEmailRequest(
                recoveryId: recoveryId, code: emailCode, totpCode: totpCode
            ))
            self.step = .newPassword
        }
    }

    func submitNewPassword(_ newPassword: String) async {
        guard let recoveryId else { return startOver() }
        await run(.password) { api in
            let signedIn = try await api.completeEmailRecovery(RecoverCompleteEmailRequest(
                recoveryId: recoveryId, password: newPassword, deviceName: SignUpFlow.deviceName()
            ))
            self.finish(token: signedIn.sessionToken)
        }
    }

    // MARK: Approval from another device

    func submitApprovalDetails() async {
        await run(.approvalDetails) { api in
            try self.prepareDeviceKey()
            let started = try await api.startDeviceRecovery(RecoverWithDeviceRequest(
                email: self.normalisedEmail, password: self.password, deviceName: SignUpFlow.deviceName()
            ))
            self.password = ""
            self.recoveryId = started.recoveryId
            self.approvalCode = started.approvalCode
            self.step = .awaitingApproval
        }
    }

    /// Asked when the person taps Continue; there is no polling.
    func checkApproval() async {
        guard let recoveryId else { return startOver() }
        await run(.approvalWait) { api in
            let status = try await api.completeDeviceRecovery(recoveryId: recoveryId)
            if status.approved, let token = status.sessionToken {
                self.finish(token: token)
            } else {
                self.message = String(localized: "Not approved yet. Enter the code on your other device, then tap Continue.")
            }
        }
    }

    func startOver() {
        recoveryId = nil
        totp = nil
        approvalCode = nil
        password = ""
        recoveryCode = ""
        message = nil
        step = .details
    }

    // MARK: Helpers

    /// A fresh device key for every account (the server binds a key to one account).
    private func prepareDeviceKey() throws(CryptoLayerError) {
        if session.phase == .signedOut { try session.prepareDeviceKey() }
    }

    private func finish(token: String) {
        recoveryId = nil
        totp = nil
        approvalCode = nil
        session.didSignIn(token: token)
    }

    private func run(_ context: AuthMessages.Context, _ work: @MainActor (AuthAPI) async throws -> Void) async {
        guard let api = session.api else {
            message = AuthMessages.text(for: .notConfigured, in: context)
            return
        }
        isBusy = true
        message = nil
        defer { isBusy = false }
        do {
            try await work(api)
        } catch let error as GatewayError {
            message = AuthMessages.text(for: error, in: context)
        } catch {
            message = AuthMessages.text(for: .unexpected, in: context)
        }
    }

    /// A recovery code as the server expects it (`xxxxx-xxxxx`, lowercase), whatever spacing,
    /// dashes or capitals were typed; nil if it cannot be one. Crockford-style: the letters
    /// I, L, O and U are never used, so they are refused rather than guessed.
    nonisolated static func normalisedRecoveryCode(_ typed: String) -> String? {
        let allowed = Set("0123456789abcdefghjkmnpqrstvwxyz")
        let characters = typed.lowercased().filter { !$0.isWhitespace && $0 != "-" }
        guard characters.count == 10, characters.allSatisfy(allowed.contains) else { return nil }
        return "\(characters.prefix(5))-\(characters.suffix(5))"
    }
}
