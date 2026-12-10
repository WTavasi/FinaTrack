import SwiftUI

/// A Wallet-style at-a-glance tile for Home (design-system.md §11.5): white card, no border or shadow.
struct InfoTile: View {
    let title: LocalizedStringKey
    let systemImage: String
    let detail: LocalizedStringKey

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.xs) {
            Label(title, systemImage: systemImage)
                .font(.caption.weight(.medium))
                .foregroundStyle(.secondary)
            Text(detail)
                .font(.headline)
                .foregroundStyle(.primary)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, minHeight: 96, alignment: .topLeading)
        .padding(Spacing.m)
        .background(
            Color(.secondarySystemGroupedBackground),
            in: RoundedRectangle(cornerRadius: Radius.tile, style: .continuous)
        )
        .accessibilityElement(children: .combine)
    }
}

/// Two columns normally; one column at accessibility text sizes so nothing truncates (§14.4).
struct TileGrid<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ViewBuilder let content: Content

    var body: some View {
        let columns = dynamicTypeSize.isAccessibilitySize
            ? [GridItem(.flexible())]
            : [GridItem(.flexible(), spacing: Spacing.s), GridItem(.flexible())]
        LazyVGrid(columns: columns, spacing: Spacing.s) {
            content
        }
    }
}

#Preview {
    TileGrid {
        InfoTile(title: "Spent", systemImage: "cart", detail: "Nothing yet")
        InfoTile(title: "Upcoming", systemImage: "calendar", detail: "Nothing due")
    }
    .padding()
    .background(Color(.systemGroupedBackground))
}
