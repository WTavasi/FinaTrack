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
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.xl) {
                    StepHeader(title: "Confirm it's you", detail: reason)
                    Text("Enter the 6-digit code from your authenticator app.")
                        .font(.callout)
                    DigitsField(text: $code, accessibilityLabel: "Authenticator code") { submit() }
                        .frame(maxWidth: .infinity)
                    FormMessage(text: message)
                    PrimaryButton(title: "Confirm", isBusy: isBusy, isEnabled: code.count == 6) { submit() }
                }
                .padding(Spacing.xl)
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
