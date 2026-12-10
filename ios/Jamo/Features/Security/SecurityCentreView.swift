import SwiftUI

/// Security Centre (DESIGN.md §14.8): status, sign-in methods, devices, recovery codes and
/// app lock. "Freeze Jamo" and passkeys come later.
struct SecurityCentreView: View {
    @State private var model: SecurityCentre
    @State private var approving: ApprovalRequest?
    private let session: AppSession

    init(session: AppSession) {
        self.session = session
        _model = State(initialValue: SecurityCentre(session: session))
    }

    var body: some View {
        List {
            approvalSection
            statusSection
            methodsSection
            devicesSection
            recoveryCodesSection
            appLockSection
        }
        .navigationTitle(Text("Security Centre"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.load() }
        .refreshable { await model.load() }
        .sheet(item: $model.stepUpFor) { action in
            StepUpSheet(reason: reason(for: action)) { code in await model.confirmStepUp(code: code) }
        }
        .sheet(item: $approving) { request in
            ApproveDeviceSheet(session: session, deviceName: request.deviceName) { code in await model.approve(code: code) }
        }
        .sheet(isPresented: Binding(get: { model.newCodes != nil }, set: { if !$0 { model.newCodes = nil } })) {
            NewRecoveryCodesSheet(codes: model.newCodes ?? [])
        }
    }

    // MARK: Sections

    /// ADR-0028: a new device asking to be approved from this one.
    @ViewBuilder private var approvalSection: some View {
        if let request = model.overview?.approvalRequest {
            let coolingOff = model.isCoolingOff(model.thisDevice)
            Section {
                Label {
                    VStack(alignment: .leading, spacing: Spacing.xxs) {
                        Text("\"\(request.deviceName)\" wants to sign in")
                        Text("Asked \(request.requestedAt, format: .relative(presentation: .named))")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                } icon: {
                    Image(systemName: "iphone").foregroundStyle(.orange)
                }
                .privacySensitive()
                Button("Approve…") { approving = request }
                    .disabled(model.isBusy || coolingOff)
                    .accessibilityIdentifier("approval-approve")
                Button("Decline", role: .destructive) { Task { await model.decline() } }
                    .disabled(model.isBusy)
                    .accessibilityIdentifier("approval-decline")
            } header: {
                Text("Sign-in request")
            } footer: {
                if coolingOff {
                    Text("This device was added less than 24 hours ago, so it can't approve. Use an older device, or decline.")
                } else {
                    Text("""
                    Approve only if you're signing in on that device yourself. You'll confirm it's you, then enter \
                    the code it shows.
                    """)
                }
            }
        }
    }

    private var statusSection: some View {
        Section {
            if let overview = model.overview {
                if model.isCoolingOff(model.thisDevice), let until = model.thisDevice?.coolingOffUntil {
                    Label {
                        VStack(alignment: .leading, spacing: Spacing.xxs) {
                            Text("This device is new")
                            Text("Security changes unlock \(until, format: .relative(presentation: .named)).")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    } icon: {
                        Image(systemName: "clock.badge.exclamationmark").foregroundStyle(.orange)
                    }
                    .accessibilityIdentifier("security-cooling-off")
                } else if overview.recoveryCodesRemaining < 3 {
                    Label("Few recovery codes left. Get new ones below.", systemImage: "exclamationmark.shield")
                        .foregroundStyle(.orange)
                } else {
                    Label("Your account is well protected", systemImage: "checkmark.shield.fill")
                        .foregroundStyle(.green)
                }
            } else if model.message == nil {
                ProgressView().frame(maxWidth: .infinity)
            }
            if let message = model.message {
                FormMessage(text: message)
            }
        }
    }

    private var methodsSection: some View {
        Section {
            LabeledContent("Password", value: String(localized: "On"))
            LabeledContent("Authenticator app", value: String(localized: "On"))
        } header: {
            Text("Sign-in methods")
        } footer: {
            Text("Signing in needs your password, a code from your authenticator app and this device. Jamo never uses SMS.")
        }
    }

    @ViewBuilder private var devicesSection: some View {
        if let overview = model.overview {
            Section {
                ForEach(overview.devices) { device in
                    NavigationLink {
                        DeviceDetailView(model: model, device: device)
                    } label: {
                        DeviceRow(device: device, coolingOff: model.isCoolingOff(device))
                    }
                }
            } header: {
                Text("Devices")
            } footer: {
                Text("Removing a device signs it out. A device added in the last 24 hours can only remove itself.")
            }
        }
    }

    @ViewBuilder private var recoveryCodesSection: some View {
        if let overview = model.overview {
            Section {
                LabeledContent(
                    "Codes left",
                    value: String(localized: "\(overview.recoveryCodesRemaining) of \(SecurityCentre.recoveryCodeCount)")
                )
                Button("Get new codes") { Task { await model.perform(.newRecoveryCodes) } }
                    .disabled(model.isBusy || model.isCoolingOff(model.thisDevice))
                    .accessibilityIdentifier("security-new-codes")
            } header: {
                Text("Recovery codes")
            } footer: {
                Text("New codes replace the old ones straight away. You'll confirm it's you first.")
            }
        }
    }

    @ViewBuilder private var appLockSection: some View {
        if session.biometricsAvailable != nil {
            Section {
                Toggle("Unlock with Face ID", isOn: Binding(get: { session.faceIDEnabled }, set: { session.setFaceID($0) }))
            } header: {
                Text("App lock")
            } footer: {
                Text("Your PIN always works too.")
            }
        }
    }

    private func reason(for action: SecurityCentre.Action) -> LocalizedStringKey {
        switch action {
        case .remove(let device) where device.current:
            "You're about to sign out and remove this device."
        case .remove(let device):
            "You're about to sign out and remove \"\(device.name)\"."
        case .newRecoveryCodes:
            "You're about to replace your recovery codes. The old ones will stop working."
        }
    }
}

// MARK: - Devices

private struct DeviceRow: View {
    let device: DeviceSummary
    let coolingOff: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.xxs) {
            HStack {
                Text(device.name)
                if device.current {
                    Text("This device")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                }
            }
            Group {
                if coolingOff {
                    Text("New · added \(device.addedAt, format: .relative(presentation: .named))")
                } else {
                    Text("Active \(device.lastSeenAt, format: .relative(presentation: .named))")
                }
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
        .privacySensitive()
    }
}

private struct DeviceDetailView: View {
    @Environment(\.dismiss) private var dismiss
    let model: SecurityCentre
    let device: DeviceSummary
    @State private var confirming = false

    var body: some View {
        List {
            Section {
                LabeledContent("Name", value: device.name)
                LabeledContent("Added") { Text(device.addedAt, format: .dateTime.day().month().year().hour().minute()) }
                LabeledContent("Last active") { Text(device.lastSeenAt, format: .relative(presentation: .named)) }
                if model.isCoolingOff(device), let until = device.coolingOffUntil {
                    LabeledContent("Cooling-off ends") { Text(until, format: .dateTime.day().month().hour().minute()) }
                }
            }
            .privacySensitive()
            Section {
                Button(device.current ? "Sign out and remove this device" : "Sign out this device", role: .destructive) {
                    confirming = true
                }
                .disabled(model.isBusy || !model.canRemove(device))
                .accessibilityIdentifier("device-remove")
                .confirmationDialog(confirmTitle, isPresented: $confirming, titleVisibility: .visible) {
                    Button("Sign out and remove", role: .destructive) {
                        Task {
                            await model.perform(.remove(device))
                            if model.message == nil && model.stepUpFor == nil { dismiss() }
                        }
                    }
                }
            } footer: {
                if !model.canRemove(device) {
                    Text("This device was added less than 24 hours ago, so it can only remove itself.")
                } else if let message = model.message {
                    Text(message).foregroundStyle(.red)
                } else if !device.current && model.isCoolingOff(device) {
                    // ADR-0027: cancelling a new device needs no authenticator code.
                    Text("It was added less than 24 hours ago, so you can remove it without your authenticator code.")
                } else {
                    Text("It will need a password and authenticator code to sign in again.")
                }
            }
        }
        .navigationTitle(Text(device.name))
        .navigationBarTitleDisplayMode(.inline)
    }

    private var confirmTitle: LocalizedStringKey {
        device.current ? "Sign out and remove this device?" : "Sign out \"\(device.name)\"?"
    }
}

// MARK: - Approving a new device

/// ADR-0028: the app lock again (Face ID or the PIN), then the code the new device shows. The
/// server checks the code and that this device is settled; the app lock is checked here.
private struct ApproveDeviceSheet: View {
    @Environment(\.dismiss) private var dismiss
    let session: AppSession
    let deviceName: String
    /// Returns a message to show, or nil once approved.
    let approve: (String) async -> String?

    @State private var confirmed = false
    @State private var pin = ""
    @State private var code = ""
    @State private var message: String?
    @State private var isBusy = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.xl) {
                    if confirmed {
                        StepHeader(title: "Enter the code", detail: "Type the 6-digit code shown on \"\(deviceName)\".")
                        DigitsField(text: $code, accessibilityLabel: "Code from the new device") { submit() }
                            .frame(maxWidth: .infinity)
                        FormMessage(text: message)
                        PrimaryButton(title: "Approve", isBusy: isBusy, isEnabled: code.count == 6) { submit() }
                    } else {
                        StepHeader(title: "Confirm it's you", detail: "Enter your Jamo PIN before approving \"\(deviceName)\".")
                        DigitsField(text: $pin, concealed: true, accessibilityLabel: "PIN") { checkPin() }
                            .frame(maxWidth: .infinity)
                        FormMessage(text: message)
                        if session.faceIDEnabled {
                            Button("Use Face ID", systemImage: "faceid") { Task { await useFaceID() } }
                        }
                    }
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
        .task { await useFaceID() }
    }

    private func useFaceID() async {
        guard !confirmed, session.faceIDEnabled else { return }
        if await session.confirmWithBiometrics(reason: String(localized: "Approve a new device")) {
            message = nil
            confirmed = true
        }
    }

    private func checkPin() {
        let entered = pin
        pin = ""
        switch session.confirmPin(entered) {
        case .correct:
            message = nil
            confirmed = true
        case .lockedOut:
            dismiss()
        case let .wrong(remaining):
            message = remaining == 1
                ? String(localized: "Wrong PIN. One try left before you're signed out.")
                : String(localized: "Wrong PIN. \(remaining) tries left.")
        }
    }

    private func submit() {
        guard !isBusy, code.count == 6 else { return }
        isBusy = true
        Task {
            message = await approve(code)
            isBusy = false
            if message == nil {
                dismiss()
            } else {
                code = ""
            }
        }
    }
}

// MARK: - New recovery codes

private struct NewRecoveryCodesSheet: View {
    @Environment(\.dismiss) private var dismiss
    let codes: [String]
    @State private var saved = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.xl) {
                    StepHeader(
                        title: "Your new recovery codes",
                        detail: """
                        Your old codes no longer work. Each new code works once. Keep them somewhere safe, away from \
                        this device. They won't be shown again.
                        """
                    )
                    RecoveryCodesCard(codes: codes)
                    Toggle("I've saved my recovery codes", isOn: $saved)
                        .accessibilityIdentifier("recovery-saved")
                    PrimaryButton(title: "Done", isEnabled: saved) { dismiss() }
                }
                .padding(Spacing.xl)
            }
        }
        .interactiveDismissDisabled(!saved)
    }
}
