import SwiftUI

/// Email, password and authenticator code on one screen (DESIGN.md §5.2). Email and password
/// are asked for together, never the email alone first, and any mismatch gets one generic
/// answer, so the screen never reveals whether an account exists (§5.7).
struct SignInView: View {
    let session: AppSession

    @State private var email = ""
    @State private var password = ""
    @State private var code = ""
    @State private var isBusy = false
    @State private var message: String?

    private var canSubmit: Bool {
        SignUpFlow.looksLikeEmail(email) && !password.isEmpty && code.count == 6
    }

    var body: some View {
        FlowScreen("Sign in", message: message) {
            LabeledField(label: "Email", focusOnAppear: true) {
                TextField("", text: $email)
                    .textContentType(.username)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("signin-email")
            }
            LabeledField(label: "Password") {
                SecureField("", text: $password)
                    .textContentType(.password)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("signin-password")
            }
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                FieldLabel("Authenticator code")
                DigitsField(text: $code, accessibilityLabel: "Authenticator code", focusOnAppear: false)
            }
        } actions: {
            PrimaryButton(title: "Sign in", isBusy: isBusy, isEnabled: canSubmit) { submit() }
            ViewThatFits {
                HStack(spacing: Spacing.xs) { links }
                VStack(spacing: 0) { links }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder private var links: some View {
        NavigationLink("Create an account") {
            SignUpView(session: session)
        }
        .buttonStyle(.jamoText)
        .accessibilityIdentifier("signin-create-account")
        NavigationLink("Can't sign in?") {
            RecoveryChoiceView(session: session)
        }
        .buttonStyle(.jamoText)
        .accessibilityIdentifier("signin-recover")
    }

    private func submit() {
        guard let api = session.api else {
            message = AuthMessages.text(for: .notConfigured, in: .signIn)
            return
        }
        isBusy = true
        message = nil
        let request = SignInRequest(
            email: email.trimmingCharacters(in: .whitespaces).lowercased(),
            password: password,
            totpCode: code,
            deviceName: SignUpFlow.deviceName()
        )
        Task {
            defer { isBusy = false }
            do {
                // A fresh device key for every account (the server binds a key to one account).
                if session.phase == .signedOut { try session.prepareDeviceKey() }
                let signedIn = try await api.signIn(request)
                password = ""
                session.didSignIn(token: signedIn.sessionToken)
            } catch let error as GatewayError {
                code = ""
                message = AuthMessages.text(for: error, in: .signIn)
            } catch {
                message = AuthMessages.text(for: .unexpected, in: .signIn)
            }
        }
    }
}
