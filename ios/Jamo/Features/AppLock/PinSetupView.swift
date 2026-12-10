import SwiftUI

/// Choose the app-lock PIN, then optionally Face ID (DESIGN.md §5.2). Shown after every
/// sign-in or sign-up; nothing else is reachable until a PIN is set.
struct PinSetupView: View {
    let session: AppSession

    private enum Stage { case choose, confirm, biometrics }

    @State private var stage = Stage.choose
    @State private var first = ""
    @State private var pin = ""
    @State private var message: String?

    var body: some View {
        Group {
            switch stage {
            case .choose:
                FlowScreen(
                    "Choose a PIN",
                    detail: "Unlocks Jamo on this phone. It's separate from the code that unlocks your iPhone.",
                    message: message
                ) {
                    DigitsField(text: $pin, concealed: true, accessibilityLabel: "PIN") { chosen() }
                } actions: {
                    EmptyView()
                }
            case .confirm:
                FlowScreen("Enter your PIN again", message: message) {
                    DigitsField(text: $pin, concealed: true, accessibilityLabel: "Confirm PIN") { confirmed() }
                } actions: {
                    EmptyView()
                }
            case .biometrics:
                let kind = session.biometricsAvailable ?? .faceID
                FlowScreen(
                    "Use \(kind.name)?",
                    detail: "Your PIN still works if \(kind.name) doesn't.",
                    message: message
                ) {
                    EmptyView()
                } actions: {
                    PrimaryButton(title: "Use \(kind.name)") { save(faceID: true) }
                    Button("Not now") { save(faceID: false) }
                        .buttonStyle(.jamoText)
                }
            }
        }
        .animation(.default, value: stage)
    }

    private func chosen() {
        guard CryptoLayer.isValidPin(pin) else { return }
        if Set(pin).count == 1 || "0123456789".contains(pin) || "9876543210".contains(pin) {
            message = String(localized: "Avoid repeated or sequential digits.")
            pin = ""
            return
        }
        first = pin
        pin = ""
        message = nil
        stage = .confirm
    }

    private func confirmed() {
        guard pin == first else {
            message = String(localized: "The PINs didn't match. Choose one again.")
            first = ""
            pin = ""
            stage = .choose
            return
        }
        message = nil
        if session.biometricsAvailable != nil {
            stage = .biometrics
        } else {
            save(faceID: false)
        }
    }

    private func save(faceID: Bool) {
        do {
            try session.createPin(first, enableFaceID: faceID)
            first = ""
            pin = ""
        } catch {
            message = String(localized: "The PIN couldn't be saved on this phone. Try again.")
            first = ""
            pin = ""
            stage = .choose
        }
    }
}
