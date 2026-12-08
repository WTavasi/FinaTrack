import Foundation
import Observation
import UIKit

/// The sign-up steps (DESIGN.md §5.1). Each step is one server call; the server keeps the
/// progress for 30 minutes, bound to this device's key, so going back means starting over.
@MainActor
@Observable
final class SignUpFlow {
    enum Step: Equatable {
        case details, emailCode, password, authenticator, recoveryCodes
    }

    private(set) var step: Step = .details
    private(set) var isBusy = false
    var message: String?

    // Details
    var email = ""
    var preferredName = ""
    var country = Locale.current.region?.identifier ?? "KE"
    var displayCurrency = Locale.current.currency?.identifier ?? "KES"

    // Later steps
    private(set) var totp: TotpSetup?
    private(set) var recoveryCodes: [String] = []
    private var signupId: String?
    private var sessionToken: String?

    private let session: AppSession

    init(session: AppSession) {
        self.session = session
    }

    var detailsAreValid: Bool {
        Self.looksLikeEmail(email) && !preferredName.trimmingCharacters(in: .whitespaces).isEmpty
    }

    func submitDetails() async {
        await run(.general) { api in
            try self.session.prepareDeviceKey()
            let started = try await api.startSignup(SignupStartRequest(
                email: self.email.trimmingCharacters(in: .whitespaces).lowercased(),
                preferredName: self.preferredName.trimmingCharacters(in: .whitespaces),
                country: self.country,
                locale: Self.serverLocale(),
                displayCurrency: self.displayCurrency
            ))
            self.signupId = started.signupId
            self.step = .emailCode
        }
    }

    func submitEmailCode(_ code: String) async {
        guard let signupId else { return startOver() }
        await run(.emailCode) { api in
            try await api.verifyEmail(signupId: signupId, code: code)
            self.step = .password
        }
    }

    func submitPassword(_ password: String) async {
        guard let signupId else { return startOver() }
        await run(.password) { api in
            try await api.setPassword(signupId: signupId, password: password)
            self.step = .authenticator
        }
    }

    func loadAuthenticator() async {
        guard let signupId, totp == nil, !isBusy else { return }
        await run(.general) { api in
            self.totp = try await api.startTotp(signupId: signupId)
        }
    }

    func submitAuthenticatorCode(_ code: String) async {
        guard let signupId else { return startOver() }
        await run(.authenticatorCode) { api in
            let completed = try await api.completeSignup(SignupCompleteRequest(
                signupId: signupId, totpCode: code, deviceName: Self.deviceName()
            ))
            // Held in memory until the recovery codes are confirmed as saved.
            self.sessionToken = completed.sessionToken
            self.recoveryCodes = completed.recoveryCodes
            self.signupId = nil
            self.totp = nil
            self.step = .recoveryCodes
        }
    }

    func finish() {
        guard let sessionToken else { return startOver() }
        recoveryCodes = []
        self.sessionToken = nil
        session.didSignIn(token: sessionToken)
    }

    func startOver() {
        signupId = nil
        totp = nil
        sessionToken = nil
        recoveryCodes = []
        message = nil
        step = .details
    }

    // MARK: Helpers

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

    static func looksLikeEmail(_ text: String) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        return trimmed.count <= 254 && trimmed.range(of: #"^[^@\s]+@[^@\s]+\.[^@\s]+$"#, options: .regularExpression) != nil
    }

    /// The server accepts `ll` or `ll-RR`.
    static func serverLocale(_ locale: Locale = .current) -> String {
        let language = locale.language.languageCode?.identifier.lowercased() ?? "en"
        guard language.count <= 3, language.allSatisfy(\.isLetter) else { return "en" }
        if let region = locale.region?.identifier, region.count == 2 { return "\(language)-\(region)" }
        return language
    }

    /// A generic model name ("iPhone"); never the owner's personal device name.
    static func deviceName() -> String {
        UIDevice.current.model
    }

    static let countries: [String] = Locale.Region.isoRegions
        .map(\.identifier)
        .filter { $0.count == 2 && $0.allSatisfy(\.isLetter) }
        .sorted { displayName(country: $0) < displayName(country: $1) }

    static let currencies: [String] = Locale.commonISOCurrencyCodes.sorted()

    static func displayName(country code: String) -> String {
        Locale.current.localizedString(forRegionCode: code) ?? code
    }
}
