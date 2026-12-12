import SwiftUI

/// The Work tab (Nitya, 9 Dec): Today on your plate, To sort, Replies, Team. Open items only.
/// Drawn like the web Tasks page (12 Dec): dark cards, pill tabs. On iPhone it stays a list so
/// swipes work; on iPad, the unfolded Duo and the Mac it becomes a board of columns.
struct WorkView: View {
    enum Section: String, CaseIterable { case today = "Today", sort = "To sort", replies = "Replies", team = "Team" }

    @EnvironmentObject var app: AppModel
    @StateObject private var work = WorkModel.shared
    @State private var section: Section = .today
    @State private var showAll = false
    @State private var opened: WorkTask?
    @State private var handing: WorkTask?

    var body: some View {
        GeometryReader { g in
            Group {
                if g.size.width >= HV.z(900) { board(width: g.size.width) } else { phone }
            }
        }
        .hvPage()
        .overlay(alignment: .bottom) { toast }
        .sheet(item: $opened) { t in TaskSheet(task: t, inSort: work.feed?.sort.contains(t) == true, handOff: { handing = t }) }
        .sheet(item: $handing) { t in HandOffSheet(task: t) }
        .task { await work.load() }
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            Text("Work").font(HV.text(22, .semibold)).foregroundStyle(HV.ink)
            if let f = work.feed {
                Text("\(f.plateCount) on your plate").font(HV.text(13)).foregroundStyle(HV.muted)
            }
            Spacer()
            HvPill("What now?", icon: "sparkles") {
                app.openMartha(.init(prompt: "What should I do next? Look at my plate, my calendar and what's overdue.", send: true))
            }
        }
    }

    // MARK: iPhone and folded Duo: one list, pill tabs, swipes

    private var phone: some View {
        List {
            header.hvPlainRow()
            HvChips(options: Section.allCases, selection: $section, label: label).hvPlainRow()
            if let feed = work.feed {
                switch section {
                case .today: today(feed)
                case .sort: sort(feed)
                case .replies: replies(feed)
                case .team: team(feed)
                }
            } else if work.loading {
                ProgressView().frame(maxWidth: .infinity).padding(.top, HV.z(60)).hvPlainRow()
            } else {
                empty("Couldn't load your work. Pull down to try again.")
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .environment(\.defaultMinListRowHeight, 0)
        .refreshable { await work.load() }
    }

    private func label(_ s: Section) -> String {
        guard let f = work.feed else { return s.rawValue }
        let n: Int = switch s {
        case .today: f.today.count
        case .sort: f.sort.count
        case .replies: f.replies.count
        case .team: f.team.count
        }
        return n > 0 ? "\(s.rawValue) \(n)" : s.rawValue
    }

    // MARK: Today

    @ViewBuilder private func today(_ f: WorkFeed) -> some View {
        let rows = showAll ? f.today + f.later : f.today
        if rows.isEmpty {
            empty(f.plateCount == 0 ? "Nothing on your plate. Enjoy it." : "Nothing marked for today.")
        }
        ForEach(rows) { t in
            TaskRow(task: t, dim: !f.today.contains(t))
                .contentShape(Rectangle())
                .onTapGesture { opened = t }
                .hvListRow()
                .swipeActions(edge: .leading, allowsFullSwipe: true) {
                    Button { work.act(.init(kind: "task", id: t.id, action: "done"), done: "Closed.") } label: { Label("Done", systemImage: "checkmark") }.tint(.green)
                }
                .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                    Button { handing = t } label: { Label("Hand off", systemImage: "person.crop.circle.badge.arrow.forward") }.tint(.blue)
                    Button { work.act(.init(kind: "task", id: t.id, action: "tomorrow"), done: "Moved to tomorrow.") } label: { Label("Tomorrow", systemImage: "moon") }.tint(.orange)
                }
        }
        if f.plateCount > f.today.count {
            Button(showAll ? "Only today" : "Show all \(f.plateCount) on my plate") { withAnimation { showAll.toggle() } }
                .font(HV.text(13)).foregroundStyle(HV.accent)
                .frame(maxWidth: .infinity)
                .hvPlainRow()
        }
        if !rows.isEmpty {
            hint("Swipe right to close, left for tomorrow or to hand off. Tap for more.")
        }
    }

    // MARK: To sort

    @ViewBuilder private func sort(_ f: WorkFeed) -> some View {
        if f.sort.isEmpty { empty("Nothing new to sort.") }
        ForEach(f.sort) { t in sortCard(t).hvListRow() }
    }

    private func sortCard(_ t: WorkTask) -> some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            TaskRow(task: t).contentShape(Rectangle()).onTapGesture { opened = t }
            HStack(spacing: HV.z(8)) {
                HvPill("Mine", filled: true) { work.act(.init(kind: "task", id: t.id, action: "accept"), done: "On your plate.") }
                HvPill("Hand off") { handing = t }
                HvPill("Not mine", tint: HV.muted) { work.act(.init(kind: "task", id: t.id, action: "clear", clear: "not_mine"), done: "Cleared. Martha will learn from it.") }
            }
        }
    }

    // MARK: Replies

    @ViewBuilder private func replies(_ f: WorkFeed) -> some View {
        if f.replies.isEmpty { empty("No one is waiting on a reply.") }
        ForEach(f.replies) { r in replyCard(r).hvListRow() }
    }

    private func replyCard(_ r: ReplyItem) -> some View {
        VStack(alignment: .leading, spacing: HV.z(6)) {
            Text(r.subject).font(HV.text(15, .semibold)).foregroundStyle(HV.ink)
            if let s = r.summary { Text(s).font(HV.text(13)).foregroundStyle(HV.muted).lineLimit(3) }
            Text(meta([r.source == "Slack" ? "Slack" : r.account, r.business, r.at.map { ago($0) }])).font(HV.text(12)).foregroundStyle(HV.faint)
            HStack(spacing: HV.z(8)) {
                HvPill("Draft", icon: "sparkles", filled: true) {
                    app.openMartha(.init(prompt: "Draft a reply to the thread \"\(r.subject)\" (thread id \(r.id)) from the account it arrived on.", send: true))
                }
                HvPill("Already replied") { work.act(.init(kind: "reply", id: r.id, action: "replied")) }
                HvPill("No reply", tint: HV.muted) { work.act(.init(kind: "reply", id: r.id, action: "no_reply")) }
            }
            .padding(.top, HV.z(4))
        }
    }

    // MARK: Team

    @ViewBuilder private func team(_ f: WorkFeed) -> some View {
        if !f.suggestions.isEmpty {
            HvLabel("Martha suggests handing off").hvPlainRow()
            ForEach(f.suggestions) { s in suggestionCard(s).hvListRow() }
            HvLabel("With the team").hvPlainRow()
        }
        if f.team.isEmpty { empty("Nothing handed off right now.") }
        ForEach(f.team) { t in teamCard(t).hvListRow() }
    }

    private func suggestionCard(_ s: HandoffSuggestion) -> some View {
        VStack(alignment: .leading, spacing: HV.z(6)) {
            Text(s.title).font(HV.text(15, .semibold)).foregroundStyle(HV.ink)
            Text(s.reason).font(HV.text(13)).foregroundStyle(HV.muted).lineLimit(3)
            HStack(spacing: HV.z(8)) {
                HvPill("Hand to \(s.person.split(separator: " ").first.map(String.init) ?? s.person)", filled: true) {
                    work.act(.init(kind: "suggestion", id: s.id, action: "accept"), done: "Handed off.")
                }
                HvPill("Skip", tint: HV.muted) { work.act(.init(kind: "suggestion", id: s.id, action: "dismiss")) }
            }
            .padding(.top, HV.z(4))
        }
    }

    private func teamCard(_ t: WorkTask) -> some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            TaskRow(task: t).contentShape(Rectangle()).onTapGesture { opened = t }
            HStack(spacing: HV.z(8)) {
                HvPill("Chase", filled: true) {
                    app.openMartha(.init(prompt: "Draft a short chaser to \(t.withPerson ?? "whoever has it") about \"\(t.title)\". Show me before sending.", send: true, taskId: t.id, taskTitle: t.title))
                }
                HvPill("Take back") { work.act(.init(kind: "task", id: t.id, action: "takeback"), done: "Back on your plate.") }
                HvPill("Done", tint: HV.good) { work.act(.init(kind: "task", id: t.id, action: "done"), done: "Closed.") }
            }
        }
    }

    // MARK: iPad, unfolded Duo and Mac: a board

    private func board(width: CGFloat) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: HV.z(16)) {
                header
                if let f = work.feed {
                    HStack(alignment: .top, spacing: HV.z(16)) {
                        column("Today", count: f.today.count, icon: "sun.max") {
                            let rows = showAll ? f.today + f.later : f.today
                            if rows.isEmpty { quiet(f.plateCount == 0 ? "Nothing on your plate. Enjoy it." : "Nothing marked for today.") }
                            ForEach(rows) { t in todayCard(t, dim: !f.today.contains(t)) }
                            if f.plateCount > f.today.count {
                                Button(showAll ? "Only today" : "Show all \(f.plateCount) on my plate") { withAnimation { showAll.toggle() } }
                                    .buttonStyle(.plain).font(HV.text(13)).foregroundStyle(HV.accent)
                            }
                        }
                        VStack(alignment: .leading, spacing: HV.z(16)) {
                            column("To sort", count: f.sort.count, icon: "tray") {
                                if f.sort.isEmpty { quiet("Nothing new to sort.") }
                                ForEach(f.sort) { t in sortCard(t).hvCard() }
                            }
                            if width < HV.z(1250) {
                                column("Replies owed", count: f.replies.count, icon: "arrowshape.turn.up.left") {
                                    if f.replies.isEmpty { quiet("No one is waiting on a reply.") }
                                    ForEach(f.replies) { r in replyCard(r).hvCard() }
                                }
                            }
                            column("With the team", count: f.team.count, icon: "person.2") {
                                ForEach(f.suggestions) { s in suggestionCard(s).hvCard() }
                                if f.team.isEmpty { quiet("Nothing handed off right now.") }
                                ForEach(f.team) { t in teamCard(t).hvCard() }
                            }
                        }
                        if width >= HV.z(1250) {
                            column("Replies owed", count: f.replies.count, icon: "arrowshape.turn.up.left") {
                                if f.replies.isEmpty { quiet("No one is waiting on a reply.") }
                                ForEach(f.replies) { r in replyCard(r).hvCard() }
                            }
                        }
                    }
                } else if work.loading {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, HV.z(80))
                } else {
                    quiet("Couldn't load your work. Pull down to try again.")
                }
            }
            .padding(.horizontal, HV.z(28)).padding(.top, HV.z(12)).padding(.bottom, HV.z(28))
            .frame(maxWidth: HV.z(1500))
            .frame(maxWidth: .infinity)
        }
        .refreshable { await work.load() }
    }

    private func column<C: View>(_ title: String, count: Int, icon: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            HStack(spacing: HV.z(6)) {
                Image(systemName: icon).font(.system(size: HV.z(12))).foregroundStyle(HV.muted)
                Text(title).font(HV.text(14, .semibold)).foregroundStyle(HV.ink)
                if count > 0 { Text("\(count)").font(HV.text(12)).foregroundStyle(HV.muted) }
            }
            content()
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func todayCard(_ t: WorkTask, dim: Bool) -> some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            TaskRow(task: t, dim: dim).contentShape(Rectangle()).onTapGesture { opened = t }
            HStack(spacing: HV.z(8)) {
                HvPill("Done", icon: "checkmark", tint: HV.good) { work.act(.init(kind: "task", id: t.id, action: "done"), done: "Closed.") }
                HvPill("Tomorrow", icon: "moon") { work.act(.init(kind: "task", id: t.id, action: "tomorrow"), done: "Moved to tomorrow.") }
                HvPill("Hand off") { handing = t }
            }
        }
        .hvCard()
        .contextMenu {
            Button { opened = t } label: { Label("Open", systemImage: "arrow.up.right.square") }
            Button { app.openMartha(.init(prompt: "Help me with \"\(t.title)\".", send: true, taskId: t.id, taskTitle: t.title)) } label: { Label("Ask Martha", systemImage: "sparkles") }
        }
    }

    private func quiet(_ text: String) -> some View {
        Text(text).font(HV.text(13)).foregroundStyle(HV.muted).frame(maxWidth: .infinity, alignment: .leading).hvCard()
    }

    // MARK: Bits

    private func empty(_ text: String) -> some View {
        Text(text).font(HV.text(14)).foregroundStyle(HV.muted).frame(maxWidth: .infinity).padding(.vertical, HV.z(24)).hvPlainRow()
    }

    private func hint(_ text: String) -> some View {
        Text(text).font(HV.text(12)).foregroundStyle(HV.faint).frame(maxWidth: .infinity).hvPlainRow()
    }

    // MARK: Toast

    @ViewBuilder private var toast: some View {
        if let t = work.toast {
            Text(t)
                .font(.footnote)
                .padding(.horizontal, HV.z(14))
                .padding(.vertical, HV.z(10))
                .background(.regularMaterial, in: Capsule())
                .padding(.bottom, HV.z(12))
                .transition(.move(edge: .bottom).combined(with: .opacity))
        } else if work.offline {
            Label("Offline, showing your last list", systemImage: "wifi.slash")
                .font(.caption)
                .padding(HV.z(8))
                .background(.regularMaterial, in: Capsule())
                .padding(.bottom, HV.z(12))
        }
    }
}

func meta(_ parts: [String?]) -> String { parts.compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ") }

func ago(_ d: Date) -> String {
    let f = RelativeDateTimeFormatter()
    f.unitsStyle = .short
    return f.localizedString(for: d, relativeTo: Date())
}

struct TaskRow: View {
    let task: WorkTask
    var dim = false

    var body: some View {
        VStack(alignment: .leading, spacing: HV.z(5)) {
            Text(task.title).font(HV.text(15, .semibold)).foregroundStyle(dim ? HV.muted : HV.ink)
            if let d = task.details, !d.isEmpty {
                Text(d).font(HV.text(13)).foregroundStyle(HV.muted).lineLimit(2)
            }
            if let u = task.update {
                Text("\(u.by ?? "Update"): \(u.text)").font(HV.text(12)).foregroundStyle(HV.muted).lineLimit(2)
                    .padding(.horizontal, HV.z(8)).padding(.vertical, HV.z(6))
                    .background(HV.surface, in: RoundedRectangle(cornerRadius: HV.z(8)))
            }
            HStack(spacing: HV.z(6)) {
                Text(task.source).font(HV.text(11, .medium)).foregroundStyle(HV.muted)
                    .padding(.horizontal, HV.z(7)).padding(.vertical, HV.z(2))
                    .background(HV.surface, in: Capsule())
                    .overlay(Capsule().stroke(HV.line, lineWidth: HV.z(1)))
                if let due = task.dueAt {
                    Text(task.overdue ? "Overdue · \(due.formatted(.dateTime.day().month()))" : "Due \(due.formatted(.dateTime.weekday(.abbreviated).day().month()))")
                        .font(HV.text(12)).foregroundStyle(task.overdue ? HV.bad : HV.muted)
                }
                Text(meta([task.business, task.withPerson.map { "with \($0)" }])).font(HV.text(12)).foregroundStyle(HV.faint).lineLimit(1)
            }
        }
    }
}
