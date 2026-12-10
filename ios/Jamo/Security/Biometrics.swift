import LocalAuthentication

/// Face ID or Touch ID for the app lock (DESIGN.md §5.2). Biometrics only: the fallback is
/// the app's own PIN, never the phone passcode, so `deviceOwnerAuthenticationWithBiometrics`.
nonisolated enum Biometrics {
    enum Kind: Sendable { case faceID, touchID, opticID }

    /// The kind available and enrolled on this device, or nil.
    static var available: Kind? {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else { return nil }
        switch context.biometryType {
        case .faceID: return .faceID
        case .touchID: return .touchID
        case .opticID: return .opticID
        default: return nil
        }
    }

    /// True only for a successful biometric match. Any error, cancel or fallback is false.
    static func authenticate(reason: String) async -> Bool {
        let context = LAContext()
        context.localizedFallbackTitle = String(localized: "Use PIN")
        do {
            return try await context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason)
        } catch {
            return false
        }
    }
}

extension Biometrics.Kind {
    /// The method's own name, so buttons say "Use Touch ID" on a phone with Touch ID
    /// (design-system.md §12.2: name the method, and only one the device has).
    var name: String {
        switch self {
        case .faceID: String(localized: "Face ID")
        case .touchID: String(localized: "Touch ID")
        case .opticID: String(localized: "Optic ID")
        }
    }

    var systemImage: String {
        switch self {
        case .faceID: "faceid"
        case .touchID: "touchid"
        case .opticID: "opticid"
        }
    }
}
