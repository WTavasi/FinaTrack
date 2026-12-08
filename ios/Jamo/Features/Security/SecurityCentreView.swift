import SwiftUI

/// Security Centre (DESIGN.md §14.8): status, sign-in methods, devices, recovery codes and
/// app lock. "Freeze Jamo" and passkeys come later.
struct SecurityCentreView: View {
    @State private var model: SecurityCentre
    private let session: AppSession

    init(session: AppSession) {
        self.session = session
        _model = State(initialValue: SecurityCentre(session: session))
    }

    var body: some View {
        List {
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
        .sheet(isPresented: Binding(get: { model.newCodes != nil }, set: { if !$0 { model.newCodes = nil } })) {
            NewRecoveryCodesSheet(codes: model.newCodes ?? [])
        }
    }

    // MARK: Sections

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
