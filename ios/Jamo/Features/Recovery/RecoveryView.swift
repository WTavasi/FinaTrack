import SwiftUI

/// "Can't sign in?": pick what was lost (DESIGN.md §5.5). There is no SMS path and no support
/// reset; losing every factor needs identity verification later.
struct RecoveryChoiceView: View {
    let session: AppSession

    var body: some View {
        List {
            Section {
                NavigationLink {
                    RecoveryView(method: .otherDevice, session: session)
                } label: {
                    Label {
                        VStack(alignment: .leading, spacing: Spacing.xs) {
                            Text("I'm signed in on another device")
                            Text("Use your password here, then approve this phone from the other device.")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    } icon: {
                        Image(systemName: "iphone")
                    }
                }
                .accessibilityIdentifier("recover-with-device")
                NavigationLink {
                    RecoveryView(method: .recoveryCode, session: session)
                } label: {
                    Label {
                        VStack(alignment: .leading, spacing: Spacing.xs) {
                            Text("I lost my authenticator")
                            Text("Use a recovery code and your password, then set up a new authenticator.")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    } icon: {
                        Image(systemName: "key.horizontal")
                    }
                }
                .accessibilityIdentifier("recover-with-code")
                NavigationLink {
                    RecoveryView(method: .email, session: session)
                } label: {
                    Label {
                        VStack(alignment: .leading, spacing: Spacing.xs) {
                            Text("I forgot my password")
                            Text("Use a code we email you and your authenticator, then choose a new password.")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    } icon: {
                        Image(systemName: "envelope")
                    }
                }
                .accessibilityIdentifier("recover-with-email")
            } footer: {
                Text("""
                Whichever you choose, this phone can't change security settings for 24 hours, and your other devices \
                can remove it. If you have lost your password, authenticator and recovery codes, Jamo can't \
                recover the account yet.
                """)
            }
        }
        .navigationTitle("Can't sign in?")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// One recovery path, one step per screen (ADR-0027, ADR-0028).
struct RecoveryView: View {
    @State private var flow: RecoveryFlow

    init(method: RecoveryFlow.Method, session: AppSession) {
        _flow = State(initialValue: RecoveryFlow(method: method, session: session))
    }

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.xl) {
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
                    FormMessage(text: flow.message)
                }
                .padding(.horizontal, Spacing.screenMargin(for: proxy.size.width))
                .padding(.vertical, Spacing.l)
            }
            .scrollDismissesKeyboard(.interactively)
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

// MARK: Approval from another device

private struct ApprovalDetailsStep: View {
    @Bindable var flow: RecoveryFlow

    var body: some View {
        StepHeader(
            title: "Approve from another device",
            detail: "Enter your email and password. Then you'll approve this phone from a device that's already signed in to Jamo."
        )
        VStack(spacing: Spacing.m) {
            TextField("Email", text: $flow.email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .accessibilityIdentifier("recover-email")
            SecureField("Password", text: $flow.password)
                .textContentType(.password)
                .textInputAutocapitalization(.never)
                .accessibilityIdentifier("recover-password")
        }
        .textFieldStyle(.roundedBorder)
        .autocorrectionDisabled()
        PrimaryButton(title: "Continue", isBusy: flow.isBusy, isEnabled: flow.detailsAreValid) {
            Task { await flow.submitApprovalDetails() }
        }
    }
}

private struct AwaitingApprovalStep: View {
    let flow: RecoveryFlow

    var body: some View {
        StepHeader(
            title: "Approve this phone",
            detail: """
            On your other device, open Jamo, go to Profile, then Security Centre, and enter this code. \
            The device must have been on your account for at least 24 hours. The code expires in 10 minutes.
            """
        )
        if let code = flow.approvalCode {
            Text(verbatim: "\(code.prefix(3)) \(code.suffix(3))")
                .font(.system(.largeTitle, design: .monospaced).weight(.semibold))
                .frame(maxWidth: .infinity)
                .padding(.vertical, Spacing.l)
                .background(.quaternary, in: .rect(cornerRadius: Radius.tile))
                .accessibilityLabel(Text("Code \(code.map(String.init).joined(separator: " "))"))
                .accessibilityIdentifier("approval-code")
        }
        Text("Once you've entered it there, tap Continue here.")
            .font(.callout)
        PrimaryButton(title: "Continue", isBusy: flow.isBusy) {
            Task { await flow.checkApproval() }
        }
    }
}

// MARK: Lost authenticator

private struct CodeDetailsStep: View {
    @Bindable var flow: RecoveryFlow

    var body: some View {
        StepHeader(
            title: "Use a recovery code",
            detail: "Enter your email, your password and one of the recovery codes you saved when you signed up."
        )
        VStack(spacing: Spacing.m) {
            TextField("Email", text: $flow.email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .accessibilityIdentifier("recover-email")
            SecureField("Password", text: $flow.password)
                .textContentType(.password)
                .textInputAutocapitalization(.never)
                .accessibilityIdentifier("recover-password")
            TextField("Recovery code", text: $flow.recoveryCode, prompt: Text(verbatim: "xxxxx-xxxxx"))
                .font(.body.monospaced())
                .textInputAutocapitalization(.never)
                .accessibilityIdentifier("recover-code")
        }
        .textFieldStyle(.roundedBorder)
        .autocorrectionDisabled()
        Text("Each code works once. After this you'll set up a new authenticator, and the old one stops working.")
            .font(.footnote)
            .foregroundStyle(.secondary)
        PrimaryButton(title: "Continue", isBusy: flow.isBusy, isEnabled: flow.detailsAreValid) {
            Task { await flow.submitCodeDetails() }
        }
    }
}

private struct NewAuthenticatorStep: View {
    let flow: RecoveryFlow
    @State private var code = ""

    var body: some View {
        StepHeader(
            title: "Set up a new authenticator",
            detail: """
            Scan the code with an authenticator app, or enter the key by hand. It replaces your old \
            authenticator once you confirm it.
            """
        )
        if let totp = flow.totp {
            AuthenticatorSetupCard(totp: totp)
        }
        Text("Then enter the 6-digit code it shows.")
            .font(.callout)
        DigitsField(text: $code, accessibilityLabel: "Authenticator code") { submit() }
            .frame(maxWidth: .infinity)
        PrimaryButton(title: "Confirm", isBusy: flow.isBusy, isEnabled: code.count == 6) { submit() }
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
        StepHeader(
            title: "Reset your password",
            detail: "We'll email a 6-digit code to your account's address. You'll also need your authenticator app."
        )
        TextField("Email", text: $flow.email)
            .textContentType(.username)
            .keyboardType(.emailAddress)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .textFieldStyle(.roundedBorder)
            .accessibilityIdentifier("recover-email")
        PrimaryButton(title: "Send code", isBusy: flow.isBusy, isEnabled: flow.detailsAreValid) {
            Task { await flow.submitEmail() }
        }
    }
}

private struct EmailCodesStep: View {
    let flow: RecoveryFlow
    @State private var emailCode = ""
    @State private var totpCode = ""

    var body: some View {
        StepHeader(
            title: "Enter both codes",
            detail: "If \(flow.email) has a Jamo account, we've sent it a 6-digit code. It expires in 30 minutes."
        )
        Text("Code from the email").font(.callout)
        DigitsField(text: $emailCode, accessibilityLabel: "Email code")
            .frame(maxWidth: .infinity)
        Text("Authenticator code").font(.callout)
        DigitsField(text: $totpCode, accessibilityLabel: "Authenticator code", focusOnAppear: false)
            .frame(maxWidth: .infinity)
        PrimaryButton(title: "Verify", isBusy: flow.isBusy, isEnabled: emailCode.count == 6 && totpCode.count == 6) {
            submit()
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
        StepHeader(
            title: "Choose a new password",
            detail: "Your other devices stay signed in, so they can remove this phone if it wasn't you."
        )
        NewPasswordFields(password: $password, confirmation: $confirmation, identifierPrefix: "recover")
        PrimaryButton(
            title: "Save and sign in",
            isBusy: flow.isBusy,
            isEnabled: NewPasswordFields.problem(password, confirmation: confirmation) == nil
        ) {
            Task { await flow.submitNewPassword(password) }
        }
    }
}
