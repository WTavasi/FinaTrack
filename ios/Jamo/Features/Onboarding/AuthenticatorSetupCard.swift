import SwiftUI

/// The new authenticator to add: a QR code, the key grouped in fours, and copy and open buttons.
/// Used by sign-up and by recovery with a recovery code (DESIGN.md §5.1, §5.5).
struct AuthenticatorSetupCard: View {
    let totp: TotpSetup

    var body: some View {
        VStack(spacing: Spacing.m) {
            if let image = QRCode.image(for: totp.uri) {
                Image(uiImage: image)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 200, height: 200)
                    .accessibilityLabel("Authenticator QR code")
            }
            Text(Self.grouped(totp.secret))
                .font(.body.monospaced())
                .textSelection(.disabled)
                .multilineTextAlignment(.center)
                .accessibilityIdentifier("totp-secret")
            HStack(spacing: Spacing.s) {
                Button("Copy key", systemImage: "doc.on.doc") { SensitiveClipboard.copy(totp.secret) }
                if let url = URL(string: totp.uri) {
                    Link(destination: url) { Label("Open app", systemImage: "arrow.up.forward.app") }
                }
            }
            .buttonStyle(.jamoSecondary)
        }
        .frame(maxWidth: .infinity)
        .privacySensitive()
    }

    static func grouped(_ secret: String) -> String {
        stride(from: 0, to: secret.count, by: 4).map { start in
            let begin = secret.index(secret.startIndex, offsetBy: start)
            let end = secret.index(begin, offsetBy: 4, limitedBy: secret.endIndex) ?? secret.endIndex
            return String(secret[begin..<end])
        }.joined(separator: " ")
    }
}
