import SwiftUI
import UIKit

/// Light, dark or the device's setting (DESIGN.md §14.10: appearance follows the device, with an
/// in-app override). Kept in UserDefaults on this phone only: a display preference, not personal
/// data, and it stays when the person signs out.
nonisolated enum AppearancePreference: String, CaseIterable, Identifiable, Sendable {
    case system, light, dark

    static let storageKey = "appearance"

    var id: Self { self }

    var title: LocalizedStringResource {
        switch self {
        case .system: "System"
        case .light: "Light"
        case .dark: "Dark"
        }
    }

    var interfaceStyle: UIUserInterfaceStyle {
        switch self {
        case .system: .unspecified
        case .light: .light
        case .dark: .dark
        }
    }

    /// Applied to every window rather than with `preferredColorScheme`, so sheets, alerts and the
    /// privacy cover follow it, and choosing System reliably goes back to the device's setting.
    @MainActor
    static func apply(_ preference: AppearancePreference) {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                window.overrideUserInterfaceStyle = preference.interfaceStyle
            }
        }
    }
}
