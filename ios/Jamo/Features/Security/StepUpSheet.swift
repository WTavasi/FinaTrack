import SwiftUI

/// "Confirm it's you" (DESIGN.md §5.4, §14.8): an authenticator code before a sensitive
/// action, with the reason it is needed. Passkeys and Face ID join when passkeys arrive.
struct StepUpSheet: View {
    @Environment(\.dismiss) private var dismiss
    let reason: LocalizedStringKey
    /// Returns a message to show, or nil when confirmed.
    let confirm: (String) async -> String?

    @State private var code = ""
    @State private var message: String?
    @State private var isBusy = false

    var body: some View {
        NavigationStack {
            FlowScreen("Confirm it's you", detail: reason, message: message) {
                VStack(alignment: .leading, spacing: Spacing.xxs) {
                    FieldLabel("Authenticator code")
                    DigitsField(text: $code, accessibilityLabel: "Authenticator code") { submit() }
                }
            } actions: {
                PrimaryButton(title: "Confirm", isBusy: isBusy, isEnabled: code.count == 6) { submit() }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
        .presentationDetents([.large])
        .interactiveDismissDisabled(isBusy)
    }

    private func submit() {
        guard !isBusy, code.count == 6 else { return }
        isBusy = true
        Task {
            message = await confirm(code)
            isBusy = false
            if message == nil {
                dismiss()
            } else {
                code = ""
            }
        }
    }
}
