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
}
