import CoreImage.CIFilterBuiltins
import SwiftUI
import UIKit

/// A QR code drawn on the device (no network, no third-party code).
nonisolated enum QRCode {
    static func image(for text: String, scale: CGFloat = 10) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: scale, y: scale)),
              let cgImage = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cgImage)
    }
}

/// Copies text that must not linger or sync: this device only, cleared after 60 seconds
/// (DESIGN.md §9.6).
@MainActor
enum SensitiveClipboard {
    static func copy(_ text: String) {
        UIPasteboard.general.setItems(
            [["public.utf8-plain-text": text]],
            options: [.localOnly: true, .expirationDate: Date.now.addingTimeInterval(60)]
        )
    }
}
