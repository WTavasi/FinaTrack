import Foundation

/// What the person sees for a failed request. Plain words, never server details, and the
/// same answer whether or not an account exists (DESIGN.md §5.7).
nonisolated enum AuthMessages {
    enum Context: Sendable {
        case signIn, emailCode, password, authenticatorCode, general
        /// Recovery (ADR-0027): a recovery code with the password, or an emailed code with an authenticator code.
        case recoveryCode, recoveryEmailCode
        /// Approval from another device (ADR-0028): the new device's password, its wait for
        /// approval, and the code typed on the approving device.
        case approvalDetails, approvalWait, approvalCode
    }

    static func text(for error: GatewayError, in context: Context) -> String {
        switch error {
        case .notConfigured:
            return String(localized: "This build can't connect to Jamo.")
        case .offline, .server("service_unavailable"):
            return String(localized: "Can't reach Jamo right now. Try again in a moment.")
        case .server("rate_limited"):
            return String(localized: "Too many attempts. Wait a minute, then try again.")
        case .server("step_up_required"):
            return String(localized: "Confirm it's you to continue.")
        case .server("cooling_off"):
            return String(localized: "This device was added less than 24 hours ago. You can do this once 24 hours have passed.")
        case .server("not_found") where context == .approvalCode:
            return String(localized: "That request has ended. Start again on the new device.")
        case .server("not_found"):
            return String(localized: "That device is no longer on your account.")
        case .server("password_not_allowed"):
            return String(localized: "Choose a different password: use 12 or more characters, and avoid common passwords.")
        case .server("unauthenticated"), .server("validation_failed"):
            return refused(in: context)
        default:
            return String(localized: "Something went wrong. Try again.")
        }
    }

    /// One answer per screen for "refused", whatever the reason (no account enumeration).
    private static func refused(in context: Context) -> String {
        switch context {
        case .signIn: String(localized: "Those details didn't match. Check your email, password and code.")
        case .emailCode: String(localized: "That code didn't match, or it has expired.")
        case .authenticatorCode: String(localized: "That code didn't match. Use the newest code in your authenticator app.")
        case .password: String(localized: "That password can't be used. Try another.")
        case .general: String(localized: "Check the details and try again.")
        case .recoveryCode: String(localized: "Those details didn't match. Check your email, password and recovery code.")
        case .recoveryEmailCode:
            String(localized: "Those codes didn't match. Check the code in your email and use the newest code in your authenticator app.")
        case .approvalDetails: String(localized: "Those details didn't match. Check your email and password.")
        case .approvalWait:
            String(localized: "This request has ended: it was declined, it expired, or the code was entered wrongly too often. Start over.")
        case .approvalCode: String(localized: "That code didn't match the one on the new device.")
        }
    }
}
