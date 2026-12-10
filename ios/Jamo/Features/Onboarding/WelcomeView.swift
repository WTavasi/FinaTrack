import SwiftUI

/// The first screen (design-system.md §12.2): the Jamo mark, one line on what it is, and the
/// sign-in buttons in the thumb zone. Apple, Google and passkeys join behind capability flags
/// once they are decided (ADR-0018); until then "Continue with email" is the primary button.
struct WelcomeView: View {
    let session: AppSession

    var body: some View {
        NavigationStack {
            // Scrolls only when it must, so the buttons stay reachable at the largest text sizes.
            GeometryReader { proxy in
                let margin = Spacing.screenMargin(for: proxy.size.width)
                ScrollView {
                    VStack(spacing: Spacing.m) {
                        Spacer(minLength: Spacing.xxl)
                        JamoMark()
                        VStack(spacing: Spacing.xs) {
                            Text("Jamo")
                                .font(.largeTitle.weight(.bold))
                                .accessibilityAddTraits(.isHeader)
                            Text("All your money in one place.")
                                .font(.callout)
                                .foregroundStyle(.secondary)
                        }
                        .multilineTextAlignment(.center)
                        if let notice {
                            Label(notice, systemImage: "info.circle")
                                .font(.callout)
                                .foregroundStyle(.secondary)
                                .padding(.top, Spacing.xs)
                                .accessibilityIdentifier("signed-out-notice")
                        }
                        Spacer(minLength: Spacing.xxl)
                        VStack(spacing: Spacing.xs) {
                            NavigationLink("Continue with email") {
                                SignInView(session: session)
                            }
                            .buttonStyle(.jamoPrimary)
                            .accessibilityIdentifier("welcome-email")
                            NavigationLink("Can't sign in?") {
                                RecoveryChoiceView(session: session)
                            }
                            .buttonStyle(.jamoText)
                            .accessibilityIdentifier("welcome-recover")
                        }
                    }
                    .padding(.horizontal, margin)
                    .padding(.bottom, Spacing.m)
                    .frame(minHeight: proxy.size.height)
                }
                .scrollBounceBehavior(.basedOnSize)
            }
            .background(Color(.systemBackground))
        }
    }

    private var notice: LocalizedStringKey? {
        switch session.signedOutReason {
        case .tooManyPinAttempts: "You were signed out after too many wrong PINs."
        case .sessionEnded: "Your session ended. Sign in again."
        case .user, nil: nil
        }
    }
}

/// The Jamo mark: the wallet in gold on the evergreen card colours (DESIGN.md §14.2). Brand
/// artwork, so gold is allowed here as on the Jamo card.
struct JamoMark: View {
    @ScaledMetric(relativeTo: .largeTitle) private var size: CGFloat = 88

    var body: some View {
        RoundedRectangle(cornerRadius: Radius.tile, style: .continuous)
            .fill(LinearGradient(
                colors: [Color(.cardBase), Color(.cardAccent)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ))
            .frame(width: size, height: size)
            .overlay {
                Image(systemName: "wallet.bifold.fill")
                    .font(.system(size: size * 0.42, weight: .semibold))
                    .foregroundStyle(Color(.gold))
            }
            .accessibilityHidden(true)
    }
}

#Preview {
    WelcomeView(session: AppSession(api: nil))
}
