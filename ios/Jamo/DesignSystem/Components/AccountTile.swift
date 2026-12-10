import SwiftUI

/// Rounded-square tile with a provider's initials, e.g. "MP" for M-Pesa (design-system.md §10).
/// Official logos are used only where permission is granted.
struct AccountTile: View {
    let initials: String
    let tint: Color

    @ScaledMetric(relativeTo: .body) private var size: CGFloat = 40

    var body: some View {
        Text(initials.prefix(2).uppercased())
            .font(.footnote.weight(.bold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(tint, in: RoundedRectangle(cornerRadius: Radius.field, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// Marks data that could not be refreshed (ADR-0010). Always an icon plus words, never
/// colour alone (§14.10).
struct StaleBadge: View {
    let updated: Date

    var body: some View {
        Label {
            Text("Updated \(updated, format: .relative(presentation: .named))")
        } icon: {
            Image(systemName: "clock.badge.exclamationmark")
        }
        .font(.caption.weight(.medium))
        .foregroundStyle(Color(.warning))
    }
}

#Preview {
    VStack(spacing: Spacing.m) {
        HStack {
            AccountTile(initials: "MP", tint: .green)
            AccountTile(initials: "EQ", tint: .brown)
            AccountTile(initials: "KC", tint: .blue)
        }
        StaleBadge(updated: .now.addingTimeInterval(-7200))
    }
    .padding()
}
