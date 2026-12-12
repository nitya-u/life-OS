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
        HvScreen(title: "Life", refresh: { await model.load() }) { width in
            if width >= HV.z(760) {
                HStack(alignment: .top, spacing: HV.z(14)) {
                    VStack(spacing: HV.z(14)) {
                        journalBox
                        if let f = model.feed { journal(f); notes(f) }
                    }
                    .frame(maxWidth: .infinity)
                    VStack(spacing: HV.z(14)) {
                        if let f = model.feed { requests(f); shared(f); records(f) }
                    }
                    .frame(maxWidth: .infinity)
                }
            } else {
                journalBox
                if let f = model.feed {
                    requests(f)
                    shared(f)
                    records(f)
                    journal(f)
                    notes(f)
                }
            }
            if model.feed == nil {
                if model.loading {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, HV.z(60))
                } else if model.failed {
                    Text("Couldn't load Life. Pull down to try again.").font(HV.text(14)).foregroundStyle(HV.muted)
                }
            }
        }
        .overlay(alignment: .bottom) { Toast(text: model.toast).animation(.spring, value: model.toast) }
        .alert("Reply to \(model.feed?.partner ?? "Aishu")", isPresented: Binding(get: { replying != nil }, set: { if !$0 { replying = nil } })) {
            ReplyAlert(request: replying, model: model)
        }
        .task { await model.load() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in Task { await model.load() } }
        .onChange(of: dictation.text) { _, words in if !words.isEmpty { dump = words } }
    }

    // MARK: Journal dump

    private var journalBox: some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            HvLabel("What's on your mind?")
            ZStack(alignment: .topLeading) {
                if dump.isEmpty {
                    Text(dictation.listening ? "Listening…" : "Write or talk as long as you like. Martha files each part where it belongs and keeps the rest in your journal.")
                        .font(HV.text(15))
                        .foregroundStyle(HV.faint)
                        .padding(.top, HV.z(8))
                        .padding(.leading, HV.z(5))
                }
                TextEditor(text: $dump)
                    .font(HV.text(15))
                    .foregroundStyle(HV.ink)
                    .focused($writing)
                    .frame(minHeight: HV.z(120))
                    .scrollContentBackground(.hidden)
            }
            .padding(HV.z(6))
            .background(HV.surface, in: RoundedRectangle(cornerRadius: HV.z(10)))
            HStack(spacing: HV.z(8)) {
                HvPill(dictation.listening ? "Stop" : "Talk", icon: dictation.listening ? "stop.circle.fill" : "mic.fill", tint: dictation.listening ? HV.bad : nil) {
                    if dictation.listening { dictation.stop() } else { writing = false; Task { await dictation.start() } }
                }
                Spacer()
                HvPill("Give to Martha", icon: "arrow.up", filled: true) {
                    dictation.stop()
                    let words = dump.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !words.isEmpty else { return }
                    dump = ""
                    writing = false
                    app.openMartha(.init(prompt: "\(Self.lead)\n\n\(words)", send: true))
                }
                .opacity(dump.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0.45 : 1)
            }
            if let p = dictation.problem { Text(p).font(HV.text(12)).foregroundStyle(HV.bad) }
        }
        .hvCard()
    }

    // MARK: Aishu

    @ViewBuilder private func requests(_ f: LifeFeed) -> some View {
        let who = f.partner ?? "Aishu"
        VStack(alignment: .leading, spacing: HV.z(12)) {
            HStack(spacing: HV.z(6)) {
                Image(systemName: "heart.fill").font(.system(size: HV.z(11))).foregroundStyle(Lane.color("family"))
                Text("From \(who)").font(HV.text(13, .medium)).foregroundStyle(HV.ink)
                if !f.requests.isEmpty { Text("\(f.requests.count)").font(HV.text(12)).foregroundStyle(HV.muted) }
                Spacer()
            }
            if f.requests.isEmpty {
                Text("Nothing waiting. When \(who) asks Martha for something, it lands here.").font(HV.text(13)).foregroundStyle(HV.muted)
            }
            ForEach(f.requests) { r in
                VStack(alignment: .leading, spacing: HV.z(8)) {
                    Text(r.body).font(HV.text(14)).foregroundStyle(HV.ink)
                    Text([r.kind, r.due.map { "by \(day($0))" }, r.status == "accepted" ? "on your list" : nil].compactMap { $0 }.joined(separator: " · "))
                        .font(HV.text(12)).foregroundStyle(HV.faint)
                    HStack(spacing: HV.z(8)) {
                        if r.status == "new" {
                            HvPill("On it", filled: true) { model.run("On your list.") { try await AppAPI.answer(request: r.id, "accepted") } }
                            HvPill("Can't", tint: HV.muted) { model.run("Told her you can't.") { try await AppAPI.answer(request: r.id, "declined") } }
                        } else {
                            HvPill("Done", filled: true) { model.run("Marked done.") { try await AppAPI.answer(request: r.id, "done") } }
                        }
                        HvPill("Reply…") { replying = r }
                    }
                }
                .padding(HV.z(12))
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(HV.surface, in: RoundedRectangle(cornerRadius: HV.z(10)))
            }
            HvPill("Message \(who) through Martha", icon: "heart.text.square") {
                app.openMartha(.init(prompt: "Send Aishu a note: ", send: false))
            }
        }
        .hvCard()
    }

    private func shared(_ f: LifeFeed) -> some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            HvLabel("Shared spending this month")
            HStack(spacing: HV.z(10)) {
                pill("You", f.shared.you, HV.strain)
                pill(f.partner ?? "Aishu", f.shared.partner, Lane.color("family"))
                pill("Joint", f.shared.joint, HV.goal)
            }
        }
        .hvCard()
    }

    private func pill(_ title: String, _ v: Double, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: HV.z(3)) {
            HStack(spacing: HV.z(5)) {
                Dot(color: color, size: HV.z(7))
                Text(title).font(HV.text(12)).foregroundStyle(HV.muted).lineLimit(1)
            }
            Text(Money.inr(v, short: true)).font(HV.big(18)).foregroundStyle(HV.ink)
        }
        .padding(HV.z(10))
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(HV.surface, in: RoundedRectangle(cornerRadius: HV.z(10)))
    }

    private func records(_ f: LifeFeed) -> some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            HvLabel("Home records and renewals")
            if f.records.isEmpty {
                Text("Insurance, car, leases, appliances: tell Martha and she keeps where each is and when it renews.").font(HV.text(13)).foregroundStyle(HV.muted)
            }
            ForEach(f.records) { r in
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: HV.z(2)) {
                        Text(r.title).font(HV.text(14)).foregroundStyle(HV.ink).lineLimit(1)
                        Text([r.provider, r.keptIn.map { "kept in \($0)" }].compactMap { $0 }.joined(separator: " · ")).font(HV.text(12)).foregroundStyle(HV.faint).lineLimit(1)
                    }
                    Spacer()
                    if let d = r.renews { Text("renews \(day(d))").font(HV.text(12)).foregroundStyle(r.soon ? HV.warn : HV.muted) }
                }
            }
            HvPill("Add a record", icon: "plus") {
                app.openMartha(.init(prompt: "Add a home record (what it is, provider, where the papers are kept, when it renews, cost): ", send: false))
            }
        }
        .hvCard()
    }

    private func journal(_ f: LifeFeed) -> some View {
        VStack(alignment: .leading, spacing: HV.z(12)) {
            HStack {
                HvLabel("Journal this week")
                Spacer()
                Button { app.openMartha(.init(prompt: "Ask me one good question to journal on tonight, based on my day.", send: true)) } label: {
                    Text("Ask me a question →").font(HV.text(12)).foregroundStyle(HV.muted)
                }
                .buttonStyle(.plain)
            }
            if f.journal.isEmpty {
                Text("No entries this week. Write or talk above.").font(HV.text(13)).foregroundStyle(HV.muted)
            }
            ForEach(f.journal) { e in
                VStack(alignment: .leading, spacing: HV.z(4)) {
                    Text("\(Fmt.when(e.at))\(e.mood.map { " " + mood($0) } ?? "")").font(HV.text(12)).foregroundStyle(HV.faint)
                    Text(e.body).font(HV.text(14)).foregroundStyle(HV.ink)
                }
                .padding(.leading, HV.z(10))
                .overlay(alignment: .leading) { Rectangle().fill(HV.sleep.opacity(0.6)).frame(width: HV.z(2)) }
            }
        }
        .hvCard()
    }

    @ViewBuilder private func notes(_ f: LifeFeed) -> some View {
        if !f.notes.isEmpty {
            VStack(alignment: .leading, spacing: HV.z(10)) {
                HvLabel("Quick notes")
                ForEach(f.notes) { n in
                    VStack(alignment: .leading, spacing: HV.z(2)) {
                        Text(n.body).font(HV.text(14)).foregroundStyle(HV.ink)
                        Text([n.business, Fmt.when(n.at)].compactMap { $0 }.joined(separator: " · ")).font(HV.text(12)).foregroundStyle(HV.faint)
                    }
                }
            }
            .hvCard()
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
