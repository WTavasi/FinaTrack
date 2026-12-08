import SwiftUI

/// Profile and the entry to the Security Centre (DESIGN.md §14.7, §14.8).
/// Phase 1: your name and sign-out; the Security Centre items arrive with step-up (PR 4).
struct ProfileView: View {
    @Environment(\.dismiss) private var dismiss
    let session: AppSession
    @State private var confirmingSignOut = false

    var body: some View {
        NavigationStack {
            List {
                if let profile = session.profile {
                    Section {
                        LabeledContent("Name", value: profile.preferredName)
                        LabeledContent("Country", value: SignUpFlow.displayName(country: profile.country))
                        LabeledContent("Display currency", value: profile.displayCurrency)
                    }
                    .privacySensitive()
                }
                Section {
                    row("Security Centre", systemImage: "lock.shield")
                    row("Privacy", systemImage: "hand.raised")
                } footer: {
                    Text("Coming soon.")
                }
                Section {
                    row("Notifications", systemImage: "bell")
                    row("Help", systemImage: "questionmark.circle")
                }
                Section {
                    Button("Sign out", role: .destructive) { confirmingSignOut = true }
                        .confirmationDialog(
                            "Sign out of FinaTrack on this phone?", isPresented: $confirmingSignOut, titleVisibility: .visible
                        ) {
                            Button("Sign out", role: .destructive) {
                                dismiss()
                                Task { await session.signOut() }
                            }
                        }
                } footer: {
                    Text("Signing out removes this phone's keys and PIN. You'll need your password and authenticator to sign in again.")
                }
            }
            .navigationTitle(Text("Profile"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }

    private func row(_ title: LocalizedStringKey, systemImage: String) -> some View {
        Label(title, systemImage: systemImage)
            .foregroundStyle(.secondary)
    }
}

#Preview {
    ProfileView(session: AppSession(api: nil))
}
