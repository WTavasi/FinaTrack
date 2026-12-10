import SwiftUI

// design-system.md (v2). Colours live in Assets.xcassets (light and dark variants) and are
// reached through generated symbols, e.g. Color(.gold). Accent is only for things you can tap;
// gold only for "yours, achieved" (goals, verified, card sheen). Everything else uses system
// colours. Default: no borders or shadows; the only strokes are the focus and error rings.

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

/// The only four corner sizes (design-system.md §7), plus capsules and circles.
nonisolated enum Radius {
    static let heroCard: CGFloat = 28
    static let tile: CGFloat = 20
    /// Fields, digit boxes, account initials.
    static let field: CGFloat = 12

    static let scale: [CGFloat] = [heroCard, tile, field]
}

/// Minimum touch target (DESIGN.md §14.5).
nonisolated enum TouchTarget {
    static let minimum: CGFloat = 44
}

/// Heights of buttons and fields (design-system.md §11).
nonisolated enum ControlHeight {
    /// Primary and secondary buttons, text fields.
    static let large: CGFloat = 50
}

/// The width of the stroke drawn round the field being typed in, or a wrong one (§8).
nonisolated enum Ring {
    static let width: CGFloat = 2
}

extension Font {
    /// SF Pro Rounded, monospaced digits, for hero balance figures only (DESIGN.md §14.4).
    static func balance(_ style: Font.TextStyle = .largeTitle) -> Font {
        .system(style, design: .rounded).weight(.bold).monospacedDigit()
    }
}
