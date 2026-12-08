import SwiftUI

/// Home answers "How much do I have, what changed, and what needs my attention?" without a
/// tap (DESIGN.md §14.1, §14.8). Phase 0: layout and empty states only.
struct HomeView: View {
    @State private var showingProfile = false

    var body: some View {
        NavigationStack {
            GeometryReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: Spacing.l) {
                        BalanceCard(state: .empty)

                        TileGrid {
                            InfoTile(title: "Spent", systemImage: "cart", detail: "Nothing yet")
                            InfoTile(title: "Upcoming", systemImage: "calendar", detail: "Nothing due")
                            InfoTile(title: "Goals", systemImage: "target", detail: "No goals yet")
                            InfoTile(title: "Markets", systemImage: "chart.line.uptrend.xyaxis", detail: "No holdings yet")
                        }

                        VStack(alignment: .leading, spacing: Spacing.xs) {
                            Text("Accounts")
                                .font(.title3.weight(.semibold))
                                .accessibilityAddTraits(.isHeader)
                            Text("Your accounts will show here once you add one from the Accounts tab.")
                                .font(.callout)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.horizontal, Spacing.screenMargin(for: proxy.size.width))
                    .padding(.vertical, Spacing.m)
                }
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle(Text(Greeting.forNow()))
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showingProfile = true
                    } label: {
                        Image(systemName: "person.crop.circle")
                    }
                    .accessibilityLabel("Profile and Security Centre")
                }
            }
            .sheet(isPresented: $showingProfile) {
                ProfileView()
            }
        }
    }
}

nonisolated enum Greeting {
    static func forNow(_ date: Date = .now, calendar: Calendar = .current) -> LocalizedStringResource {
        switch calendar.component(.hour, from: date) {
        case 5..<12: "Good morning"
        case 12..<17: "Good afternoon"
        default: "Good evening"
        }
    }
}

#Preview {
    HomeView()
}
