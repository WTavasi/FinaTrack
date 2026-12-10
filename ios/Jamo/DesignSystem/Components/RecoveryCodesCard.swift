import SwiftUI

/// Recovery codes as shown once, after sign-up or after getting new ones (DESIGN.md §5.5).
/// Hidden from screenshots of the app switcher and screen recordings like other secrets.
struct RecoveryCodesCard: View {
    let codes: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            VStack(alignment: .leading, spacing: Spacing.xs) {
                ForEach(codes, id: \.self) { code in
                    Text(code).font(.body.monospaced())
                }
            }
            .padding(Spacing.m)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: Radius.field, style: .continuous))
            .privacySensitive()
            .accessibilityIdentifier("recovery-codes")
            Button("Copy codes", systemImage: "doc.on.doc") {
                SensitiveClipboard.copy(codes.joined(separator: "\n"))
            }
            .buttonStyle(.jamoSecondary)
        }
    }
}
