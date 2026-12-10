import SwiftUI

/// A new password and its confirmation, with the length rule shown as the person types. The
/// server applies the full policy (12+ characters, breached-password list; DESIGN.md §5.1).
struct NewPasswordFields: View {
    @Binding var password: String
    @Binding var confirmation: String
    let identifierPrefix: String

    var body: some View {
        LabeledField(label: "Password", footer: "A long phrase is easiest to remember.", focusOnAppear: true) {
            SecureField("", text: $password)
                .textContentType(.newPassword)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .accessibilityIdentifier("\(identifierPrefix)-password")
        }
        LabeledField(label: "Confirm password") {
            SecureField("", text: $confirmation)
                .textContentType(.newPassword)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .accessibilityIdentifier("\(identifierPrefix)-password-confirm")
        }
        if let problem = Self.problem(password, confirmation: confirmation), !password.isEmpty {
            Text(problem).font(.footnote).foregroundStyle(.secondary)
        }
    }

    static func problem(_ password: String, confirmation: String) -> LocalizedStringKey? {
        if password.count < 12 { return "Use 12 or more characters." }
        if password.count > 128 { return "Use 128 characters or fewer." }
        if password != confirmation { return "The passwords don't match." }
        return nil
    }
}
