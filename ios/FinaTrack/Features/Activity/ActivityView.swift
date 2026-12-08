import SwiftUI

/// All transactions, filters and spending by category (DESIGN.md §14.8). Phase 0: empty state.
struct ActivityView: View {
    var body: some View {
        NavigationStack {
            EmptyState(
                title: "No activity yet",
                systemImage: "list.bullet.rectangle",
                message: "Transactions from your accounts will show here, grouped by day."
            )
            .navigationTitle(Text("Activity"))
        }
    }
}

#Preview {
    ActivityView()
}
