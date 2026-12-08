import SwiftUI

/// Sign-up, one step per screen (DESIGN.md §5.1).
struct SignUpView: View {
    @State private var flow: SignUpFlow

    init(session: AppSession) {
        _flow = State(initialValue: SignUpFlow(session: session))
    }

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.xl) {
                    switch flow.step {
                    case .details: DetailsStep(flow: flow)
                    case .emailCode: EmailCodeStep(flow: flow)
                    case .password: PasswordStep(flow: flow)
                    case .authenticator: AuthenticatorStep(flow: flow)
                    case .recoveryCodes: RecoveryCodesStep(flow: flow)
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
        StepHeader(
            title: "Create your account",
            detail: "Your email signs you in and receives security notices. Your name is only used to greet you."
        )
        VStack(spacing: Spacing.m) {
            TextField("Email", text: $flow.email)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .accessibilityIdentifier("signup-email")
            TextField("Preferred name", text: $flow.preferredName)
                .textContentType(.givenName)
                .autocorrectionDisabled()
                .accessibilityIdentifier("signup-name")
            LabeledContent("Country") {
                Picker("Country", selection: $flow.country) {
                    ForEach(SignUpFlow.countries, id: \.self) { Text(SignUpFlow.displayName(country: $0)).tag($0) }
                }
                .labelsHidden()
                .accessibilityIdentifier("signup-country")
            }
            LabeledContent("Display currency") {
                Picker("Display currency", selection: $flow.displayCurrency) {
                    ForEach(SignUpFlow.currencies, id: \.self) { Text($0).tag($0) }
                }
                .labelsHidden()
                .accessibilityIdentifier("signup-currency")
            }
        }
        .textFieldStyle(.roundedBorder)
        Text("Country sets formats and the providers you'll see. You can change both later.")
            .font(.footnote)
            .foregroundStyle(.secondary)
        PrimaryButton(title: "Continue", isBusy: flow.isBusy, isEnabled: flow.detailsAreValid) {
            Task { await flow.submitDetails() }
        }
    }
}

private struct EmailCodeStep: View {
    let flow: SignUpFlow
    @State private var code = ""

    var body: some View {
        StepHeader(title: "Check your email", detail: "We sent a 6-digit code to \(flow.email). It proves the address is yours.")
        DigitsField(text: $code, accessibilityLabel: "Email code") { submit() }
            .frame(maxWidth: .infinity)
        PrimaryButton(title: "Verify", isBusy: flow.isBusy, isEnabled: code.count == 6) { submit() }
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

    private var problem: LocalizedStringKey? {
        if password.count < 12 { return "Use 12 or more characters." }
        if password.count > 128 { return "Use 128 characters or fewer." }
        if password != confirmation { return "The passwords don't match." }
        return nil
    }

    var body: some View {
        StepHeader(
            title: "Create a password",
            detail: "Used with your authenticator code to sign in. A long phrase is easier to remember and harder to guess."
        )
        VStack(spacing: Spacing.m) {
            SecureField("Password", text: $password)
                .textContentType(.newPassword)
                .accessibilityIdentifier("signup-password")
            SecureField("Confirm password", text: $confirmation)
                .textContentType(.newPassword)
                .accessibilityIdentifier("signup-password-confirm")
        }
        .textFieldStyle(.roundedBorder)
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        if let problem, !password.isEmpty {
            Text(problem).font(.footnote).foregroundStyle(.secondary)
        }
        PrimaryButton(title: "Continue", isBusy: flow.isBusy, isEnabled: problem == nil) {
            Task { await flow.submitPassword(password) }
        }
    }
}

private struct AuthenticatorStep: View {
    let flow: SignUpFlow
    @State private var code = ""

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.xl) { content }
            .task { await flow.loadAuthenticator() }
    }

    @ViewBuilder private var content: some View {
        StepHeader(
            title: "Set up an authenticator",
            detail: """
            Your second sign-in step. Scan the code with an authenticator app (such as Apple Passwords, \
            Google Authenticator or 1Password), or enter the key by hand. FinaTrack never uses SMS.
            """
        )
        if let totp = flow.totp {
            VStack(spacing: Spacing.m) {
                if let image = QRCode.image(for: totp.uri) {
                    Image(uiImage: image)
                        .interpolation(.none)
                        .resizable()
                        .scaledToFit()
                        .frame(width: 200, height: 200)
                        .accessibilityLabel("Authenticator QR code")
                }
                Text(Self.grouped(totp.secret))
                    .font(.body.monospaced())
                    .textSelection(.disabled)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("totp-secret")
                HStack {
                    Button("Copy key", systemImage: "doc.on.doc") { SensitiveClipboard.copy(totp.secret) }
                    if let url = URL(string: totp.uri) {
                        Link(destination: url) { Label("Open app", systemImage: "arrow.up.forward.app") }
                    }
                }
                .buttonStyle(.bordered)
            }
            .frame(maxWidth: .infinity)
            .privacySensitive()

            Text("Then enter the 6-digit code it shows.")
                .font(.callout)
            DigitsField(text: $code, accessibilityLabel: "Authenticator code") { submit() }
                .frame(maxWidth: .infinity)
            PrimaryButton(title: "Confirm", isBusy: flow.isBusy, isEnabled: code.count == 6) { submit() }
        } else if flow.message == nil {
            ProgressView().frame(maxWidth: .infinity)
        } else {
            Button("Try again") { Task { await flow.loadAuthenticator() } }
        }
    }

    private func submit() {
        guard !flow.isBusy else { return }
        Task {
            await flow.submitAuthenticatorCode(code)
            if flow.message != nil { code = "" }
        }
    }

    static func grouped(_ secret: String) -> String {
        stride(from: 0, to: secret.count, by: 4).map { start in
            let begin = secret.index(secret.startIndex, offsetBy: start)
            let end = secret.index(begin, offsetBy: 4, limitedBy: secret.endIndex) ?? secret.endIndex
            return String(secret[begin..<end])
        }.joined(separator: " ")
    }
}

private struct RecoveryCodesStep: View {
    let flow: SignUpFlow
    @State private var saved = false

    var body: some View {
        StepHeader(
            title: "Save your recovery codes",
            detail: """
            If you lose this phone and your authenticator, these codes are the only way back in. Each works once. \
            Keep them somewhere safe, away from this phone. They won't be shown again.
            """
        )
        VStack(alignment: .leading, spacing: Spacing.xs) {
            ForEach(flow.recoveryCodes, id: \.self) { code in
                Text(code).font(.body.monospaced())
            }
        }
        .padding(Spacing.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: Radius.tile))
        .privacySensitive()
        .accessibilityIdentifier("recovery-codes")
        Button("Copy codes", systemImage: "doc.on.doc") {
            SensitiveClipboard.copy(flow.recoveryCodes.joined(separator: "\n"))
        }
        .buttonStyle(.bordered)
        Toggle("I've saved my recovery codes", isOn: $saved)
            .accessibilityIdentifier("recovery-saved")
        PrimaryButton(title: "Continue", isEnabled: saved) { flow.finish() }
    }
}
