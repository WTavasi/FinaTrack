import Testing
import UIKit
@testable import Jamo

/// design-system.md §4.1, §7, §11: the colours stay readable on every background they are used
/// on, in light and dark, and the shapes and sizes stay on the scale.
@Suite("Design system v2")
struct DesignSystemTests {
    private static let styles: [UIUserInterfaceStyle] = [.light, .dark]

    /// The system backgrounds text and controls sit on.
    private static let backgrounds: [UIColor] = [
        .systemBackground, .systemGroupedBackground, .secondarySystemGroupedBackground
    ]

    @Test(
        "Accent, gold text, growth, loss and warning reach 4.5:1 on every background",
        arguments: [
            ("accent", UIColor(resource: .accent)),
            ("goldText", UIColor(resource: .goldText)),
            ("growth", UIColor(resource: .growth)),
            ("loss", UIColor(resource: .loss)),
            ("warning", UIColor(resource: .warning))
        ]
    )
    func textColoursContrast(name: String, colour: UIColor) {
        for style in Self.styles {
            for background in Self.backgrounds {
                let ratio = Self.contrast(colour, background, style)
                #expect(ratio >= 4.5, "\(name) on \(background) in \(style.rawValue): \(ratio)")
            }
        }
    }

    @Test("Text on the primary button reaches 4.5:1")
    func onAccent() {
        for style in Self.styles {
            #expect(Self.contrast(.systemBackground, UIColor(resource: .accent), style) >= 4.5)
        }
    }

    @Test("White text on the Jamo card reaches 4.5:1 across its gradient")
    func cardText() {
        for style in Self.styles {
            #expect(Self.contrast(.white, UIColor(resource: .cardBase), style) >= 4.5)
            #expect(Self.contrast(.white, UIColor(resource: .cardAccent), style) >= 4.5)
        }
    }

    @Test("Four corner sizes only, and the control heights")
    func shapesAndSizes() {
        #expect(Radius.scale == [28, 20, 12])
        #expect(ControlHeight.large == 50)
        #expect(ControlHeight.large >= TouchTarget.minimum)
        #expect(Ring.width == 2)
    }

    @Test("Appearance choices map to the window style and keep their stored values")
    func appearance() {
        #expect(AppearancePreference.allCases == [.system, .light, .dark])
        #expect(AppearancePreference.system.interfaceStyle == .unspecified)
        #expect(AppearancePreference.light.interfaceStyle == .light)
        #expect(AppearancePreference.dark.interfaceStyle == .dark)
        // Stored in UserDefaults: renaming a case would silently reset everyone's choice.
        #expect(AppearancePreference.allCases.map(\.rawValue) == ["system", "light", "dark"])
        #expect(AppearancePreference(rawValue: "sepia") == nil)
    }

    @Test("Biometric buttons name the method the phone has")
    func biometricNames() {
        #expect(Biometrics.Kind.faceID.name == "Face ID")
        #expect(Biometrics.Kind.touchID.name == "Touch ID")
        #expect(Biometrics.Kind.touchID.systemImage == "touchid")
    }

    // MARK: WCAG 2.x contrast

    private static func contrast(_ first: UIColor, _ second: UIColor, _ style: UIUserInterfaceStyle) -> Double {
        let traits = UITraitCollection(userInterfaceStyle: style)
        let lighter = max(luminance(first.resolvedColor(with: traits)), luminance(second.resolvedColor(with: traits)))
        let darker = min(luminance(first.resolvedColor(with: traits)), luminance(second.resolvedColor(with: traits)))
        return (lighter + 0.05) / (darker + 0.05)
    }

    private static func luminance(_ colour: UIColor) -> Double {
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
        colour.getRed(&red, green: &green, blue: &blue, alpha: &alpha)
        func channel(_ value: CGFloat) -> Double {
            let component = Double(value)
            return component <= 0.039_28 ? component / 12.92 : pow((component + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
    }
}
