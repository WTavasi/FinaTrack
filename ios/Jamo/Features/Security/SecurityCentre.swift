import Foundation
import Observation

/// The Security Centre's state (DESIGN.md §6.2, §14.8). The server decides every rule: when it
/// answers `step_up_required`, the screen asks for an authenticator code and runs the action
/// again; `cooling_off` and everything else become a plain message.
@MainActor
@Observable
final class SecurityCentre {
    enum Action: Identifiable, Equatable {
        case remove(DeviceSummary)
        case newRecoveryCodes

        var id: String {
            switch self {
            case .remove(let device): "remove-\(device.id)"
            case .newRecoveryCodes: "recovery-codes"
            }
        }
    }

    static let recoveryCodeCount = 10

    private(set) var overview: SecurityOverview?
    private(set) var isBusy = false
    var message: String?
    /// The action waiting for step-up; drives the "Confirm it's you" sheet.
    var stepUpFor: Action?
    /// New recovery codes, shown once.
    var newCodes: [String]?

    let session: AppSession

    init(session: AppSession) {
        self.session = session
    }

    var thisDevice: DeviceSummary? { overview?.devices.first(where: \.current) }

    /// True while this device is in its 24-hour cooling-off.
    func isCoolingOff(_ device: DeviceSummary?, now: Date = .now) -> Bool {
        guard let until = device?.coolingOffUntil else { return false }
        return until > now
    }

    /// §6.2: a device in cooling-off may remove only itself.
    func canRemove(_ device: DeviceSummary, now: Date = .now) -> Bool {
        device.current || !isCoolingOff(thisDevice, now: now)
    }

    func load() async {
        do {
            overview = try await session.withSession { api, token throws(GatewayError) in
                try await api.security(token: token)
            }
            message = nil
        } catch {
            message = AuthMessages.text(for: error, in: .general)
        }
    }

    func perform(_ action: Action) async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            try await run(action)
            message = nil
        } catch .server("step_up_required") {
            stepUpFor = action
        } catch {
            message = AuthMessages.text(for: error, in: .general)
        }
    }

    /// Called by the step-up sheet. Returns a message for the sheet, or nil once confirmed
    /// (the waiting action then runs again with the fresh session).
    func confirmStepUp(code: String) async -> String? {
        do {
            try await session.stepUp(code: code)
        } catch {
            return AuthMessages.text(for: error, in: .authenticatorCode)
        }
        let action = stepUpFor
        stepUpFor = nil
        if let action { Task { await perform(action) } }
        return nil
    }

    /// ADR-0028: the code shown on the new device, after the app lock was passed again. Returns
    /// a message for the sheet, or nil once approved.
    func approve(code: String) async -> String? {
        do {
            try await session.withSession { api, token throws(GatewayError) in
                try await api.approveDevice(token: token, code: code)
            }
        } catch {
            return AuthMessages.text(for: error, in: .approvalCode)
        }
        await load()
        return nil
    }

    /// ADR-0028: any signed-in device may decline a request.
    func decline() async {
        guard !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            try await session.withSession { api, token throws(GatewayError) in
                try await api.declineDevice(token: token)
            }
            await load()
        } catch {
            message = AuthMessages.text(for: error, in: .general)
        }
    }

    private func run(_ action: Action) async throws(GatewayError) {
        switch action {
        case .remove(let device):
            let id = device.id
            try await session.withSession { api, token throws(GatewayError) in
                try await api.removeDevice(token: token, deviceId: id)
            }
            if device.current {
                session.didRemoveThisDevice()
            } else {
                await load()
            }
        case .newRecoveryCodes:
            let result = try await session.withSession { api, token throws(GatewayError) in
                try await api.newRecoveryCodes(token: token)
            }
            newCodes = result.recoveryCodes
            await load()
        }
    }
}
