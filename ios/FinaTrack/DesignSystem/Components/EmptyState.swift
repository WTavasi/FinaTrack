import SwiftUI

/// Calm, plain-language empty state (DESIGN.md §14.1, §14.12). Says what will appear here
/// and how to get there, never blames the user.
struct EmptyState: View {
    let title: LocalizedStringKey
    let systemImage: String
    let message: LocalizedStringKey

    var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: systemImage)
        } description: {
            Text(message)
        }
    }
}

#Preview {
    EmptyState(
        title: "No accounts yet",
        systemImage: "wallet.bifold",
        message: "Link a bank, import an M-Pesa statement or add an account by hand."
    )
}
