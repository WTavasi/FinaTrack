import SwiftUI

/// System search tab: transactions, accounts, holdings and settings (DESIGN.md §14.7).
struct SearchView: View {
    @State private var query = ""

    var body: some View {
        NavigationStack {
            Group {
                if query.isEmpty {
                    EmptyState(
                        title: "Search FinaTrack",
                        systemImage: "magnifyingglass",
                        message: "Find transactions, accounts, holdings and settings."
                    )
                } else {
                    ContentUnavailableView.search(text: query)
                }
            }
            .navigationTitle(Text("Search"))
        }
        .searchable(text: $query)
        .autocorrectionDisabled()
    }
}

#Preview {
    SearchView()
}
