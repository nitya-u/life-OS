import SwiftUI

/// The Work tab (Nitya, 9 Dec): Today on your plate, To sort, Replies, Team. Open items only.
struct WorkView: View {
    enum Section: String, CaseIterable { case today = "Today", sort = "To sort", replies = "Replies", team = "Team" }

    @EnvironmentObject var app: AppModel
    @StateObject private var work = WorkModel.shared
    @State private var section: Section = .today
    @State private var showAll = false
    @State private var opened: WorkTask?
    @State private var handing: WorkTask?

    var body: some View {
        NavigationStack {
            List {
                Picker("Show", selection: $section) {
                    ForEach(Section.allCases, id: \.self) { s in Text(label(s)).tag(s) }
                }
                .pickerStyle(.segmented)
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                .listRowBackground(Color.clear)

                if let feed = work.feed {
                    switch section {
                    case .today: today(feed)
                    case .sort: sort(feed)
                    case .replies: replies(feed)
                    case .team: team(feed)
                    }
                } else if work.loading {
                    HStack { Spacer(); ProgressView(); Spacer() }.listRowBackground(Color.clear)
                } else {
                    empty("Couldn't load your work. Pull down to try again.")
                }
            }
            .listStyle(.insetGrouped)
            .refreshable { await work.load() }
            .navigationTitle("Work")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button { app.page = .init(path: "/tasks") } label: { Label("Full Tasks page", systemImage: "list.bullet.rectangle") }
                        Button { app.page = .init(path: "/") } label: { Label("Home", systemImage: "house") }
                        Button { app.page = .init(path: "/settings") } label: { Label("Settings", systemImage: "gear") }
                    } label: { Image(systemName: "ellipsis.circle") }
                }
            }
            .overlay(alignment: .bottom) { toast }
            .sheet(item: $opened) { t in TaskSheet(task: t, inSort: work.feed?.sort.contains(t) == true, handOff: { handing = t }) }
            .sheet(item: $handing) { t in HandOffSheet(task: t) }
        }
        .task { await work.load() }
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
                .font(.footnote)
                .frame(maxWidth: .infinity)
                .listRowBackground(Color.clear)
        }
        if !rows.isEmpty {
            hint("Swipe right to close, left for tomorrow or to hand off. Tap for more.")
        }
    }

    // MARK: To sort

    @ViewBuilder private func sort(_ f: WorkFeed) -> some View {
        if f.sort.isEmpty { empty("Nothing new to sort.") }
        ForEach(f.sort) { t in
            VStack(alignment: .leading, spacing: 8) {
                TaskRow(task: t).contentShape(Rectangle()).onTapGesture { opened = t }
                HStack(spacing: 8) {
                    Button("Mine") { work.act(.init(kind: "task", id: t.id, action: "accept"), done: "On your plate.") }
                        .buttonStyle(.borderedProminent)
                    Button("Hand off") { handing = t }.buttonStyle(.bordered)
                    Button("Not mine") { work.act(.init(kind: "task", id: t.id, action: "clear", clear: "not_mine"), done: "Cleared. Martha will learn from it.") }
                        .buttonStyle(.bordered)
                        .tint(Color.secondary)
                }
                .controlSize(.small)
            }
            .padding(.vertical, 2)
        }
    }

    // MARK: Replies

    @ViewBuilder private func replies(_ f: WorkFeed) -> some View {
        if f.replies.isEmpty { empty("No one is waiting on a reply.") }
        ForEach(f.replies) { r in
            VStack(alignment: .leading, spacing: 6) {
                Text(r.subject).font(.subheadline.weight(.semibold))
                if let s = r.summary { Text(s).font(.footnote).foregroundStyle(.secondary).lineLimit(3) }
                Text(meta([r.source == "Slack" ? "Slack" : r.account, r.business, r.at.map { ago($0) }])).font(.caption).foregroundStyle(.tertiary)
                HStack(spacing: 8) {
                    Button("Draft") {
                        app.openMartha(.init(prompt: "Draft a reply to the thread \"\(r.subject)\" (thread id \(r.id)) from the account it arrived on.", send: true))
                    }
                    .buttonStyle(.borderedProminent)
                    Button("Already replied") { work.act(.init(kind: "reply", id: r.id, action: "replied")) }.buttonStyle(.bordered)
                    Button("No reply") { work.act(.init(kind: "reply", id: r.id, action: "no_reply")) }.buttonStyle(.bordered).tint(Color.secondary)
                }
                .controlSize(.small)
            }
            .padding(.vertical, 2)
        }
    }

    // MARK: Team

    @ViewBuilder private func team(_ f: WorkFeed) -> some View {
        if !f.suggestions.isEmpty {
            SwiftUI.Section("Martha suggests handing off") {
                ForEach(f.suggestions) { s in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(s.title).font(.subheadline.weight(.semibold))
                        Text(s.reason).font(.footnote).foregroundStyle(.secondary).lineLimit(3)
                        HStack(spacing: 8) {
                            Button("Hand to \(s.person.split(separator: " ").first.map(String.init) ?? s.person)") {
                                work.act(.init(kind: "suggestion", id: s.id, action: "accept"), done: "Handed off.")
                            }
                            .buttonStyle(.borderedProminent)
                            Button("Skip") { work.act(.init(kind: "suggestion", id: s.id, action: "dismiss")) }.buttonStyle(.bordered).tint(Color.secondary)
                        }
                        .controlSize(.small)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
        SwiftUI.Section(f.suggestions.isEmpty ? "" : "With the team") {
            if f.team.isEmpty { empty("Nothing handed off right now.") }
            ForEach(f.team) { t in
                VStack(alignment: .leading, spacing: 8) {
                    TaskRow(task: t).contentShape(Rectangle()).onTapGesture { opened = t }
                    HStack(spacing: 8) {
                        Button("Chase") {
                            app.openMartha(.init(prompt: "Draft a short chaser to \(t.withPerson ?? "whoever has it") about \"\(t.title)\". Show me before sending.", send: true, taskId: t.id, taskTitle: t.title))
                        }
                        .buttonStyle(.borderedProminent)
                        Button("Take back") { work.act(.init(kind: "task", id: t.id, action: "takeback"), done: "Back on your plate.") }.buttonStyle(.bordered)
                        Button("Done") { work.act(.init(kind: "task", id: t.id, action: "done"), done: "Closed.") }.buttonStyle(.bordered).tint(.green)
                    }
                    .controlSize(.small)
                }
                .padding(.vertical, 2)
            }
        }
    }

    // MARK: Bits

    private func empty(_ text: String) -> some View {
        Text(text).foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.vertical, 24).listRowBackground(Color.clear)
    }

    private func hint(_ text: String) -> some View {
        Text(text).font(.caption).foregroundStyle(.tertiary).frame(maxWidth: .infinity).listRowBackground(Color.clear)
    }

    @ViewBuilder private var toast: some View {
        if let t = work.toast {
            Text(t)
                .font(.footnote)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(.regularMaterial, in: Capsule())
                .padding(.bottom, 12)
                .transition(.move(edge: .bottom).combined(with: .opacity))
        } else if work.offline {
            Label("Offline, showing your last list", systemImage: "wifi.slash")
                .font(.caption)
                .padding(8)
                .background(.regularMaterial, in: Capsule())
                .padding(.bottom, 12)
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
        VStack(alignment: .leading, spacing: 4) {
            Text(task.title).font(.subheadline.weight(.semibold)).foregroundStyle(dim ? .secondary : .primary)
            if let d = task.details, !d.isEmpty {
                Text(d).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
            }
            if let u = task.update {
                Text("\(u.by ?? "Update"): \(u.text)").font(.caption).foregroundStyle(.secondary).lineLimit(2)
                    .padding(6).background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 6))
            }
            HStack(spacing: 6) {
                Text(task.source).font(.caption2.weight(.medium)).padding(.horizontal, 6).padding(.vertical, 2).background(Color(.tertiarySystemFill), in: Capsule())
                if let due = task.dueAt {
                    Text(task.overdue ? "Overdue · \(due.formatted(.dateTime.day().month()))" : "Due \(due.formatted(.dateTime.weekday(.abbreviated).day().month()))")
                        .font(.caption).foregroundStyle(task.overdue ? Palette.bad : .secondary)
                }
                Text(meta([task.business, task.withPerson.map { "with \($0)" }])).font(.caption).foregroundStyle(.tertiary).lineLimit(1)
            }
        }
        .padding(.vertical, 2)
    }
}
