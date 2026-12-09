import SwiftUI

/// A new password and its confirmation, with the length rule shown as the person types. The
/// server applies the full policy (12+ characters, breached-password list; DESIGN.md §5.1).
struct NewPasswordFields: View {
    @Binding var password: String
    @Binding var confirmation: String
    let identifierPrefix: String

    var body: some View {
        VStack(spacing: Spacing.m) {
            SecureField("Password", text: $password)
                .textContentType(.newPassword)
                .accessibilityIdentifier("\(identifierPrefix)-password")
            SecureField("Confirm password", text: $confirmation)
                .textContentType(.newPassword)
                .accessibilityIdentifier("\(identifierPrefix)-password-confirm")
        }
        .textFieldStyle(.roundedBorder)
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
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
