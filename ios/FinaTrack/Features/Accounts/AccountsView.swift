import SwiftUI

/// All accounts grouped by type, with add or link (DESIGN.md §14.8). Phase 0: empty state.
struct AccountsView: View {
    var body: some View {
        NavigationStack {
            EmptyState(
                title: "No accounts yet",
                systemImage: "wallet.bifold",
                message: "Link a bank, import an M-Pesa statement or add an account by hand. This arrives in a later update."
            )
            .navigationTitle(Text("Accounts"))
        }
    }
}

#Preview {
    AccountsView()
}
