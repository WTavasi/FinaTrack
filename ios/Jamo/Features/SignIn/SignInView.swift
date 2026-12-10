import SwiftUI

/// Email, password and authenticator code (DESIGN.md §5.2). One generic answer for any
/// mismatch, so the screen never reveals whether an account exists.
struct SignInView: View {
    let session: AppSession

    @State private var email = ""
    @State private var password = ""
    @State private var code = ""
    @State private var isBusy = false
    @State private var message: String?
    @FocusState private var emailFocused: Bool

    private var canSubmit: Bool {
        SignUpFlow.looksLikeEmail(email) && !password.isEmpty && code.count == 6
    }

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.xl) {
                    StepHeader(title: "Sign in", detail: "Use your email, password and the code from your authenticator app.")
                    VStack(spacing: Spacing.m) {
                        TextField("Email", text: $email)
                            .textContentType(.username)
                            .keyboardType(.emailAddress)
                            .textInputAutocapitalization(.never)
                            .focused($emailFocused)
                            .onAppear { emailFocused = true }
                            .accessibilityIdentifier("signin-email")
                        SecureField("Password", text: $password)
                            .textContentType(.password)
                            .textInputAutocapitalization(.never)
                            .accessibilityIdentifier("signin-password")
                    }
                    .textFieldStyle(.roundedBorder)
                    .autocorrectionDisabled()
                    Text("Authenticator code").font(.callout)
                    DigitsField(text: $code, accessibilityLabel: "Authenticator code", focusOnAppear: false)
                        .frame(maxWidth: .infinity)
                    FormMessage(text: message)
                    PrimaryButton(title: "Sign in", isBusy: isBusy, isEnabled: canSubmit) { submit() }
                    NavigationLink("Can't sign in?") {
                        RecoveryChoiceView(session: session)
                    }
                    .frame(maxWidth: .infinity, minHeight: TouchTarget.minimum)
                    .accessibilityIdentifier("signin-recover")
                }
                .padding(.horizontal, Spacing.screenMargin(for: proxy.size.width))
                .padding(.vertical, Spacing.l)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .navigationBarTitleDisplayMode(.inline)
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
