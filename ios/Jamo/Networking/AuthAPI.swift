import Foundation

// The gateway's sign-up and sign-in routes (DESIGN.md §5.1, backend/src/common/contracts/auth.ts).
// Field names match the server exactly; the server refuses unknown fields.

nonisolated struct SignupStartRequest: Encodable, Sendable {
    let email: String
    let preferredName: String
    let country: String
    let locale: String
    let displayCurrency: String
}

nonisolated struct SignupStarted: Decodable, Sendable { let signupId: String }
nonisolated struct SignupCodeRequest: Encodable, Sendable { let signupId: String; let code: String }
nonisolated struct SignupPasswordRequest: Encodable, Sendable { let signupId: String; let password: String }
nonisolated struct SignupIdRequest: Encodable, Sendable { let signupId: String }
nonisolated struct TotpSetup: Decodable, Sendable { let secret: String; let uri: String }

nonisolated struct SignupCompleteRequest: Encodable, Sendable {
    let signupId: String
    let totpCode: String
    let deviceName: String
}

nonisolated struct SignInRequest: Encodable, Sendable {
    let email: String
    let password: String
    let totpCode: String
    let deviceName: String
}

nonisolated struct SignedIn: Decodable, Sendable {
    let sessionToken: String
    let expiresAt: String
}

nonisolated struct SignupCompleted: Decodable, Sendable {
    let sessionToken: String
    let expiresAt: String
    let recoveryCodes: [String]
}

nonisolated struct Profile: Decodable, Equatable, Sendable {
    let preferredName: String
    let country: String
    let locale: String
    let displayCurrency: String
}

// Step-up and the Security Centre (DESIGN.md §5.4, §6.2, §14.8).

nonisolated struct StepUpRequest: Encodable, Sendable { let totpCode: String }
nonisolated struct RemoveDeviceRequest: Encodable, Sendable { let deviceId: String }

nonisolated struct DeviceSummary: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let name: String
    let addedAt: Date
    let lastSeenAt: Date
    /// The device this request came from.
    let current: Bool
    /// Set while the device is in its 24-hour cooling-off.
    let coolingOffUntil: Date?
}

/// A new device asking to be approved from this one (ADR-0028).
nonisolated struct ApprovalRequest: Decodable, Equatable, Identifiable, Sendable {
    let deviceName: String
    let requestedAt: Date

    var id: Date { requestedAt }
}

nonisolated struct SecurityOverview: Decodable, Equatable, Sendable {
    let devices: [DeviceSummary]
    let recoveryCodesRemaining: Int
    let approvalRequest: ApprovalRequest?
}

nonisolated struct RecoveryCodes: Decodable, Sendable { let recoveryCodes: [String] }

// Account recovery (DESIGN.md §5.5, ADR-0027). Signed with this device's key; no session.

nonisolated struct RecoverWithCodeRequest: Encodable, Sendable {
    let email: String
    let password: String
    let recoveryCode: String
}

/// The code path's answer: the recovery to finish and the new authenticator to set up.
nonisolated struct CodeRecoveryStarted: Decodable, Sendable {
    let recoveryId: String
    let secret: String
    let uri: String

    var totp: TotpSetup { TotpSetup(secret: secret, uri: uri) }
}

nonisolated struct RecoveryStarted: Decodable, Sendable { let recoveryId: String }
nonisolated struct RecoverEmailRequest: Encodable, Sendable { let email: String }

nonisolated struct RecoverCompleteCodeRequest: Encodable, Sendable {
    let recoveryId: String
    let totpCode: String
    let deviceName: String
}

nonisolated struct RecoverVerifyEmailRequest: Encodable, Sendable {
    let recoveryId: String
    let code: String
    let totpCode: String
}

nonisolated struct RecoverCompleteEmailRequest: Encodable, Sendable {
    let recoveryId: String
    let password: String
    let deviceName: String
}

// ADR-0028: approval from another device.

nonisolated struct RecoverWithDeviceRequest: Encodable, Sendable {
    let email: String
    let password: String
    let deviceName: String
}

nonisolated struct DeviceRecoveryStarted: Decodable, Sendable {
    let recoveryId: String
    /// Shown on this device, typed on the approving one.
    let approvalCode: String
}

nonisolated struct RecoveryIdRequest: Encodable, Sendable { let recoveryId: String }

/// Not approved yet, or approved with a session.
nonisolated struct DeviceRecoveryStatus: Decodable, Sendable {
    let approved: Bool
    let sessionToken: String?
}

nonisolated struct ApproveDeviceRequest: Encodable, Sendable { let code: String }

nonisolated struct AuthAPI: Sendable {
    let client: GatewayClient

    func startSignup(_ request: SignupStartRequest) async throws(GatewayError) -> SignupStarted {
        try await client.post("/v1/signup/start", body: request, auth: .deviceKey)
    }

    func verifyEmail(signupId: String, code: String) async throws(GatewayError) {
        try await client.post("/v1/signup/verify-email", body: SignupCodeRequest(signupId: signupId, code: code), auth: .deviceKey)
    }

    func setPassword(signupId: String, password: String) async throws(GatewayError) {
        try await client.post(
            "/v1/signup/password", body: SignupPasswordRequest(signupId: signupId, password: password), auth: .deviceKey
        )
    }

    func startTotp(signupId: String) async throws(GatewayError) -> TotpSetup {
        try await client.post("/v1/signup/totp", body: SignupIdRequest(signupId: signupId), auth: .deviceKey)
    }

    func completeSignup(_ request: SignupCompleteRequest) async throws(GatewayError) -> SignupCompleted {
        try await client.post("/v1/signup/complete", body: request, auth: .deviceKey)
    }

    func signIn(_ request: SignInRequest) async throws(GatewayError) -> SignedIn {
        try await client.post("/v1/sign-in", body: request, auth: .deviceKey)
    }

    func signOut(token: String) async throws(GatewayError) {
        try await client.post("/v1/sign-out", auth: .session(token: token))
    }

    func profile(token: String) async throws(GatewayError) -> Profile {
        try await client.get("/v1/me", auth: .session(token: token))
    }

    /// Returns a new session token; the old one stops working (ADR-0004).
    func stepUp(token: String, totpCode: String) async throws(GatewayError) -> SignedIn {
        try await client.post("/v1/step-up", body: StepUpRequest(totpCode: totpCode), auth: .session(token: token))
    }

    func security(token: String) async throws(GatewayError) -> SecurityOverview {
        try await client.get("/v1/security", auth: .session(token: token))
    }

    func removeDevice(token: String, deviceId: String) async throws(GatewayError) {
        try await client.post("/v1/devices/remove", body: RemoveDeviceRequest(deviceId: deviceId), auth: .session(token: token))
    }

    func newRecoveryCodes(token: String) async throws(GatewayError) -> RecoveryCodes {
        try await client.post("/v1/recovery-codes", auth: .session(token: token))
    }

    func startCodeRecovery(_ request: RecoverWithCodeRequest) async throws(GatewayError) -> CodeRecoveryStarted {
        try await client.post("/v1/recover/code/start", body: request, auth: .deviceKey)
    }

    func completeCodeRecovery(_ request: RecoverCompleteCodeRequest) async throws(GatewayError) -> SignedIn {
        try await client.post("/v1/recover/code/complete", body: request, auth: .deviceKey)
    }

    func startEmailRecovery(email: String) async throws(GatewayError) -> RecoveryStarted {
        try await client.post("/v1/recover/email/start", body: RecoverEmailRequest(email: email), auth: .deviceKey)
    }

    func verifyEmailRecovery(_ request: RecoverVerifyEmailRequest) async throws(GatewayError) {
        try await client.post("/v1/recover/email/verify", body: request, auth: .deviceKey)
    }

    func completeEmailRecovery(_ request: RecoverCompleteEmailRequest) async throws(GatewayError) -> SignedIn {
        try await client.post("/v1/recover/email/complete", body: request, auth: .deviceKey)
    }

    func startDeviceRecovery(_ request: RecoverWithDeviceRequest) async throws(GatewayError) -> DeviceRecoveryStarted {
        try await client.post("/v1/recover/device/start", body: request, auth: .deviceKey)
    }

    func completeDeviceRecovery(recoveryId: String) async throws(GatewayError) -> DeviceRecoveryStatus {
        try await client.post("/v1/recover/device/complete", body: RecoveryIdRequest(recoveryId: recoveryId), auth: .deviceKey)
    }

    func approveDevice(token: String, code: String) async throws(GatewayError) {
        try await client.post("/v1/approvals/approve", body: ApproveDeviceRequest(code: code), auth: .session(token: token))
    }

    func declineDevice(token: String) async throws(GatewayError) {
        try await client.post("/v1/approvals/decline", auth: .session(token: token))
    }
}
