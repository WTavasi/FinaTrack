import SwiftUI

/// The first screen: what FinaTrack is, then create an account or sign in (DESIGN.md §5.1).
struct WelcomeView: View {
    let session: AppSession

    var body: some View {
        NavigationStack {
            // Scrolls only when it must, so the buttons stay reachable at the largest text sizes.
            GeometryReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: Spacing.l) {
                        Spacer()
                        Image(systemName: "chart.pie.fill")
                            .font(.system(size: 56))
                            .foregroundStyle(Color.accentColor)
                            .accessibilityHidden(true)
                        Text("FinaTrack")
                            .font(.largeTitle.weight(.bold))
                            .accessibilityAddTraits(.isHeader)
                        Text("Everything you own and owe, in one private place.")
                            .font(.title3)
                            .foregroundStyle(.secondary)
                        if let notice {
                            Label(notice, systemImage: "info.circle")
                                .font(.callout)
                                .accessibilityIdentifier("signed-out-notice")
                        }
                        Spacer()
                        NavigationLink {
                            SignUpView(session: session)
                        } label: {
                            Text("Create account")
                                .font(.headline)
                                .frame(maxWidth: .infinity, minHeight: TouchTarget.minimum)
                        }
                        .buttonStyle(.borderedProminent)
                        .buttonBorderShape(.capsule)
                        NavigationLink {
                            SignInView(session: session)
                        } label: {
                            Text("Sign in")
                                .font(.headline)
                                .frame(maxWidth: .infinity, minHeight: TouchTarget.minimum)
                        }
                        .buttonStyle(.bordered)
                        .buttonBorderShape(.capsule)
                    }
                    .padding(Spacing.xl)
                    .frame(minHeight: proxy.size.height)
                }
                .scrollBounceBehavior(.basedOnSize)
            }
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
