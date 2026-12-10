import SwiftUI

/// "Can't sign in?": pick what was lost (DESIGN.md §5.5). There is no SMS path and no support
/// reset; losing every factor needs identity verification later. The titles explain
/// themselves, so the rows carry nothing else (design-system.md §12.4).
struct RecoveryChoiceView: View {
    let session: AppSession

    var body: some View {
        List {
            Section {
                NavigationLink {
                    RecoveryView(method: .otherDevice, session: session)
                } label: {
                    Label("Approve from another device", systemImage: "iphone")
                }
                .accessibilityIdentifier("recover-with-device")
                NavigationLink {
                    RecoveryView(method: .recoveryCode, session: session)
                } label: {
                    Label("I lost my authenticator", systemImage: "key.horizontal")
                }
                .accessibilityIdentifier("recover-with-code")
                NavigationLink {
                    RecoveryView(method: .email, session: session)
                } label: {
                    Label("I forgot my password", systemImage: "envelope")
                }
                .accessibilityIdentifier("recover-with-email")
            } footer: {
                Text("""
                Afterwards, this phone can't change security settings for 24 hours, and your other devices can \
                remove it. If you've lost your password, authenticator and recovery codes, Jamo can't recover \
                the account yet.
                """)
            }
        }
        .navigationTitle("Can't sign in?")
    }
}

/// One recovery path, one step per screen (ADR-0027, ADR-0028).
struct RecoveryView: View {
    @State private var flow: RecoveryFlow

    init(method: RecoveryFlow.Method, session: AppSession) {
        _flow = State(initialValue: RecoveryFlow(method: method, session: session))
    }

    var body: some View {
        Group {
            switch flow.step {
            case .details:
                switch flow.method {
                case .otherDevice: ApprovalDetailsStep(flow: flow)
                case .recoveryCode: CodeDetailsStep(flow: flow)
                case .email: EmailStep(flow: flow)
                }
            case .awaitingApproval: AwaitingApprovalStep(flow: flow)
            case .newAuthenticator: NewAuthenticatorStep(flow: flow)
            case .emailCodes: EmailCodesStep(flow: flow)
            case .newPassword: NewPasswordStep(flow: flow)
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(flow.step != .details)
        .toolbar {
            if flow.step != .details {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Start over") { flow.startOver() }
                }
            }
        }
        .animation(.default, value: flow.step)
    }
}

/// Email and password, as on the sign-in screen.
private struct EmailPasswordFields: View {
    @Bindable var flow: RecoveryFlow

    var body: some View {
        LabeledField(label: "Email", focusOnAppear: true) {
            TextField("", text: $flow.email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .accessibilityIdentifier("recover-email")
        }
        LabeledField(label: "Password") {
            SecureField("", text: $flow.password)
                .textContentType(.password)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .accessibilityIdentifier("recover-password")
        }
    }
}

// MARK: Approval from another device

private struct ApprovalDetailsStep: View {
    @Bindable var flow: RecoveryFlow

    var body: some View {
        FlowScreen(
            "Approve from another device",
            detail: "Then you'll approve this phone from a device that's already signed in.",
            message: flow.message
        ) {
            EmailPasswordFields(flow: flow)
        } actions: {
            PrimaryButton(title: "Continue", isBusy: flow.isBusy, isEnabled: flow.detailsAreValid) {
                Task { await flow.submitApprovalDetails() }
            }
        }
    }
}

private struct AwaitingApprovalStep: View {
    let flow: RecoveryFlow

    var body: some View {
        FlowScreen(
            "Approve this phone",
            detail: """
            On a device signed in for at least a day, open Profile, then Security Centre, and enter this \
            code. It expires in 10 minutes.
            """,
            message: flow.message
        ) {
            if let code = flow.approvalCode {
                Text(verbatim: "\(code.prefix(3)) \(code.suffix(3))")
                    .font(.system(.largeTitle, design: .monospaced).weight(.semibold))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, Spacing.l)
                    .background(Color(.tertiarySystemFill), in: .rect(cornerRadius: Radius.tile, style: .continuous))
                    .accessibilityLabel(Text("Code \(code.map(String.init).joined(separator: " "))"))
                    .accessibilityIdentifier("approval-code")
            }
        } actions: {
            PrimaryButton(title: "I've entered the code", isBusy: flow.isBusy) {
                Task { await flow.checkApproval() }
            }
        }
    }
}

// MARK: Lost authenticator

private struct CodeDetailsStep: View {
    @Bindable var flow: RecoveryFlow

    var body: some View {
        FlowScreen("Use a recovery code", message: flow.message) {
            EmailPasswordFields(flow: flow)
            LabeledField(
                label: "Recovery code",
                footer: "Each code works once. Your old authenticator stops working after this."
            ) {
                TextField("", text: $flow.recoveryCode, prompt: Text(verbatim: "xxxxx-xxxxx"))
                    .font(.body.monospaced())
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("recover-code")
            }
        } actions: {
            PrimaryButton(title: "Continue", isBusy: flow.isBusy, isEnabled: flow.detailsAreValid) {
                Task { await flow.submitCodeDetails() }
            }
        }
    }
}

private struct NewAuthenticatorStep: View {
    let flow: RecoveryFlow
    @State private var code = ""

    var body: some View {
        FlowScreen(
            "Set up a new authenticator",
            detail: "It replaces your old one once you confirm a code.",
            message: flow.message
        ) {
            if let totp = flow.totp {
                AuthenticatorSetupCard(totp: totp)
            }
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                FieldLabel("Code from the app")
                DigitsField(text: $code, accessibilityLabel: "Authenticator code") { submit() }
            }
        } actions: {
            PrimaryButton(title: "Confirm", isBusy: flow.isBusy, isEnabled: code.count == 6) { submit() }
        }
    }

    private func submit() {
        guard !flow.isBusy else { return }
        Task {
            await flow.submitNewAuthenticatorCode(code)
            if flow.message != nil { code = "" }
        }
    }
}

// MARK: Forgotten password

private struct EmailStep: View {
    @Bindable var flow: RecoveryFlow

    var body: some View {
        FlowScreen("Reset your password", detail: "You'll also need your authenticator app.", message: flow.message) {
            LabeledField(label: "Email", focusOnAppear: true) {
                TextField("", text: $flow.email)
                    .textContentType(.username)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("recover-email")
            }
        } actions: {
            PrimaryButton(title: "Send code", isBusy: flow.isBusy, isEnabled: flow.detailsAreValid) {
                Task { await flow.submitEmail() }
            }
        }
    }
}

private struct EmailCodesStep: View {
    let flow: RecoveryFlow
    @State private var emailCode = ""
    @State private var totpCode = ""

    var body: some View {
        FlowScreen(
            "Enter both codes",
            detail: "If \(flow.email) has a Jamo account, we've sent it a code. It expires in 30 minutes.",
            message: flow.message
        ) {
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                FieldLabel("Code from the email")
                DigitsField(text: $emailCode, accessibilityLabel: "Email code")
            }
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                FieldLabel("Authenticator code")
                DigitsField(text: $totpCode, accessibilityLabel: "Authenticator code", focusOnAppear: false)
            }
        } actions: {
            PrimaryButton(title: "Verify", isBusy: flow.isBusy, isEnabled: emailCode.count == 6 && totpCode.count == 6) {
                submit()
            }
        }
    }

    private func submit() {
        guard !flow.isBusy else { return }
        Task {
            await flow.submitEmailCodes(emailCode: emailCode, totpCode: totpCode)
            if flow.message != nil { totpCode = "" }
        }
    }
}

private struct NewPasswordStep: View {
    let flow: RecoveryFlow
    @State private var password = ""
    @State private var confirmation = ""

    var body: some View {
        FlowScreen(
            "Choose a new password",
            detail: "Your other devices stay signed in, so they can remove this phone if it wasn't you.",
            message: flow.message
        ) {
            NewPasswordFields(password: $password, confirmation: $confirmation, identifierPrefix: "recover")
        } actions: {
            PrimaryButton(
                title: "Save and sign in",
                isBusy: flow.isBusy,
                isEnabled: NewPasswordFields.problem(password, confirmation: confirmation) == nil
            ) {
                Task { await flow.submitNewPassword(password) }
            }
        }
    }
}
