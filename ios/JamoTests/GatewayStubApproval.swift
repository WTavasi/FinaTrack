import Foundation
@testable import Jamo

/// GatewayStub routes for approval from another device (ADR-0028).
extension GatewayStub {
    static let approvalCode = "482913"

    /// The approving device, already behind the stub's session check: only `approvalCode` approves.
    func approvalRoute(_ path: String) {
        guard path == "/v1/approvals/approve" else { return respond(204, Data()) }
        let body = String(bytes: Self.body(of: request), encoding: .utf8) ?? ""
        if body.contains(#""code":"\#(Self.approvalCode)""#) {
            respond(204, Data())
        } else {
            respond(400, Data(#"{"error":{"code":"validation_failed"}}"#.utf8))
        }
    }

    /// The new device, already behind the stub's device-key check. An address starting
    /// "approved" stands for a request the other device has approved; any other waits.
    func deviceRecoveryRoute(_ path: String, body: String) {
        switch path {
        case "/v1/recover/device/start":
            guard body.contains(#""password":"\#(Self.rightPassword)""#) else {
                return respond(401, Data(#"{"error":{"code":"unauthenticated"}}"#.utf8))
            }
            let id = body.contains(#""email":"approved"#) ? "rid-approved" : "rid"
            respond(201, Data(#"{"recoveryId":"\#(id)","approvalCode":"\#(Self.approvalCode)"}"#.utf8))
        case "/v1/recover/device/complete" where body.contains(#""recoveryId":"rid-approved""#):
            let token = Self.recoveredToken
            respond(201, Data(#"{"approved":true,"sessionToken":"\#(token)","expiresAt":"2026-12-30T10:00:00.000Z"}"#.utf8))
        case "/v1/recover/device/complete":
            respond(201, Data(#"{"approved":false}"#.utf8))
        default:
            respond(404, Data(#"{"error":{"code":"not_found"}}"#.utf8))
        }
    }
}
