import SwiftUI

/// Sign-up, one step per screen (DESIGN.md §5.1).
struct SignUpView: View {
    @State private var flow: SignUpFlow

    init(session: AppSession) {
        _flow = State(initialValue: SignUpFlow(session: session))
    }

    var body: some View {
        Group {
            switch flow.step {
            case .details: DetailsStep(flow: flow)
            case .emailCode: EmailCodeStep(flow: flow)
            case .password: PasswordStep(flow: flow)
            case .authenticator: AuthenticatorStep(flow: flow)
            case .recoveryCodes: RecoveryCodesStep(flow: flow)
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(flow.step != .details)
        .toolbar {
            if flow.step != .details && flow.step != .recoveryCodes {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Start over") { flow.startOver() }
                }
            }
        }
        .animation(.default, value: flow.step)
    }
}

// MARK: Steps

private struct DetailsStep: View {
    @Bindable var flow: SignUpFlow

    var body: some View {
        FlowScreen("Create your account", message: flow.message) {
            LabeledField(label: "Email", focusOnAppear: true) {
                TextField("", text: $flow.email)
                    .textContentType(.emailAddress)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("signup-email")
            }
            LabeledField(label: "Your name", footer: "Only used to greet you.") {
                TextField("", text: $flow.preferredName)
                    .textContentType(.givenName)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("signup-name")
            }
            LabeledField(label: "Country", footer: "Sets formats and the providers you'll see.") {
                MenuField(selection: $flow.country, options: SignUpFlow.countries) { SignUpFlow.displayName(country: $0) }
                    .accessibilityIdentifier("signup-country")
            }
            LabeledField(label: "Display currency") {
                MenuField(selection: $flow.displayCurrency, options: SignUpFlow.currencies) { $0 }
                    .accessibilityIdentifier("signup-currency")
            }
        } actions: {
            PrimaryButton(title: "Continue", isBusy: flow.isBusy, isEnabled: flow.detailsAreValid) {
                Task { await flow.submitDetails() }
            }
        }
    }
}

private struct EmailCodeStep: View {
    let flow: SignUpFlow
    @State private var code = ""

    var body: some View {
        FlowScreen("Check your email", detail: "We sent a code to \(flow.email).", message: flow.message) {
            DigitsField(text: $code, accessibilityLabel: "Email code") { submit() }
        } actions: {
            PrimaryButton(title: "Verify", isBusy: flow.isBusy, isEnabled: code.count == 6) { submit() }
        }
    }

    private func submit() {
        guard !flow.isBusy else { return }
        Task {
            await flow.submitEmailCode(code)
            if flow.message != nil { code = "" }
        }
    }
}

private struct PasswordStep: View {
    let flow: SignUpFlow
    @State private var password = ""
    @State private var confirmation = ""

    var body: some View {
        FlowScreen("Create a password", message: flow.message) {
            NewPasswordFields(password: $password, confirmation: $confirmation, identifierPrefix: "signup")
        } actions: {
            PrimaryButton(
                title: "Continue",
                isBusy: flow.isBusy,
                isEnabled: NewPasswordFields.problem(password, confirmation: confirmation) == nil
            ) {
                Task { await flow.submitPassword(password) }
            }
        }
    }
}

private struct AuthenticatorStep: View {
    let flow: SignUpFlow
    @State private var code = ""

    var body: some View {
        FlowScreen(
            "Set up an authenticator",
            detail: "Scan it with an authenticator app, such as Apple Passwords or Google Authenticator.",
            message: flow.message
        ) {
            if let totp = flow.totp {
                AuthenticatorSetupCard(totp: totp)
                VStack(alignment: .leading, spacing: Spacing.xxs) {
                    FieldLabel("Code from the app")
                    DigitsField(text: $code, accessibilityLabel: "Authenticator code") { submit() }
                }
            } else if flow.message == nil {
                ProgressView().frame(maxWidth: .infinity)
            }
        } actions: {
            if flow.totp != nil {
                PrimaryButton(title: "Confirm", isBusy: flow.isBusy, isEnabled: code.count == 6) { submit() }
            } else if flow.message != nil {
                Button("Try again") { Task { await flow.loadAuthenticator() } }
                    .buttonStyle(.jamoSecondary)
            }
        }
        .task { await flow.loadAuthenticator() }
    }

    private func submit() {
        guard !flow.isBusy else { return }
        Task {
            await flow.submitAuthenticatorCode(code)
            if flow.message != nil { code = "" }
        }
    }
}

private struct RecoveryCodesStep: View {
    let flow: SignUpFlow
    @State private var saved = false

    var body: some View {
        FlowScreen(
            "Save your recovery codes",
            detail: """
            The only way back in if you lose this phone and your authenticator. Each works once, and they \
            won't be shown again.
            """,
            message: flow.message
        ) {
            RecoveryCodesCard(codes: flow.recoveryCodes)
            Toggle("I've saved my recovery codes", isOn: $saved)
                .accessibilityIdentifier("recovery-saved")
        } actions: {
            PrimaryButton(title: "Continue", isEnabled: saved) { flow.finish() }
        }
    }
}
