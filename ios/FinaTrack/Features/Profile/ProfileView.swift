import SwiftUI

/// Profile and the entry to the Security Centre (DESIGN.md §14.7, §14.8).
/// Phase 0: structure only; every item needs a signed-in account (Phase 1).
struct ProfileView: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    row("Security Centre", systemImage: "lock.shield")
                    row("Privacy", systemImage: "hand.raised")
                } footer: {
                    Text("Available once you've signed in.")
                }
                Section {
                    row("Display currency", systemImage: "dollarsign.arrow.circlepath")
                    row("Notifications", systemImage: "bell")
                    row("Help", systemImage: "questionmark.circle")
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
    ProfileView()
}
