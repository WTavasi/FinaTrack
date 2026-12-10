import SwiftUI

/// The Jamo card: the signature net-worth card on Home (DESIGN.md §14.2).
/// Solid colours, never Liquid Glass: glass is for controls, not content (§14.5).
/// Phase 0 shows only the empty state; figures arrive with real data in Phase 2.
struct BalanceCard: View {
    enum State {
        case empty
    }

    let state: State

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.xs) {
            Text("Net worth")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(.white.opacity(0.85))
            switch state {
            case .empty:
                Text("No accounts yet")
                    .font(.balance(.title))
                    .foregroundStyle(.white)
                Text("Add an account to see everything you own in one place.")
                    .font(.footnote)
                    .foregroundStyle(.white.opacity(0.85))
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Spacing.l)
        .background {
            RoundedRectangle(cornerRadius: Radius.heroCard, style: .continuous)
                .fill(LinearGradient(
                    // Fixed evergreen at both ends: the dark-mode accent is too light for white text.
                    colors: [Color(.cardBase), Color(.cardAccent)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                ))
        }
        .overlay(alignment: .topLeading) {
            // Gold sheen: a short highlight along the top edge, not a border (design-system.md
            // §11.4). The tilt effect is added with real data and is off with Reduce Motion (§14.6).
            GeometryReader { proxy in
                Capsule()
                    .fill(LinearGradient(colors: [.clear, Color(.gold), .clear], startPoint: .leading, endPoint: .trailing))
                    .frame(width: proxy.size.width * 0.45, height: 1.5)
                    .offset(x: proxy.size.width * 0.08)
            }
            .accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
    }
}

#Preview {
    BalanceCard(state: .empty).padding()
}
