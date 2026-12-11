import SwiftUI
import Charts

// MARK: Feed (GET /api/app/dashboard)

struct DashboardFeed: Codable {
    var greeting: String
    var date: String
    var brief: Brief?
    var vitals: Vitals
    var food: Food
    var water: Water
    var timeline: [Event]
    var focus: Focus
    var replies: Replies
    var team: Team
    var money: MoneySum
    var week: Week
    var quests: [Quest]
    var done: [Done]
    var businesses: [Business]
    var requests: Requests
    var drafts: Int

    struct Brief: Codable { var headline: String?; var focus: String?; var protect: [String]; var asOf: String?; var refreshing: Bool }
    struct Vitals: Codable { var recovery: Double?; var sleepHours: Double?; var strain: Double?; var scored: Bool }
    struct Food: Codable { var kcal: Int; var kcalTarget: Int; var protein: Int; var proteinTarget: Int }
    struct Water: Codable { var ml: Int; var targetMl: Int; var glassMl: Int }
    struct Event: Codable, Identifiable, Hashable { var id: String; var title: String; var start: Date; var end: Date; var lane: String; var kind: String; var sub: String? }
    struct Focus: Codable { var today: [FocusTask]; var week: Int; var long: Int }
    struct FocusTask: Codable, Identifiable, Hashable { var id: String; var title: String; var business: String?; var why: String }
    struct Replies: Codable { var count: Int; var top: [Item] }
    struct Item: Codable, Identifiable, Hashable { var id: String; var title: String; var who: String? }
    struct Team: Codable { var count: Int; var top: [TeamItem] }
    struct TeamItem: Codable, Identifiable, Hashable { var id: String; var title: String; var who: String?; var update: String? }
    struct MoneySum: Codable { var left: Double; var paidCount: Int; var dueCount: Int; var overdue: Int; var dueSoon: [Bill] }
    struct Bill: Codable, Identifiable, Hashable { var id: String; var name: String; var amount: Double; var due: String; var overdue: Bool }
    struct Week: Codable { var hasPlan: Bool; var lanes: [LaneHours] }
    struct LaneHours: Codable, Hashable { var lane: String; var planned: Double; var actual: Double; var target: Double? }
    struct Quest: Codable, Identifiable, Hashable { var id: String; var title: String; var progress: Double; var lane: String }
    struct Done: Codable, Hashable { var day: String; var mine: Int; var team: Int }
    struct Business: Codable, Hashable { var name: String; var overdue: Int; var today: Int; var week: Int; var team: Int; var replies: Int; var status: String? }
    struct Requests: Codable { var count: Int; var first: String? }
}

// MARK: View

/// The native Dashboard (12 Dec): Home as cards. One column folded, two when the Duo is open.
/// Every card leads to its tab; the quick taps (tick a task, a glass of water, pay a bill) happen right here.
struct DashboardView: View {
    @EnvironmentObject var app: AppModel
    @StateObject private var model = FeedModel<DashboardFeed>(path: "api/app/dashboard", key: "dashboard")

    var body: some View {
        NavigationStack {
            GeometryReader { g in
                ScrollView {
                    if let f = model.feed {
                        content(f, wide: g.size.width >= 640)
                            .padding(.horizontal, 16)
                            .padding(.bottom, 24)
                    } else if model.loading {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
                    } else if model.failed {
                        Text("Couldn't load your dashboard. Pull down to try again.").foregroundStyle(.secondary).padding(.top, 80)
                    }
                }
                .refreshable { await model.load() }
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .navigationTitle(model.feed?.greeting ?? "Dashboard")
            .navigationBarTitleDisplayMode(.large)
            .overlay(alignment: .bottom) { Toast(text: model.toast).animation(.spring, value: model.toast) }
        }
        .task { await model.load() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in Task { await model.load() } }
        // Same rhythm as the web screens: fresh every 3.5 minutes while it's open.
        .onReceive(Timer.publish(every: 210, on: .main, in: .common).autoconnect()) { _ in Task { await model.load() } }
    }

    @ViewBuilder private func content(_ f: DashboardFeed, wide: Bool) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(f.date).font(.subheadline).foregroundStyle(.secondary)
            briefCard(f)
            if wide {
                // Unfolded: two columns, the day on the left, the rest of life on the right.
                HStack(alignment: .top, spacing: 14) {
                    VStack(spacing: 14) { dayCard(f); plateCard(f); peopleCard(f); businessCard(f) }
                    VStack(spacing: 14) { bodyCard(f); moneyCard(f); weekCard(f); doneCard(f); questCard(f) }
                }
            } else {
                plateCard(f)
                dayCard(f)
                bodyCard(f)
                peopleCard(f)
                moneyCard(f)
                weekCard(f)
                doneCard(f)
                questCard(f)
                businessCard(f)
            }
        }
    }

    // MARK: Cards

    @ViewBuilder private func briefCard(_ f: DashboardFeed) -> some View {
        Card(icon: "sparkles", title: "Martha's brief", trailing: f.brief?.refreshing == true ? "updating…" : nil) {
            if let b = f.brief {
                if let h = b.headline { Text(h).font(.headline) }
                if let fo = b.focus { Text(fo).font(.callout).foregroundStyle(.secondary) }
                if !b.protect.isEmpty {
                    FlowChips(items: b.protect)
                }
            } else {
                Text("No brief yet today.").foregroundStyle(.secondary)
            }
            AskRow(placeholder: "Ask Martha anything", lead: "")
                .padding(10)
                .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
        }
    }

    @ViewBuilder private func dayCard(_ f: DashboardFeed) -> some View {
        let now = Date()
        let items = f.timeline.filter { $0.end > now.addingTimeInterval(-30 * 60) }
        Card(icon: "calendar", title: "Today", trailing: "\(f.timeline.count) on the calendar", tap: { app.page = .init(path: "/calendar") }) {
            if items.isEmpty {
                Text(f.timeline.isEmpty ? "Nothing on the calendar." : "Nothing more today.").foregroundStyle(.secondary)
            }
            ForEach(items.prefix(7)) { e in
                let live = e.start <= now && e.end > now
                HStack(spacing: 10) {
                    RoundedRectangle(cornerRadius: 2).fill(Lane.color(e.lane)).frame(width: 4, height: 34)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(e.title).font(.subheadline.weight(live ? .semibold : .regular)).lineLimit(1)
                        Text("\(Fmt.time(e.start)) – \(Fmt.time(e.end))\(e.sub.map { " · \($0)" } ?? "")").font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Spacer()
                    if live { Text("Now").font(.caption.weight(.semibold)).foregroundStyle(Palette.good) }
                }
            }
        }
    }

    @ViewBuilder private func plateCard(_ f: DashboardFeed) -> some View {
        Card(icon: "checklist", title: "On your plate today", trailing: "\(f.focus.week) this week · \(f.focus.long) long run", tap: { app.tab = .work }) {
            if f.focus.today.isEmpty { Text("Nothing pressing for today.").foregroundStyle(.secondary) }
            ForEach(f.focus.today) { t in
                HStack(alignment: .top, spacing: 10) {
                    Button {
                        model.run("Closed.") { _ = try await AppAPI.act(.init(kind: "task", id: t.id, action: "done")) }
                    } label: {
                        Image(systemName: "circle").font(.system(size: 20)).foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Mark \(t.title) done")
                    VStack(alignment: .leading, spacing: 2) {
                        Text(t.title).font(.subheadline).lineLimit(2)
                        Text([t.business, t.why].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
                .onTapGesture { app.openMartha(.init(prompt: "Help me close this task: \(t.title)", send: false, taskId: t.id, taskTitle: t.title)) }
            }
        }
    }

    @ViewBuilder private func bodyCard(_ f: DashboardFeed) -> some View {
        let v = f.vitals
        Card(icon: "heart.fill", title: "Body", trailing: v.scored ? nil : "Whoop not scored yet", tap: { app.tab = .health }) {
            HStack(spacing: 0) {
                stat("Recovery", v.recovery.map { "\(Int($0))%" }, Palette.recovery(v.recovery))
                stat("Sleep", v.sleepHours.map { String(format: "%.1fh", $0) }, .purple)
                stat("Strain", v.strain.map { String(format: "%.1f", $0) }, .blue)
            }
            Meter(title: "Calories", value: "\(f.food.kcal) / \(f.food.kcalTarget)", fraction: Double(f.food.kcal) / Double(max(1, f.food.kcalTarget)), color: .orange)
            Meter(title: "Protein", value: "\(f.food.protein) / \(f.food.proteinTarget) g", fraction: Double(f.food.protein) / Double(max(1, f.food.proteinTarget)), color: .pink)
            HStack(alignment: .bottom, spacing: 10) {
                Meter(title: "Water", value: "\(Fmt.litres(Double(f.water.ml))) / \(Fmt.litres(Double(f.water.targetMl))) L", fraction: Double(f.water.ml) / Double(max(1, f.water.targetMl)), color: Palette.water)
                Button {
                    model.run("A glass logged.") { try await AppAPI.water(add: f.water.glassMl) }
                } label: {
                    Image(systemName: "plus").font(.subheadline.weight(.semibold)).frame(width: 30, height: 26)
                }
                .buttonStyle(.borderedProminent)
                .tint(Palette.water)
                .accessibilityLabel("Log a glass of water")
            }
        }
    }

    @ViewBuilder private func peopleCard(_ f: DashboardFeed) -> some View {
        Card(icon: "person.2", title: "Waiting", tap: { app.tab = .work }) {
            row("Replies you owe", "\(f.replies.count)", f.replies.count > 0 ? Palette.warn : .secondary)
            ForEach(f.replies.top) { r in
                Text("\(r.who.map { "\($0): " } ?? "")\(r.title)").font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Divider()
            row("With the team", "\(f.team.count)", .secondary)
            ForEach(f.team.top) { t in
                VStack(alignment: .leading, spacing: 1) {
                    Text("\(t.who.map { "\($0): " } ?? "")\(t.title)").font(.caption).lineLimit(1)
                    if let u = t.update { Text(u).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
                }
            }
            if f.requests.count > 0 || f.drafts > 0 { Divider() }
            if f.requests.count > 0 {
                Button { app.tab = .life } label: {
                    row("From Aishu", "\(f.requests.count) open", Lane.color("family"))
                }.buttonStyle(.plain)
            }
            if f.drafts > 0 {
                // Drafts are approved on Haven's Home page.
                Button { app.page = .init(path: "/") } label: {
                    row("Drafts ready to send", "\(f.drafts)", .accentColor)
                }.buttonStyle(.plain)
            }
        }
    }

    @ViewBuilder private func moneyCard(_ f: DashboardFeed) -> some View {
        let m = f.money
        Card(icon: "indianrupeesign.circle", title: "Money this month", tap: { app.tab = .money }) {
            HStack {
                VStack(alignment: .leading) {
                    Text(Money.inr(m.left, short: true)).font(.title2.weight(.semibold).monospacedDigit())
                    Text("left this month").font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if m.overdue > 0 { Text("\(m.overdue) due now").font(.caption.weight(.semibold)).foregroundStyle(Palette.bad) }
            }
            if m.dueCount > 0 {
                Meter(title: "Fixed costs paid", value: "\(m.paidCount)/\(m.dueCount)", fraction: Double(m.paidCount) / Double(m.dueCount), color: Palette.good)
            }
            ForEach(m.dueSoon) { b in
                HStack {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(b.name).font(.subheadline).lineLimit(1)
                        Text(b.overdue ? "Due \(b.due), overdue" : "Due \(b.due)").font(.caption).foregroundStyle(b.overdue ? Palette.bad : .secondary)
                    }
                    Spacer()
                    Text(Money.inr(b.amount, short: true)).font(.subheadline.monospacedDigit())
                    Button("Paid") { model.run("Marked paid.") { try await AppAPI.bill(paid: b.id) } }
                        .buttonStyle(.bordered).controlSize(.small)
                }
            }
        }
    }

    @ViewBuilder private func weekCard(_ f: DashboardFeed) -> some View {
        Card(icon: "chart.bar.xaxis", title: "This week", trailing: f.week.hasPlan ? "done of planned hours" : "no plan yet", tap: { app.page = .init(path: "/tasks?cal=week") }) {
            ForEach(f.week.lanes.filter { $0.planned > 0 || $0.actual > 0 || ($0.target ?? 0) > 0 }, id: \.lane) { l in
                let goal = max(l.planned, l.target ?? 0)
                Meter(title: l.lane.capitalized, value: goal > 0 ? "\(Int(l.actual.rounded()))h of \(Int(goal.rounded()))h" : "\(Int(l.actual.rounded()))h", fraction: goal > 0 ? l.actual / goal : 0, color: Lane.color(l.lane))
            }
            if !f.week.hasPlan {
                Button("Ask Martha to plan my week") { app.openMartha(.init(prompt: "Plan my week: block time for my goals, fitness and family around my meetings.", send: true)) }
                    .font(.subheadline)
            }
        }
    }

    @ViewBuilder private func doneCard(_ f: DashboardFeed) -> some View {
        let mine = f.done.reduce(0) { $0 + $1.mine }, team = f.done.reduce(0) { $0 + $1.team }
        Card(icon: "checkmark.seal", title: "Closed, last 14 days", trailing: "you \(mine) · team \(team)") {
            Chart {
                ForEach(f.done, id: \.day) { d in
                    BarMark(x: .value("Day", String(d.day.suffix(2))), y: .value("Tasks", d.mine)).foregroundStyle(by: .value("Who", "You"))
                    BarMark(x: .value("Day", String(d.day.suffix(2))), y: .value("Tasks", d.team)).foregroundStyle(by: .value("Who", "Team"))
                }
            }
            .chartForegroundStyleScale(["You": Color.accentColor, "Team": Lane.color("team").opacity(0.55)])
            .chartLegend(.hidden)
            .chartXAxis(.hidden)
            .frame(height: 90)
        }
    }

    @ViewBuilder private func questCard(_ f: DashboardFeed) -> some View {
        if !f.quests.isEmpty {
            Card(icon: "flag", title: "Quests", tap: { app.page = .init(path: "/goals") }) {
                ForEach(f.quests) { q in
                    Meter(title: q.title, value: "\(Int(q.progress))%", fraction: q.progress / 100, color: Lane.color(q.lane))
                }
            }
        }
    }

    @ViewBuilder private func businessCard(_ f: DashboardFeed) -> some View {
        if !f.businesses.isEmpty {
            Card(icon: "building.2", title: "Businesses", tap: { app.tab = .work }) {
                ForEach(f.businesses, id: \.name) { b in
                    HStack(spacing: 8) {
                        Circle().fill(b.status == "red" ? Palette.bad : b.status == "amber" ? Palette.warn : Palette.good).frame(width: 8, height: 8)
                        Text(b.name).font(.subheadline).lineLimit(1)
                        Spacer()
                        if b.overdue > 0 { tag("\(b.overdue) late", Palette.bad) }
                        if b.today > 0 { tag("\(b.today) today", .accentColor) }
                        if b.replies > 0 { tag("\(b.replies) replies", Palette.warn) }
                        tag("\(b.team) team", .secondary)
                    }
                }
            }
        }
    }

    // MARK: Bits

    private func stat(_ title: String, _ value: String?, _ color: Color) -> some View {
        VStack(spacing: 3) {
            Text(value ?? "–").font(.title3.weight(.semibold).monospacedDigit()).foregroundStyle(value == nil ? Color.secondary : color)
            Text(title).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }

    private func row(_ title: String, _ value: String, _ color: Color) -> some View {
        HStack {
            Text(title).font(.subheadline)
            Spacer()
            Text(value).font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(color)
        }
    }

    private func tag(_ text: String, _ color: Color) -> some View {
        Text(text).font(.caption2.monospacedDigit()).foregroundStyle(color)
    }
}

/// A rounded card with a small header; tapping the header goes to the card's tab or page.
struct Card<Content: View>: View {
    let icon: String
    let title: String
    var trailing: String? = nil
    var tap: (() -> Void)? = nil
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button { tap?() } label: {
                HStack(spacing: 6) {
                    Image(systemName: icon).foregroundStyle(.secondary)
                    Text(title).font(.subheadline.weight(.semibold))
                    Spacer()
                    if let trailing { Text(trailing).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                    if tap != nil { Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary) }
                }
            }
            .buttonStyle(.plain)
            .disabled(tap == nil)
            content
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }
}

/// Small wrapped chips ("protect" items in the brief).
struct FlowChips: View {
    let items: [String]
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 6) { chips }
            VStack(alignment: .leading, spacing: 6) { chips }
        }
    }
    @ViewBuilder private var chips: some View {
        ForEach(items, id: \.self) { s in
            Label(s, systemImage: "shield").font(.caption).lineLimit(1)
                .padding(.horizontal, 8).padding(.vertical, 4)
                .background(Lane.color("fitness").opacity(0.15), in: Capsule())
        }
    }
}
