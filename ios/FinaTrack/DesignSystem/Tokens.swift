import SwiftUI

// DESIGN.md §14.3–§14.5. Colours live in Assets.xcassets (light and dark variants) and are
// reached through generated symbols, e.g. Color(.gold). Gold is reserved for "yours,
// achieved" (goals, verified, card sheen) and is never used for buttons or warnings.

/// Spacing scale: 4, 8, 12, 16, 20, 24, 32 pt.
nonisolated enum Spacing {
    static let xxs: CGFloat = 4
    static let xs: CGFloat = 8
    static let s: CGFloat = 12
    static let m: CGFloat = 16
    static let l: CGFloat = 20
    static let xl: CGFloat = 24
    static let xxl: CGFloat = 32

    static let scale: [CGFloat] = [xxs, xs, s, m, l, xl, xxl]

    /// Screen margin: 16 pt, 20 pt on larger phones.
    static func screenMargin(for width: CGFloat) -> CGFloat {
        width >= 428 ? l : m
    }
}

nonisolated enum Radius {
    static let tile: CGFloat = 20
    static let heroCard: CGFloat = 28
}

/// Minimum touch target (DESIGN.md §14.5).
nonisolated enum TouchTarget {
    static let minimum: CGFloat = 44
}

extension Font {
    /// SF Pro Rounded, monospaced digits, for hero balance figures only (DESIGN.md §14.4).
    static func balance(_ style: Font.TextStyle = .largeTitle) -> Font {
        .system(style, design: .rounded).weight(.bold).monospacedDigit()
    }
}
