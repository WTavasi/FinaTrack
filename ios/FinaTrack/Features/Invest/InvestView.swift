import SwiftUI

/// Portfolio, holdings and live prices (DESIGN.md §14.8). Phase 0: empty state.
struct InvestView: View {
    var body: some View {
        NavigationStack {
            EmptyState(
                title: "No investments yet",
                systemImage: "chart.line.uptrend.xyaxis",
                message: "Link a broker account to see your holdings and live prices here."
            )
            .navigationTitle(Text("Invest"))
        }
    }
}

#Preview {
    InvestView()
}
