import SwiftUI

/// The app lock (DESIGN.md §5.2, §5.3): Face ID if turned on, otherwise the PIN. After five
/// wrong PINs the app signs out and removes this phone's keys.
struct LockView: View {
    let session: AppSession

    @State private var pin = ""
    @State private var message: String?
    @State private var confirmingSignOut = false

    var body: some View {
        FlowScreen("Enter your PIN", message: message) {
            DigitsField(text: $pin, concealed: true, accessibilityLabel: "PIN") { check() }
        } actions: {
            if session.faceIDEnabled, let kind = session.biometricsAvailable {
                Button("Use \(kind.name)", systemImage: kind.systemImage) {
                    Task { await session.unlockWithBiometrics() }
                }
                .buttonStyle(.jamoSecondary)
            }
            Button("Sign out", role: .destructive) { confirmingSignOut = true }
                .buttonStyle(.jamoText)
                .confirmationDialog("Sign out of Jamo on this phone?", isPresented: $confirmingSignOut, titleVisibility: .visible) {
                    Button("Sign out", role: .destructive) { Task { await session.signOut() } }
                }
        }
        .task { await session.unlockWithBiometrics() }
    }

    private func check() {
        let entered = pin
        pin = ""
        switch session.unlock(pin: entered) {
        case .correct, .lockedOut:
            message = nil
        case let .wrong(remaining):
            message = remaining == 1
                ? String(localized: "Wrong PIN. One try left before you're signed out.")
                : String(localized: "Wrong PIN. \(remaining) tries left.")
        }
    }
}
