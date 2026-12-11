import SwiftUI

/// The native Life tab (Phase 3): a journal dump Martha files for you, Aishu's requests, the house.
struct LifeView: View {
    @EnvironmentObject var app: AppModel
    @StateObject private var model = FeedModel<LifeFeed>(path: "api/app/life", key: "life")
    @StateObject private var dictation = Dictation()
    @State private var dump = ""
    @State private var replying: LifeFeed.Request?
    @FocusState private var writing: Bool

    // Same instruction as the web Life page (Nitya, 9 Dec): Martha splits the dump and files each part.
    private static let lead = "Journal dump. Sort this out for me: anything I need to do goes into my tasks, money I spent into expenses, anything for Aishu as a note or request for her, food, water, workouts or weight into health. Save the reflective rest as one journal entry in my words. Then tell me in a line or two where each piece went."

    var body: some View {
        NavigationStack {
            List {
                journalBox
                if let f = model.feed {
                    requests(f)
                    shared(f)
                    records(f)
                    journal(f)
                    notes(f)
                    Section {
                        Button { app.page = .init(path: "/life") } label: { Label("Full Life page", systemImage: "rectangle.stack") }
                    }
                } else if model.loading {
                    HStack { Spacer(); ProgressView(); Spacer() }.listRowBackground(Color.clear)
                } else if model.failed {
                    Text("Couldn't load Life. Pull down to try again.").foregroundStyle(.secondary)
                }
            }
            .listStyle(.insetGrouped)
            .refreshable { await model.load() }
            .navigationTitle("Life")
            .overlay(alignment: .bottom) { Toast(text: model.toast).animation(.spring, value: model.toast) }
            .alert("Reply to \(model.feed?.partner ?? "Aishu")", isPresented: Binding(get: { replying != nil }, set: { if !$0 { replying = nil } })) {
                ReplyAlert(request: replying, model: model)
            }
        }
        .task { await model.load() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in Task { await model.load() } }
        .onChange(of: dictation.text) { _, words in if !words.isEmpty { dump = words } }
    }

    // MARK: Journal dump

    private var journalBox: some View {
        Section {
            ZStack(alignment: .topLeading) {
                if dump.isEmpty {
                    Text(dictation.listening ? "Listening…" : "What's on your mind? Write or talk as long as you like. Martha files each part where it belongs and keeps the rest in your journal.")
                        .foregroundStyle(.tertiary)
                        .padding(.top, 8)
                        .padding(.leading, 4)
                }
                TextEditor(text: $dump)
                    .focused($writing)
                    .frame(minHeight: 110)
                    .scrollContentBackground(.hidden)
            }
            HStack {
                Button {
                    if dictation.listening { dictation.stop() } else { writing = false; Task { await dictation.start() } }
                } label: {
                    Label(dictation.listening ? "Stop" : "Talk", systemImage: dictation.listening ? "stop.circle.fill" : "mic.fill")
                }
                .tint(dictation.listening ? .red : .accentColor)
                Spacer()
                Button {
                    dictation.stop()
                    let words = dump.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !words.isEmpty else { return }
                    dump = ""
                    writing = false
                    app.openMartha(.init(prompt: "\(Self.lead)\n\n\(words)", send: true))
                } label: {
                    Label("Give to Martha", systemImage: "arrow.up.circle.fill")
                }
                .buttonStyle(.borderedProminent)
                .disabled(dump.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .buttonStyle(.bordered)
            if let p = dictation.problem { Text(p).font(.caption).foregroundStyle(.red) }
        } header: {
            Text("Journal")
        }
    }

    // MARK: Aishu

    @ViewBuilder private func requests(_ f: LifeFeed) -> some View {
        let who = f.partner ?? "Aishu"
        Section("From \(who) · \(f.requests.count)") {
            if f.requests.isEmpty {
                Text("Nothing waiting. When \(who) asks Martha for something, it lands here.").font(.callout).foregroundStyle(.secondary)
            }
            ForEach(f.requests) { r in
                VStack(alignment: .leading, spacing: 8) {
                    Text(r.body)
                    Text([r.kind, r.due.map { "by \(day($0))" }, r.status == "accepted" ? "on your list" : nil].compactMap { $0 }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(.secondary)
                    HStack(spacing: 8) {
                        if r.status == "new" {
                            Button("On it") { model.run("On your list.") { try await AppAPI.answer(request: r.id, "accepted") } }
                                .buttonStyle(.borderedProminent)
                            Button("Can't") { model.run("Told her you can't.") { try await AppAPI.answer(request: r.id, "declined") } }
                        } else {
                            Button("Done") { model.run("Marked done.") { try await AppAPI.answer(request: r.id, "done") } }
                                .buttonStyle(.borderedProminent)
                        }
                        Button("Reply…") { replying = r }
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
                .padding(.vertical, 4)
            }
            Button { app.openMartha(.init(prompt: "Send Aishu a note: ", send: false)) } label: {
                Label("Message \(who) through Martha", systemImage: "heart.text.square")
            }
        }
    }

    @ViewBuilder private func shared(_ f: LifeFeed) -> some View {
        Section("Shared spending this month") {
            HStack {
                pill("You", f.shared.you)
                pill(f.partner ?? "Aishu", f.shared.partner)
                pill("Joint", f.shared.joint)
            }
        }
    }

    private func pill(_ title: String, _ v: Double) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(Money.inr(v, short: true)).font(.headline.monospacedDigit())
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func records(_ f: LifeFeed) -> some View {
        Section {
            if f.records.isEmpty {
                Text("Insurance, car, leases, appliances: tell Martha and she keeps where each is and when it renews.").font(.callout).foregroundStyle(.secondary)
            }
            ForEach(f.records) { r in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(r.title).lineLimit(1)
                        Text([r.provider, r.keptIn.map { "kept in \($0)" }].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Spacer()
                    if let d = r.renews { Text("renews \(day(d))").font(.caption).foregroundStyle(r.soon ? Palette.warn : Color.secondary) }
                }
            }
            Button { app.openMartha(.init(prompt: "Add a home record (what it is, provider, where the papers are kept, when it renews, cost): ", send: false)) } label: {
                Label("Add a record by telling Martha", systemImage: "plus")
            }
        } header: {
            Text("Home records and renewals")
        }
    }

    @ViewBuilder private func journal(_ f: LifeFeed) -> some View {
        Section {
            if f.journal.isEmpty {
                Text("No entries this week. Write or talk above.").font(.callout).foregroundStyle(.secondary)
            }
            ForEach(f.journal) { e in
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(Fmt.when(e.at))\(e.mood.map { " " + mood($0) } ?? "")").font(.caption).foregroundStyle(.secondary)
                    Text(e.body).font(.callout)
                }
                .padding(.vertical, 2)
            }
        } header: {
            HStack {
                Text("Journal this week")
                Spacer()
                Button("Ask me a question") { app.openMartha(.init(prompt: "Ask me one good question to journal on tonight, based on my day.", send: true)) }
                    .font(.caption).textCase(nil)
            }
        }
    }

    @ViewBuilder private func notes(_ f: LifeFeed) -> some View {
        if !f.notes.isEmpty {
            Section("Quick notes") {
                ForEach(f.notes) { n in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(n.body).font(.callout)
                        Text([n.business, Fmt.when(n.at)].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
    }

    private func mood(_ m: Int) -> String { ["😞", "😕", "😐", "🙂", "😄"][max(0, min(4, m - 1))] }

    private func day(_ ymd: String) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: String(ymd.prefix(10))) else { return ymd }
        return d.formatted(.dateTime.day().month(.abbreviated))
    }
}

/// The text field and buttons inside the "Reply to Aishu" alert.
private struct ReplyAlert: View {
    let request: LifeFeed.Request?
    @ObservedObject var model: FeedModel<LifeFeed>
    @State private var text = ""

    var body: some View {
        TextField("Your reply", text: $text)
        if let r = request {
            Button(r.status == "new" ? "Send, I'm on it" : "Send, it's done") {
                let reply = text
                model.run("Replied.") { try await AppAPI.answer(request: r.id, r.status == "new" ? "accepted" : "done", reply: reply) }
            }
        }
        Button("Cancel", role: .cancel) {}
    }
}
