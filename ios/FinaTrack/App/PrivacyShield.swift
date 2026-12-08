import SwiftUI

/// Covers the whole window whenever the app is not active, so the app-switcher snapshot
/// never shows balances (DESIGN.md §5.3, §9.6, §14.11). An opaque cover rather than a blur:
/// large figures can stay legible through a blur.
private struct PrivacyShield: ViewModifier {
    let isActive: Bool

    func body(content: Content) -> some View {
        content.overlay {
            if isActive {
                ZStack {
                    Color(.cardBase)
                    VStack(spacing: Spacing.m) {
                        Image(systemName: "lock.fill")
                            .font(.largeTitle)
                        Text("FinaTrack")
                            .font(.title2.weight(.semibold))
                    }
                    .foregroundStyle(.white)
                }
                .ignoresSafeArea()
                .accessibilityHidden(true)
            }
        }
        // No animation: the cover must be in place before the snapshot is taken.
        .transaction { $0.animation = nil }
    }
}

extension View {
    func privacyShield(isActive: Bool) -> some View {
        modifier(PrivacyShield(isActive: isActive))
    }
}
