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
        GeometryReader { proxy in
            VStack(alignment: .leading, spacing: Spacing.xl) {
                switch stage {
                case .choose:
                    StepHeader(
                        title: "Choose a PIN",
                        detail: "Six digits to unlock FinaTrack on this phone. It's separate from your phone's passcode."
                    )
                    DigitsField(text: $pin, concealed: true, accessibilityLabel: "PIN") { chosen() }
                        .frame(maxWidth: .infinity)
                case .confirm:
                    StepHeader(title: "Enter it again", detail: "To make sure it's the PIN you meant.")
                    DigitsField(text: $pin, concealed: true, accessibilityLabel: "Confirm PIN") { confirmed() }
                        .frame(maxWidth: .infinity)
                case .biometrics:
                    StepHeader(
                        title: "Use Face ID?",
                        detail: "Unlock with Face ID instead of typing your PIN. Your PIN still works, and is asked for if Face ID fails."
                    )
                    PrimaryButton(title: "Use Face ID") { save(faceID: true) }
                    Button("Not now") { save(faceID: false) }
                        .frame(maxWidth: .infinity)
                }
                FormMessage(text: message)
                Spacer()
            }
            .padding(.horizontal, Spacing.screenMargin(for: proxy.size.width))
            .padding(.vertical, Spacing.xxl)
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
