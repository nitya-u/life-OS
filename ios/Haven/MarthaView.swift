import SwiftUI

/// Martha's conversation, kept while the app runs so reopening the Haven button carries on where you left off.
@MainActor
final class MarthaChat: ObservableObject {
    static let shared = MarthaChat()

    struct Line: Identifiable, Equatable {
        var id = UUID()
        var role: String // "user" | "assistant"
        var text: String
    }

    @Published var lines: [Line] = []
    @Published var live = "" // her words as she writes them
    @Published var step: String?
    @Published var busy = false
    @Published var deep = false
    private(set) var conversation = UUID()
    private var lastUsed = Date.distantPast
    private var job: Task<Void, Never>?

    /// A fresh start after 30 quiet minutes, like the web panel.
    func wakeUp() {
        if Date().timeIntervalSince(lastUsed) > 30 * 60, !busy { reset() }
    }

    func reset() {
        job?.cancel()
        lines = []
        live = ""
        step = nil
        busy = false
        conversation = UUID()
    }

    func send(_ text: String, task: String? = nil) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, !busy else { return }
        lines.append(Line(role: "user", text: t))
        busy = true
        live = ""
        step = nil
        lastUsed = Date()
        let history = lines.suffix(30).map { AppAPI.Turn(role: $0.role, text: $0.text) }
        job = Task {
            do {
                for try await e in AppAPI.chat(history: Array(history), conversation: conversation, task: task, deep: deep) {
                    switch e {
                    case .text(let v):
                        if step != nil { step = nil; live = "" } // words after a look-up start a fresh line
                        live += v
                    case .step(let v):
                        step = v
                        live = ""
                    case .done(let reply):
                        lines.append(Line(role: "assistant", text: reply))
                        live = ""
                        step = nil
                    }
                }
            } catch HavenAPIError.unauthorized {
                NotificationCenter.default.post(name: .havenUnpaired, object: nil)
            } catch is CancellationError {
            } catch {
                lines.append(Line(role: "assistant", text: "I couldn't reach Haven just now. Check your connection and try again."))
            }
            live = ""
            step = nil
            busy = false
            lastUsed = Date()
            WorkModel.shared.refreshSoon() // she may have closed or handed off something
        }
    }
}

struct MarthaView: View {
    let seed: MarthaSeed
    @StateObject private var chat = MarthaChat.shared
    @StateObject private var dictation = Dictation()
    @State private var draft = ""
    @FocusState private var focused: Bool
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if let title = seed.taskTitle {
                    Label(title, systemImage: "checklist")
                        .font(.footnote)
                        .lineLimit(1)
                        .foregroundStyle(.secondary)
                        .padding(.horizontal)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(.thinMaterial)
                }
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 10) {
                            if chat.lines.isEmpty && !chat.busy {
                                Text("Tell me what to do, or what's on your mind. I'll file it, plan it or hand it off.")
                                    .foregroundStyle(.secondary)
                                    .padding(.top, 8)
                            }
                            ForEach(chat.lines) { Bubble(line: $0) }
                            if chat.busy {
                                if !chat.live.isEmpty {
                                    Bubble(line: .init(role: "assistant", text: chat.live))
                                }
                                HStack(spacing: 8) {
                                    ProgressView()
                                    Text(chat.step ?? "Thinking…").font(.footnote).foregroundStyle(.secondary)
                                }
                            }
                            Color.clear.frame(height: 1).id("end")
                        }
                        .padding()
                    }
                    .scrollDismissesKeyboard(.interactively)
                    .onChange(of: chat.lines.count) { _, _ in withAnimation { proxy.scrollTo("end") } }
                    .onChange(of: chat.live) { _, _ in proxy.scrollTo("end") }
                }
                composer
            }
            .navigationTitle("Martha")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { chat.reset() } label: { Image(systemName: "square.and.pencil") }
                        .accessibilityLabel("New conversation")
                        .disabled(chat.lines.isEmpty)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { AppModel.shared.open(path: "/talk?start=1") } label: { Image(systemName: "phone.fill") }
                        .accessibilityLabel("Call Martha")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Toggle(isOn: $chat.deep) { Text(chat.deep ? "Opus" : "Sonnet").font(.caption) }
                        .toggleStyle(.button)
                        .accessibilityLabel("Think harder (Opus)")
                }
            }
        }
        .onAppear {
            chat.wakeUp()
            if !seed.prompt.isEmpty {
                if seed.send { chat.send(seed.prompt, task: seed.taskId) } else { draft = seed.prompt }
            }
            focused = !seed.send
        }
        .onChange(of: dictation.text) { _, words in if !words.isEmpty { draft = words } }
    }

    private var composer: some View {
        VStack(spacing: 4) {
            if let p = dictation.problem {
                Text(p).font(.caption).foregroundStyle(.red)
            }
            HStack(alignment: .bottom, spacing: 8) {
                TextField(dictation.listening ? "Listening…" : "Message Martha", text: $draft, axis: .vertical)
                    .lineLimit(1...6)
                    .focused($focused)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 20))
                Button {
                    if dictation.listening { dictation.stop() } else { focused = false; Task { await dictation.start() } }
                } label: {
                    Image(systemName: dictation.listening ? "stop.circle.fill" : "mic.circle.fill")
                        .font(.system(size: 32))
                        .foregroundStyle(dictation.listening ? Color.red : Color.secondary)
                        .symbolEffect(.pulse, isActive: dictation.listening)
                }
                .accessibilityLabel(dictation.listening ? "Stop dictating" : "Dictate")
                Button {
                    dictation.stop()
                    chat.send(draft, task: seed.taskId)
                    draft = ""
                } label: {
                    Image(systemName: "arrow.up.circle.fill").font(.system(size: 32))
                }
                .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || chat.busy)
                .accessibilityLabel("Send")
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
        .background(.bar)
    }
}

private struct Bubble: View {
    let line: MarthaChat.Line

    var body: some View {
        let mine = line.role == "user"
        HStack {
            if mine { Spacer(minLength: 40) }
            Text(Self.rich(line.text)) // renders Martha's **bold** and links
                .textSelection(.enabled)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(mine ? Color.accentColor.opacity(0.18) : Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
            if !mine { Spacer(minLength: 40) }
        }
    }

    static func rich(_ s: String) -> AttributedString {
        if let a = try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)) { return a }
        // Never show raw asterisks if the parser gives up (Nitya, 12 Dec).
        return AttributedString(s.replacingOccurrences(of: "**", with: ""))
    }
}
