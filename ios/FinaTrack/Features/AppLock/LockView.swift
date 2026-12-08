import SwiftUI

/// The app lock (DESIGN.md §5.2, §5.3): Face ID if turned on, otherwise the PIN. After five
/// wrong PINs the app signs out and removes this phone's keys.
struct LockView: View {
    let session: AppSession

    @State private var pin = ""
    @State private var message: String?
    @State private var confirmingSignOut = false

    var body: some View {
        VStack(spacing: Spacing.xl) {
            Spacer()
            Image(systemName: "lock.fill")
                .font(.largeTitle)
                .foregroundStyle(Color.accentColor)
                .accessibilityHidden(true)
            Text("Enter your PIN")
                .font(.title2.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
            DigitsField(text: $pin, concealed: true, accessibilityLabel: "PIN") { check() }
            FormMessage(text: message)
            if session.faceIDEnabled {
                Button("Use Face ID", systemImage: "faceid") {
                    Task { await session.unlockWithBiometrics() }
                }
            }
            Spacer()
            Button("Sign out", role: .destructive) { confirmingSignOut = true }
                .confirmationDialog("Sign out of FinaTrack on this phone?", isPresented: $confirmingSignOut, titleVisibility: .visible) {
                    Button("Sign out", role: .destructive) { Task { await session.signOut() } }
                }
        }
        .padding(Spacing.xl)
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
