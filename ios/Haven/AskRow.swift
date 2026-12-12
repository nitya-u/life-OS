import SwiftUI

/// "Tell Martha…" box at the top of Health and Money (Nitya, 9 Dec: no forms; you type or dictate to Martha).
struct AskRow: View {
    @EnvironmentObject var app: AppModel
    let placeholder: String
    /// What Martha is told before your words, e.g. "Log this (meal, weight or workout):".
    let lead: String
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 10) {
            TextField(placeholder, text: $text, axis: .vertical)
                .lineLimit(1...4)
                .focused($focused)
                .submitLabel(.send)
                .onSubmit(send)
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Button { app.openMartha(.init(prompt: "", send: false)) } label: {
                    Image(systemName: "mic.fill").font(.system(size: 17)).frame(width: 36, height: 36)
                }
                .accessibilityLabel("Talk to Martha")
            } else {
                Button(action: send) {
                    Image(systemName: "arrow.up.circle.fill").font(.system(size: 28))
                }
                .accessibilityLabel("Send to Martha")
            }
        }
        .buttonStyle(.plain)
        .foregroundStyle(Color.accentColor)
    }

    private func send() {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { return }
        text = ""
        focused = false
        app.openMartha(.init(prompt: lead.isEmpty ? words : "\(lead) \(words)", send: true))
    }
}

/// A thin progress bar with a label row above it.
struct Meter: View {
    let title: String
    let value: String
    let fraction: Double
    var color: Color = .accentColor

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(title).font(.subheadline)
                Spacer()
                Text(value).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
            }
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.primary.opacity(0.08))
                    Capsule().fill(color).frame(width: max(4, g.size.width * min(1, max(0, fraction))))
                }
            }
            .frame(height: 6)
        }
        .padding(.vertical, 2)
    }
}

/// The small message that floats up after a tap.
struct Toast: View {
    let text: String?
    var body: some View {
        if let text {
            Text(text)
                .font(.subheadline)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(.regularMaterial, in: Capsule())
                .padding(.bottom, 16)
                .transition(.move(edge: .bottom).combined(with: .opacity))
        }
    }
}
