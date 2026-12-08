import SwiftUI

/// Title and one line on why the step is needed (DESIGN.md §5.1: every step explains itself).
struct StepHeader: View {
    let title: LocalizedStringKey
    let detail: LocalizedStringKey

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.xs) {
            Text(title)
                .font(.largeTitle.weight(.bold))
                .accessibilityAddTraits(.isHeader)
            Text(detail)
                .font(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The one main action of a screen. Shows progress and stays disabled while busy.
struct PrimaryButton: View {
    let title: LocalizedStringKey
    var isBusy = false
    var isEnabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                Text(title).opacity(isBusy ? 0 : 1)
                if isBusy { ProgressView() }
            }
            .font(.headline)
            .frame(maxWidth: .infinity, minHeight: TouchTarget.minimum)
        }
        .buttonStyle(.borderedProminent)
        .buttonBorderShape(.capsule)
        .disabled(isBusy || !isEnabled)
    }
}

/// A short, plain message under a form. Never shows server details.
struct FormMessage: View {
    let text: String?

    var body: some View {
        if let text {
            Label(text, systemImage: "exclamationmark.circle")
                .font(.callout)
                .foregroundStyle(.red)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("form-message")
        }
    }
}

/// Six digits in boxes, typed with the number pad. `concealed` shows dots (PIN), otherwise
/// the digits (email and authenticator codes, which iOS can fill in from Mail and Messages).
struct DigitsField: View {
    @Binding var text: String
    var length = 6
    var concealed = false
    var accessibilityLabel: LocalizedStringKey
    /// False where another field should take focus first, such as the sign-in email.
    var focusOnAppear = true
    var onComplete: (() -> Void)?

    @FocusState private var focused: Bool

    var body: some View {
        ZStack {
            // The real input sits under the boxes. Its own text and caret are clear so digits never
            // show through, and a concealed field (the app-lock PIN) is a SecureField so the system
            // treats it as secret: no keyboard learning, no copy, blanked in screen recordings.
            Group {
                if concealed {
                    SecureField("", text: $text)
                } else {
                    TextField("", text: $text)
                }
            }
                .foregroundStyle(.clear)
                .tint(.clear)
                .keyboardType(.numberPad)
                .textContentType(concealed ? nil : .oneTimeCode)
                .autocorrectionDisabled()
                .focused($focused)
                .opacity(0.02)
                .accessibilityLabel(accessibilityLabel)
                .accessibilityIdentifier("digits-field")
                .onChange(of: text) { _, value in
                    let digits = String(value.filter(\.isASCIIDigit).prefix(length))
                    if digits != value { text = digits }
                    if digits.count == length { onComplete?() }
                }
            HStack(spacing: Spacing.xs) {
                ForEach(0..<length, id: \.self) { index in
                    box(at: index)
                }
            }
            .accessibilityHidden(true)
            .allowsHitTesting(false)
        }
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
        .onAppear { if focusOnAppear { focused = true } }
    }

    private func box(at index: Int) -> some View {
        let characters = Array(text)
        let filled = index < characters.count
        return RoundedRectangle(cornerRadius: 12)
            .strokeBorder(index == characters.count && focused ? Color.accentColor : Color.secondary.opacity(0.4), lineWidth: 1.5)
            .frame(width: 44, height: 54)
            .overlay {
                if filled {
                    if concealed {
                        Circle().frame(width: 12, height: 12)
                    } else {
                        Text(String(characters[index])).font(.title2.monospacedDigit().weight(.semibold))
                    }
                }
            }
    }
}

private extension Character {
    var isASCIIDigit: Bool { ("0"..."9").contains(self) }
}
