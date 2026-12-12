import SwiftUI

// MARK: Feed (GET /api/app/dashboard)

struct DashboardFeed: Codable {
    var greeting: String
    var date: String
    var brief: Brief?
    var vitals: Vitals
    var days: [VitalDay]?
    var food: Food
    var water: Water
    var timeline: [Event]
    var focus: Focus
    var waiting: Waiting?
    var replies: Replies
    var team: Team
    var money: MoneySum
    var week: Week
    var quests: [Quest]
    var done: [Done]
    var businesses: [Business]
    var requests: Requests
    var suggestions: Suggestions?
    var drafts: Int

    struct Brief: Codable { var headline: String?; var focus: String?; var protect: [String]; var asOf: String?; var refreshing: Bool }
    struct Vitals: Codable { var recovery: Double?; var sleepHours: Double?; var sleepPerf: Double?; var strain: Double?; var hrv: Double?; var restingHr: Double?; var scored: Bool; var lastRecovery: Double? }
    struct Food: Codable { var kcal: Int; var kcalTarget: Int; var protein: Int; var proteinTarget: Int }
    struct Water: Codable { var ml: Int; var targetMl: Int; var glassMl: Int }
    struct Event: Codable, Identifiable, Hashable { var id: String; var title: String; var start: Date; var end: Date; var lane: String; var kind: String; var sub: String?; var movable: Bool? }
    struct Focus: Codable { var today: [FocusTask]; var week: Int; var long: Int; var weekTop: [FocusTask]?; var longTop: [FocusTask]? }
    struct FocusTask: Codable, Identifiable, Hashable { var id: String; var title: String; var business: String?; var why: String }
    struct Waiting: Codable { var count: Int; var top: [WaitItem] }
    struct WaitItem: Codable, Identifiable, Hashable { var id: String; var kind: String; var title: String; var since: Date? }
    struct Replies: Codable { var count: Int; var top: [Item] }
    struct Item: Codable, Identifiable, Hashable { var id: String; var title: String; var who: String? }
    struct Team: Codable { var count: Int; var top: [TeamItem] }
    struct TeamItem: Codable, Identifiable, Hashable { var id: String; var title: String; var who: String?; var update: String? }
    struct MoneySum: Codable {
        var left: Double; var received: Double?; var out: Double?; var fixedPaid: Double?; var fixedDue: Double?
        var byCategory: [Category]?
        var paidCount: Int; var dueCount: Int; var overdue: Int; var dueSoon: [Bill]
    }
    struct Category: Codable, Hashable { var name: String; var amount: Double }
    struct Bill: Codable, Identifiable, Hashable { var id: String; var name: String; var amount: Double; var due: String; var overdue: Bool }
    struct Week: Codable { var hasPlan: Bool; var lanes: [LaneHours] }
    struct LaneHours: Codable, Hashable { var lane: String; var planned: Double; var actual: Double; var target: Double? }
    struct Quest: Codable, Identifiable, Hashable { var id: String; var title: String; var progress: Double; var lane: String }
    struct Done: Codable, Hashable { var day: String; var mine: Int; var team: Int }
    struct Business: Codable, Hashable { var name: String; var overdue: Int; var today: Int; var week: Int; var long: Int?; var team: Int; var replies: Int; var done7: Int?; var status: String? }
    struct Requests: Codable { var count: Int; var first: String? }
    struct Suggestions: Codable { var count: Int; var first: String? }

    var todayYMD: String { days?.last?.day ?? "" }
}

// MARK: Screen

/// The Dashboard, drawn like Haven's web Home (12 Dec, Nitya): the phone layout on an iPhone
/// (rings card, Martha's two lines, up next, waiting on you, swipe tiles), and the big-screen
/// command centre on the iPad, the unfolded Duo and the Mac.
struct DashboardView: View {
    @EnvironmentObject var app: AppModel
    @StateObject private var model = FeedModel<DashboardFeed>(path: "api/app/dashboard", key: "dashboard")

    var body: some View {
        GeometryReader { g in
            ScrollView {
                Group {
                    if let f = model.feed {
                        if g.size.width >= HV.z(640) {
                            BigHome(f: f, model: model, width: g.size.width)
                        } else {
                            PhoneHome(f: f, model: model)
                        }
                    } else if model.loading {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, HV.z(120))
                    } else if model.failed {
                        Text("Couldn't load your dashboard. Pull down to try again.").font(HV.text(14)).foregroundStyle(HV.muted).padding(.top, HV.z(120))
                    }
                }
                .padding(.horizontal, g.size.width >= HV.z(640) ? HV.z(28) : HV.z(16))
                .padding(.top, HV.z(12))
                .padding(.bottom, HV.z(28))
                .frame(maxWidth: .infinity)
            }
            .refreshable { await model.load() }
        }
        .hvPage()
        .overlay(alignment: .bottom) { Toast(text: model.toast).animation(.spring, value: model.toast) }
        .task { await model.load() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in Task { await model.load() } }
        // Same rhythm as the web screens: fresh every 3.5 minutes while it's open.
        .onReceive(Timer.publish(every: 210, on: .main, in: .common).autoconnect()) { _ in Task { await model.load() } }
    }
}

// MARK: Shared bits

enum Since {
    /// "9 h", "2 days" (the web's since()).
    static func text(_ d: Date?) -> String {
        guard let d else { return "" }
        let h = Int(Date().timeIntervalSince(d) / 3600)
        if h < 1 { return "now" }
        if h < 48 { return "\(h) h" }
        return "\(h / 24) days"
    }
    static func old(_ d: Date?) -> Bool { d.map { Date().timeIntervalSince($0) > 2 * 86_400 } ?? false }
}

/// The web `.btn-quiet` pill ("What now?").
struct QuietButton: View {
    let title: String
    var icon: String? = nil
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: HV.z(5)) {
                if let icon { Image(systemName: icon).font(.system(size: HV.z(11))) }
                Text(title).font(HV.text(13))
            }
            .foregroundStyle(HV.ink)
            .padding(.horizontal, HV.z(11)).frame(height: HV.z(30))
            .background(HV.raised, in: Capsule())
            .overlay(Capsule().stroke(HV.line, lineWidth: HV.z(1)))
        }
        .buttonStyle(.plain)
    }
}

/// Recovery, sleep and strain: the three rings with their figures beside them.
struct VitalsRingsRow: View {
    let v: DashboardFeed.Vitals
    var size: CGFloat = HV.z(96)

    var body: some View {
        let band = HV.recoveryBand(v.recovery)
        HStack(spacing: HV.z(16)) {
            NestedRings(rings: [
                .init(value: v.recovery, max: 100, color: v.recovery == nil ? HV.faint : band.color, label: "Recovery"),
                .init(value: v.sleepPerf, max: 100, color: HV.sleep, label: "Sleep"),
                .init(value: v.strain, max: 21, color: HV.strain, label: "Strain"),
            ], size: size, stroke: size / 9.6)
            VStack(alignment: .leading, spacing: HV.z(7)) {
                figure("Recovery", band.color) {
                    if let r = v.recovery {
                        Text("\(Int(r))%").font(HV.big(17))
                    } else if let y = v.lastRecovery {
                        Text("pending · yday \(Int(y))%").font(HV.text(12)).foregroundStyle(HV.muted)
                    } else { Text("—").font(HV.big(17)) }
                }
                figure("Sleep", HV.sleep) {
                    HStack(alignment: .firstTextBaseline, spacing: HV.z(4)) {
                        Text(v.sleepHours.map { String(format: "%.1fh", $0) } ?? "—").font(HV.big(17))
                        if let p = v.sleepPerf { Text("\(Int(p))%").font(HV.text(12)).foregroundStyle(HV.muted) }
                    }
                }
                figure("Strain", HV.strain) {
                    HStack(alignment: .firstTextBaseline, spacing: HV.z(4)) {
                        Text(v.strain.map { String(format: "%.1f", $0) } ?? "—").font(HV.big(17))
                        if v.strain != nil { Text(HV.strainWord(v.strain)).font(HV.text(12)).foregroundStyle(HV.muted) }
                    }
                }
                (Text(v.recovery != nil ? band.word : "Not scored yet").foregroundColor(v.recovery != nil ? band.color : HV.muted)
                 + Text(v.sleepPerf.map { " · sleep \(HV.sleepBand($0).word.lowercased())" } ?? "").foregroundColor(HV.muted))
                    .font(HV.text(11)).lineLimit(1)
            }
        }
    }

    private func figure<V: View>(_ name: String, _ color: Color, @ViewBuilder value: () -> V) -> some View {
        HStack(alignment: .firstTextBaseline) {
            HStack(spacing: HV.z(6)) { Dot(color: color); Text(name).font(HV.text(14)).foregroundStyle(HV.muted) }
            Spacer(minLength: HV.z(6))
            value()
        }
    }
}

/// One event row: time, lane bar, title (the web's "Up next").
struct UpNextRow: View {
    let e: DashboardFeed.Event
    var body: some View {
        let live = e.start <= Date()
        HStack(spacing: HV.z(10)) {
            Text(live ? "Now" : Fmt.time(e.start)).font(HV.text(12, live ? .semibold : .regular).monospacedDigit())
                .foregroundStyle(live ? HV.ink : HV.muted).frame(width: HV.z(60), alignment: .leading)
            RoundedRectangle(cornerRadius: HV.z(2)).fill(Lane.color(e.lane)).frame(width: HV.z(3), height: HV.z(16))
            Text(e.title).font(HV.text(14)).foregroundStyle(e.kind == "block" ? HV.muted : HV.ink).lineLimit(1)
            Spacer(minLength: HV.z(0))
        }
        .padding(.vertical, HV.z(6))
    }
}

// MARK: iPhone

/// The phone landing, like the web's MobileHome: one glance, not a scroll.
private struct PhoneHome: View {
    let f: DashboardFeed
    @ObservedObject var model: FeedModel<DashboardFeed>
    @EnvironmentObject var app: AppModel
    @State private var briefOpen = false

    var body: some View {
        VStack(alignment: .leading, spacing: HV.z(12)) {
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: HV.z(2)) {
                    Text(f.greeting).font(HV.text(20, .semibold)).foregroundStyle(HV.ink).lineLimit(1)
                    Text(f.date).font(HV.text(12)).foregroundStyle(HV.muted)
                }
                Spacer()
                QuietButton(title: "What now?", icon: "sparkle") { app.openMartha(.init(prompt: "What should I focus on right now?", send: true)) }
            }

            Button { app.tab = .health } label: {
                HStack(spacing: HV.z(8)) {
                    VitalsRingsRow(v: f.vitals)
                    Image(systemName: "chevron.right").font(.system(size: HV.z(13), weight: .semibold)).foregroundStyle(HV.faint)
                }
                .hvCard(padding: 14)
            }
            .buttonStyle(.plain)

            briefCard

            upNext
            waitingCard

            if f.drafts > 0 {
                Button { app.openMartha(.init(prompt: "Show me the drafts that are ready to send.", send: true)) } label: {
                    HStack { HvLabel("Ready to send · \(f.drafts)"); Spacer(); Text("Review").font(HV.text(12)).foregroundStyle(HV.muted) }
                        .hvCard()
                }.buttonStyle(.plain)
            }

            tiles
        }
    }

    private var briefCard: some View {
        let b = f.brief
        let more = b?.focus != nil || !(b?.protect.isEmpty ?? true)
        return Button { withAnimation(.snappy) { briefOpen.toggle() } } label: {
            VStack(alignment: .leading, spacing: HV.z(8)) {
                HStack(alignment: .top, spacing: HV.z(8)) {
                    Image(systemName: "sparkle").font(.system(size: HV.z(13))).foregroundStyle(HV.muted).padding(.top, HV.z(3))
                    Text(b?.headline ?? "Martha's brief lands at 7:45 AM.")
                        .font(HV.text(15)).foregroundStyle(b?.headline == nil ? HV.muted : HV.ink)
                        .lineLimit(briefOpen ? nil : 2).multilineTextAlignment(.leading)
                    Spacer(minLength: HV.z(0))
                    if more && !briefOpen { Text("More").font(HV.text(11)).foregroundStyle(HV.muted).padding(.top, HV.z(3)) }
                }
                if briefOpen, let b {
                    VStack(alignment: .leading, spacing: HV.z(4)) {
                        if let fo = b.focus { (Text("Focus: ").foregroundColor(HV.ink) + Text(fo).foregroundColor(HV.muted)).font(HV.text(14)) }
                        if !b.protect.isEmpty { (Text("Protected: ").foregroundColor(HV.ink) + Text(b.protect.joined(separator: " · ")).foregroundColor(HV.muted)).font(HV.text(14)) }
                    }
                    .padding(.leading, HV.z(21))
                }
            }
            .hvCard()
        }
        .buttonStyle(.plain)
    }

    private var upNext: some View {
        let now = Date()
        let next = Array(f.timeline.filter { $0.end > now }.prefix(3))
        return VStack(alignment: .leading, spacing: HV.z(4)) {
            HvHeader(title: "Up next", link: "Calendar") { app.showCalendar = true }
            if next.isEmpty {
                Text("Nothing else today.").font(HV.text(14)).foregroundStyle(HV.muted).padding(.vertical, HV.z(4))
            }
            ForEach(next) { e in UpNextRow(e: e) }
        }
        .hvCard()
    }

    private var waitingCard: some View {
        let items = f.waiting?.top ?? f.replies.top.map { .init(id: $0.id, kind: "reply", title: $0.title, since: nil) }
        let count = f.waiting?.count ?? f.replies.count
        return VStack(alignment: .leading, spacing: HV.z(4)) {
            HvHeader(title: "Waiting on you · \(count)", link: "All") { app.tab = .work }
            if items.isEmpty {
                Text("Nobody is waiting on you.").font(HV.text(14)).foregroundStyle(HV.muted).padding(.vertical, HV.z(4))
            }
            ForEach(items.prefix(3)) { w in
                Button { app.tab = .work } label: {
                    HStack(spacing: HV.z(10)) {
                        Image(systemName: w.kind == "reply" ? "tray" : "checkmark").font(.system(size: HV.z(13))).foregroundStyle(HV.muted).frame(width: HV.z(16))
                        Text(w.title).font(HV.text(14)).foregroundStyle(HV.ink).lineLimit(1)
                        Spacer(minLength: HV.z(6))
                        Text(Since.text(w.since)).font(HV.text(11).monospacedDigit()).foregroundStyle(Since.old(w.since) ? HV.warn : HV.muted)
                    }
                    .padding(.vertical, HV.z(6))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .hvCard()
    }

    private struct Tile: Identifiable {
        var id: String { label }
        var label: String; var value: String; var sub: String?; var subColor: Color = HV.muted
        var bar: (Double, Color)? = nil
        var tap: () -> Void
    }

    private var tiles: some View {
        let m = f.money
        let planned = f.week.lanes.reduce(0) { $0 + $1.planned }, actual = f.week.lanes.reduce(0) { $0 + $1.actual }
        var list: [Tile] = [
            Tile(label: "Water", value: "\(Fmt.litres(Double(f.water.ml))) L", sub: "of \(Fmt.litres(Double(f.water.targetMl))) L",
                 bar: (Double(f.water.ml) / Double(max(1, f.water.targetMl)), HV.strain), tap: { app.tab = .health }),
            Tile(label: "Fixed costs", value: m.dueCount > 0 ? "\(m.paidCount)/\(m.dueCount) paid" : "—",
                 sub: m.overdue > 0 ? "\(m.overdue) due now" : m.dueCount > 0 ? "\(Money.inr(m.left, short: true)) left this month" : "Add on Money",
                 subColor: m.overdue > 0 ? HV.warn : HV.muted,
                 bar: m.dueCount > 0 ? (Double(m.paidCount) / Double(m.dueCount), HV.good) : nil, tap: { app.tab = .money }),
            Tile(label: "This week", value: f.week.hasPlan ? "\(Int(actual.rounded()))h" : "No plan",
                 sub: f.week.hasPlan ? "of \(Int(planned.rounded()))h planned" : "Ask Martha to draft",
                 bar: f.week.hasPlan && planned > 0 ? (actual / planned, HV.goal) : nil, tap: { app.open(path: "/tasks?cal=week") }),
            Tile(label: "Quests", value: f.quests.isEmpty ? "None yet" : "\(f.quests.count) active", sub: f.quests.first?.title ?? "Set with Martha",
                 tap: { app.openMartha(.init(prompt: "How are my quests going?", send: true)) }),
            Tile(label: "Hand off", value: (f.suggestions?.count ?? 0) > 0 ? "\(f.suggestions!.count) ideas" : "—", sub: f.suggestions?.first ?? "Martha is learning",
                 tap: { app.tab = .work }),
        ]
        if f.requests.count > 0 {
            list.append(Tile(label: "From Aishu", value: "\(f.requests.count) open", sub: f.requests.first, tap: { app.tab = .life }))
        }
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: HV.z(8)) {
                ForEach(list) { t in
                    Button(action: t.tap) {
                        VStack(alignment: .leading, spacing: HV.z(5)) {
                            HvLabel(t.label)
                            Text(t.value).font(HV.big(18)).foregroundStyle(HV.ink).lineLimit(1)
                            if let b = t.bar { HvBar(fraction: b.0, color: b.1) }
                            if let s = t.sub { Text(s).font(HV.text(11)).foregroundStyle(t.subColor).lineLimit(1) }
                        }
                        .frame(width: HV.z(140), alignment: .leading)
                        .hvCard(padding: 12)
                        .frame(width: HV.z(140))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, HV.z(16))
        }
        .padding(.horizontal, -16)
    }
}

// MARK: iPad, unfolded Duo and Mac

/// The big-screen command centre, like the web's desktop Home: a strip of six stats, then
/// Martha, the day's timeline and ranked work across the top; body, replies, businesses,
/// the team and money below.
private struct BigHome: View {
    let f: DashboardFeed
    @ObservedObject var model: FeedModel<DashboardFeed>
    let width: CGFloat
    @EnvironmentObject var app: AppModel
    @State private var horizon = 0

    private var three: Bool { width >= HV.z(1080) }

    var body: some View {
        VStack(alignment: .leading, spacing: HV.z(14)) {
            header
            stats
            if three {
                HStack(alignment: .top, spacing: HV.z(14)) {
                    VStack(spacing: HV.z(14)) { marthaCard; bodyCard }.frame(maxWidth: .infinity)
                    VStack(spacing: HV.z(14)) { todayCard; repliesCard; businessCard }.frame(maxWidth: .infinity)
                    VStack(spacing: HV.z(14)) { workCard; teamCard; moneyCard }.frame(maxWidth: .infinity)
                }
            } else {
                HStack(alignment: .top, spacing: HV.z(14)) {
                    VStack(spacing: HV.z(14)) { marthaCard; workCard; repliesCard; teamCard }.frame(maxWidth: .infinity)
                    VStack(spacing: HV.z(14)) { todayCard; bodyCard; moneyCard; businessCard }.frame(maxWidth: .infinity)
                }
            }
        }
        .frame(maxWidth: HV.z(1500))
    }

    // Header and quick buttons

    private var header: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: HV.z(3)) {
                Text(f.greeting).font(HV.text(26, .semibold)).foregroundStyle(HV.ink)
                Text("\(f.date) · \(Fmt.time(Date()))").font(HV.text(13)).foregroundStyle(HV.muted)
            }
            Spacer()
            HStack(spacing: HV.z(6)) {
                quick("Task", "plus") { app.openMartha(.init(prompt: "Add a task: ")) }
                quick("Expense", "arrow.up.right") { app.openMartha(.init(prompt: "I spent ")) }
                quick("Meal", "fork.knife") { app.openMartha(.init(prompt: "I ate ")) }
                quick("Workout", "flame") { app.showTraining = true }
                quick("Note", "note.text") { app.openMartha(.init(prompt: "Note: ")) }
                QuietButton(title: "What now?", icon: "sparkle") { app.openMartha(.init(prompt: "What should I focus on right now?", send: true)) }
            }
        }
    }

    private func quick(_ title: String, _ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: HV.z(4)) { Image(systemName: icon).font(.system(size: HV.z(10))); Text(title).font(HV.text(12)) }
                .foregroundStyle(HV.muted)
                .padding(.horizontal, HV.z(9)).frame(height: HV.z(28))
                .overlay(RoundedRectangle(cornerRadius: HV.z(7)).stroke(HV.line, lineWidth: HV.z(1)))
        }
        .buttonStyle(.plain)
    }

    // Six stats

    private var stats: some View {
        let now = Date()
        let current = f.timeline.first { $0.start <= now && $0.end > now && $0.kind != "block" }
        let upcoming = f.timeline.filter { $0.end > now && $0.kind != "block" }
        let next = upcoming.first { $0.start > now }
        let hours = upcoming.reduce(0.0) { $0 + $1.end.timeIntervalSince(max($1.start, now)) / 3600 }
        let band = HV.recoveryBand(f.vitals.recovery)
        let teamTop = Dictionary(grouping: f.team.top, by: { $0.who ?? "Team" }).max { $0.value.count < $1.value.count }
        return LazyVGrid(columns: [GridItem(.adaptive(minimum: HV.z(190)), spacing: HV.z(10))], spacing: HV.z(10)) {
            stat("clock", HV.accent, "Now", current?.title ?? next.map { "Free until \(Fmt.time($0.start))" } ?? "Free",
                 current.map { "until \(Fmt.time($0.end))\(next.map { " · then \($0.title)" } ?? "")" } ?? next?.title ?? "Nothing else today") { app.showCalendar = true }
            stat("calendar", HV.goal, "Meetings left today", "\(upcoming.count) · \(String(format: "%.1f", hours))h",
                 upcoming.last.map { "last ends \(Fmt.time($0.end))" } ?? "Clear") { app.showCalendar = true }
            stat("bolt.fill", HV.bad, "Must go out today", "\(f.focus.today.count) tasks", f.focus.today.first?.title ?? "Nothing pressing") { app.tab = .work }
            stat("tray", HV.warn, "Replies owed", "\(f.replies.count)", f.replies.top.first?.who.map { "Oldest: \($0)" } ?? "All clear") { app.tab = .work }
            stat("person.2", Lane.color("team"), "With the team", "\(f.team.count)", teamTop.map { "\($0.key) has \($0.value.count)" } ?? "Nothing handed off") { app.tab = .work }
            stat("heart", band.color, "Recovery", f.vitals.recovery.map { "\(Int($0))% · \(band.word)" } ?? "Not scored",
                 f.vitals.sleepHours.map { String(format: "%.1fh sleep", $0) } ?? "") { app.tab = .health }
        }
    }

    private func stat(_ icon: String, _ tint: Color, _ label: String, _ value: String, _ sub: String, tap: @escaping () -> Void) -> some View {
        Button(action: tap) {
            HStack(spacing: HV.z(10)) {
                Image(systemName: icon).font(.system(size: HV.z(13))).foregroundStyle(tint)
                    .frame(width: HV.z(30), height: HV.z(30)).background(tint.opacity(0.14), in: RoundedRectangle(cornerRadius: HV.z(8)))
                VStack(alignment: .leading, spacing: HV.z(1)) {
                    Text(label).font(HV.text(11)).foregroundStyle(HV.muted).lineLimit(1)
                    Text(value).font(HV.text(14, .semibold)).foregroundStyle(HV.ink).lineLimit(1)
                    Text(sub).font(HV.text(11)).foregroundStyle(HV.muted).lineLimit(1)
                }
                Spacer(minLength: HV.z(0))
            }
            .hvCard(padding: 10)
        }
        .buttonStyle(.plain)
    }

    // From Martha

    private var marthaCard: some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            HStack {
                Image(systemName: "sparkle").font(.system(size: HV.z(12))).foregroundStyle(HV.muted)
                Text("From Martha").font(HV.text(13, .medium)).foregroundStyle(HV.ink)
                Spacer()
                if f.brief?.refreshing == true { Text("updating…").font(HV.text(11)).foregroundStyle(HV.faint) }
            }
            if let b = f.brief {
                if let h = b.headline { Text(h).font(HV.text(15)).foregroundStyle(HV.ink) }
                if let fo = b.focus { (Text("Focus: ").fontWeight(.medium).foregroundColor(HV.ink) + Text(fo).foregroundColor(HV.muted)).font(HV.text(13)) }
                ForEach(b.protect, id: \.self) { p in
                    HStack(alignment: .top, spacing: HV.z(6)) {
                        Image(systemName: "lock").font(.system(size: HV.z(10))).foregroundStyle(HV.good).padding(.top, HV.z(3))
                        Text(p).font(HV.text(12)).foregroundStyle(HV.muted)
                    }
                }
            } else {
                Text("Martha's brief lands at 7:45 AM.").font(HV.text(14)).foregroundStyle(HV.muted)
            }
            AskRow(placeholder: "Ask Martha anything", lead: "")
                .padding(HV.z(10))
                .background(HV.surface, in: RoundedRectangle(cornerRadius: HV.z(8)))
        }
        .hvCard()
    }

    // Today: the day's hours

    private var todayCard: some View {
        VStack(alignment: .leading, spacing: HV.z(8)) {
            HvHeader(title: "Today", icon: "calendar", link: "Week") { app.open(path: "/tasks?cal=week") }
            DayGrid(events: f.timeline, open: { app.showCalendar = true }) { e, to in
                // Drag to move, as on the web grid (Nitya, 12 Dec).
                let end = to.addingTimeInterval(e.end.timeIntervalSince(e.start))
                Task { @MainActor in
                    do {
                        let r = try await AppAPI.move(kind: e.kind, id: e.id, start: to, end: end)
                        model.show(r.message)
                    } catch {
                        model.show("That didn't go through. Try again.")
                    }
                    await model.load()
                }
            }
        }
        .hvCard()
    }

    // Your work, ranked

    private var workCard: some View {
        let lists = [f.focus.today, f.focus.weekTop ?? [], f.focus.longTop ?? []]
        let counts = [f.focus.today.count, f.focus.week, f.focus.long]
        let names = ["Today", "This week", "Long run"]
        let colors = [HV.bad, HV.warn, HV.faint]
        return VStack(alignment: .leading, spacing: HV.z(10)) {
            HvHeader(title: "Your work, ranked", icon: "checkmark", link: "Tasks") { app.tab = .work }
            HStack(spacing: HV.z(2)) {
                ForEach(0..<3) { i in
                    Button { horizon = i } label: {
                        HStack(spacing: HV.z(5)) {
                            Dot(color: colors[i], size: HV.z(6))
                            Text(names[i]).font(HV.text(12, horizon == i ? .medium : .regular))
                            Text("\(counts[i])").font(HV.text(11)).foregroundStyle(HV.faint)
                        }
                        .foregroundStyle(horizon == i ? HV.ink : HV.muted)
                        .frame(maxWidth: .infinity).frame(height: HV.z(28))
                        .background(horizon == i ? HV.hover : .clear, in: RoundedRectangle(cornerRadius: HV.z(6)))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(HV.z(2))
            .background(HV.surface, in: RoundedRectangle(cornerRadius: HV.z(8)))
            let list = lists[horizon]
            if list.isEmpty {
                Text(horizon == 0 ? "Nothing has to go out today." : "Nothing here.").font(HV.text(13)).foregroundStyle(HV.muted).padding(.vertical, HV.z(6))
            }
            ForEach(list) { t in
                HStack(alignment: .top, spacing: HV.z(10)) {
                    Button {
                        model.run("Closed.") { _ = try await AppAPI.act(.init(kind: "task", id: t.id, action: "done")) }
                    } label: {
                        Circle().stroke(HV.faint, lineWidth: HV.z(1.5)).frame(width: HV.z(16), height: HV.z(16)).padding(.top, HV.z(1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Mark \(t.title) done")
                    VStack(alignment: .leading, spacing: HV.z(2)) {
                        Text(t.title).font(HV.text(14)).foregroundStyle(HV.ink).lineLimit(2)
                        Text([t.business, t.why].compactMap { $0 }.joined(separator: " · ")).font(HV.text(11)).foregroundStyle(HV.muted).lineLimit(1)
                    }
                    Spacer(minLength: HV.z(0))
                }
                .padding(.vertical, HV.z(3))
                .contentShape(Rectangle())
                .onTapGesture { app.openMartha(.init(prompt: "Help me close this task: \(t.title)", taskId: t.id, taskTitle: t.title)) }
            }
            Button { app.openMartha(.init(prompt: "Order my tasks around my calendar for today.", send: true)) } label: {
                Label("Order these around my calendar", systemImage: "sparkle").font(HV.text(11)).foregroundStyle(HV.muted)
            }
            .buttonStyle(.plain)
        }
        .hvCard()
    }

    // Body

    private var bodyCard: some View {
        let v = f.vitals
        let band = HV.recoveryBand(v.recovery)
        let days = f.days ?? []
        return VStack(alignment: .leading, spacing: HV.z(12)) {
            HvHeader(title: "Body", icon: "waveform.path.ecg", link: "Health") { app.tab = .health }
            HStack(alignment: .center, spacing: HV.z(14)) {
                Dial(value: v.recovery, color: band.color, size: HV.z(76), stroke: HV.z(7), unit: "%", caption: "recovery")
                VStack(alignment: .leading, spacing: HV.z(8)) {
                    VStack(alignment: .leading, spacing: HV.z(4)) {
                        HStack { Text("Sleep").font(HV.text(12)).foregroundStyle(HV.muted); Spacer(); Text(v.sleepHours.map { String(format: "%.1fh", $0) } ?? "—").font(HV.text(12)) }
                        HvBar(fraction: (v.sleepPerf ?? 0) / 100, color: HV.sleep)
                        Text(v.sleepPerf.map { "\(Int($0))% · \(HV.sleepBand($0).word)" } ?? "").font(HV.text(11)).foregroundStyle(HV.muted)
                    }
                    HStack(spacing: HV.z(8)) {
                        StrainGauge(value: v.strain, size: HV.z(34), stroke: HV.z(4), caption: false)
                        VStack(alignment: .leading, spacing: HV.z(0)) {
                            Text("Strain").font(HV.text(11)).foregroundStyle(HV.muted)
                            Text("\(HV.strainWord(v.strain)) · of 21").font(HV.text(12))
                        }
                    }
                }
            }
            if !days.isEmpty {
                HStack(alignment: .top, spacing: HV.z(16)) {
                    VStack(alignment: .leading, spacing: HV.z(4)) { HvLabel("Recovery · 7 days"); RecoveryBars(days: days, today: f.todayYMD, height: HV.z(28)) }
                    VStack(alignment: .leading, spacing: HV.z(4)) { HvLabel("Sleep vs need"); SleepBars(days: days, today: f.todayYMD, height: HV.z(28)) }
                }
                HStack {
                    Text("HRV ").font(HV.text(12)).foregroundStyle(HV.muted) + Text(v.hrv.map { "\(Int($0)) ms" } ?? "—").font(HV.text(12))
                    Spacer()
                    DeltaText(values: days.map(\.hrv), betterUp: true, unit: " ms")
                }
                Spark(values: days.map(\.hrv), color: HV.ink, height: HV.z(28))
            }
            Divider().overlay(HV.line)
            waterRow
            HStack { Image(systemName: "fork.knife").font(.system(size: HV.z(10))); Text("Calories").font(HV.text(12)); Spacer(); Text("\(f.food.kcal.formatted()) / \(f.food.kcalTarget.formatted()) kcal").font(HV.text(12).monospacedDigit()) }.foregroundStyle(HV.muted)
            HvBar(fraction: Double(f.food.kcal) / Double(max(1, f.food.kcalTarget)), color: HV.goal)
            HStack { Image(systemName: "drop").font(.system(size: HV.z(10))); Text("Protein").font(HV.text(12)); Spacer(); Text("\(f.food.protein) / \(f.food.proteinTarget) g").font(HV.text(12).monospacedDigit()) }.foregroundStyle(HV.muted)
            HvBar(fraction: Double(f.food.protein) / Double(max(1, f.food.proteinTarget)), color: HV.good)
        }
        .hvCard()
    }

    private var waterRow: some View {
        let glasses = f.water.ml / max(1, f.water.glassMl)
        let goal = Int((Double(f.water.targetMl) / Double(max(1, f.water.glassMl))).rounded(.up))
        return VStack(alignment: .leading, spacing: HV.z(6)) {
            HStack { Text("Water").font(HV.text(12)).foregroundStyle(HV.muted); Spacer(); Text("\(Fmt.litres(Double(f.water.ml))) / \(Fmt.litres(Double(f.water.targetMl))) L").font(HV.text(12).monospacedDigit()) }
            HStack(spacing: HV.z(4)) {
                ForEach(0..<max(goal, glasses), id: \.self) { i in
                    Image(systemName: i < glasses ? "cup.and.saucer.fill" : "cup.and.saucer").font(.system(size: HV.z(13)))
                        .foregroundStyle(i < glasses ? HV.strain : HV.faint)
                }
                Spacer()
                Button("+glass") { model.run("A glass logged.") { try await AppAPI.water(add: f.water.glassMl) } }
                    .font(HV.text(11)).buttonStyle(.bordered).controlSize(.mini)
            }
        }
    }

    // Replies owed

    private var repliesCard: some View {
        VStack(alignment: .leading, spacing: HV.z(6)) {
            HvHeader(title: "Replies owed · \(f.replies.count)", icon: "tray", link: "Inbox") { app.tab = .work }
            if f.replies.top.isEmpty { Text("All answered.").font(HV.text(13)).foregroundStyle(HV.muted) }
            ForEach(f.replies.top) { r in
                VStack(alignment: .leading, spacing: HV.z(2)) {
                    Text(r.title).font(HV.text(13)).foregroundStyle(HV.ink).lineLimit(1)
                    if let w = r.who { Text(w).font(HV.text(11)).foregroundStyle(HV.muted) }
                }
                .padding(.vertical, HV.z(4))
                .contentShape(Rectangle())
                .onTapGesture { app.tab = .work }
            }
        }
        .hvCard()
    }

    // Businesses

    private var businessCard: some View {
        VStack(alignment: .leading, spacing: HV.z(12)) {
            HvHeader(title: "Businesses", icon: "building.2")
            ForEach(f.businesses, id: \.name) { b in
                let total = Double(b.overdue + b.today + b.week + (b.long ?? 0) + b.team)
                VStack(alignment: .leading, spacing: HV.z(5)) {
                    HStack {
                        Text(b.name).font(HV.text(13)).foregroundStyle(HV.ink)
                        Spacer()
                        let needs = b.overdue > 0 || b.replies > 0
                        Text(needs ? "Needs you" : "Watch").font(HV.text(11)).foregroundStyle(needs ? HV.bad : HV.warn)
                        Text("· \(b.done7 ?? 0) done this week").font(HV.text(11)).foregroundStyle(HV.muted)
                    }
                    if total > 0 {
                        GeometryReader { g in
                            HStack(spacing: HV.z(2)) {
                                seg(b.overdue, total, HV.bad, g.size.width)
                                seg(b.today, total, HV.warn, g.size.width)
                                seg(b.week, total, HV.goal, g.size.width)
                                seg(b.team, total, Lane.color("team"), g.size.width)
                                seg(b.long ?? 0, total, HV.faint, g.size.width)
                            }
                        }
                        .frame(height: HV.z(5))
                        Text([b.overdue > 0 ? "\(b.overdue) overdue" : nil, b.today > 0 ? "\(b.today) today" : nil, b.replies > 0 ? "\(b.replies) replies" : nil,
                              b.week > 0 ? "\(b.week) this week" : nil, b.team > 0 ? "\(b.team) with team" : nil].compactMap { $0 }.joined(separator: " · "))
                            .font(HV.text(11)).foregroundStyle(HV.muted)
                    } else {
                        Text("Nothing open").font(HV.text(11)).foregroundStyle(HV.muted)
                    }
                }
            }
        }
        .hvCard()
    }

    private func seg(_ n: Int, _ total: Double, _ c: Color, _ w: CGFloat) -> some View {
        Capsule().fill(c).frame(width: n > 0 ? max(3, w * CGFloat(Double(n) / total) - 2) : 0)
    }

    // With the team

    private var teamCard: some View {
        let groups = Dictionary(grouping: f.team.top, by: { $0.who ?? "Team" }).sorted { $0.value.count > $1.value.count }
        return VStack(alignment: .leading, spacing: HV.z(10)) {
            HvHeader(title: "With the team · \(f.team.count)", icon: "person.2", link: "All") { app.tab = .work }
            if groups.isEmpty { Text("Nothing handed off.").font(HV.text(13)).foregroundStyle(HV.muted) }
            ForEach(groups, id: \.key) { who, items in
                HStack(alignment: .top, spacing: HV.z(10)) {
                    Text(String(who.prefix(1))).font(HV.text(11, .semibold)).frame(width: HV.z(24), height: HV.z(24)).background(HV.hover, in: Circle())
                    VStack(alignment: .leading, spacing: HV.z(4)) {
                        HStack {
                            Text(who).font(HV.text(13)).foregroundStyle(HV.ink)
                            Spacer()
                            Text("\(items.count) open").font(HV.text(11)).foregroundStyle(HV.muted)
                            Button("Chase") { app.openMartha(.init(prompt: "Chase \(who) on what they have open for me.", send: true)) }
                                .font(HV.text(11)).buttonStyle(.bordered).controlSize(.mini)
                        }
                        HStack(spacing: HV.z(2)) { ForEach(items) { _ in Capsule().fill(Lane.color("team")).frame(height: HV.z(4)) } }
                        if let u = items.compactMap(\.update).first { Text("“\(u)”").font(HV.text(11)).foregroundStyle(HV.muted).lineLimit(1) }
                    }
                }
            }
            if let s = f.suggestions, s.count > 0 {
                Divider().overlay(HV.line)
                Button { app.tab = .work } label: {
                    HStack {
                        Text("Hand these off? · \(s.count)").font(HV.text(12, .medium)).foregroundStyle(HV.ink)
                        Spacer()
                        Text(s.first ?? "").font(HV.text(11)).foregroundStyle(HV.muted).lineLimit(1)
                    }
                }.buttonStyle(.plain)
            }
        }
        .hvCard()
    }

    // Money this month

    private var moneyCard: some View {
        let m = f.money
        let top = m.byCategory?.first?.amount ?? 1
        return VStack(alignment: .leading, spacing: HV.z(12)) {
            HvHeader(title: "Money this month", icon: "chart.line.uptrend.xyaxis", link: "Money") { app.tab = .money }
            HStack(spacing: HV.z(8)) {
                box("In", m.received ?? 0, HV.good)
                box("Out", m.out ?? 0, HV.ink)
                box("Left", m.left, m.left < 0 ? HV.bad : HV.ink)
            }
            if m.dueCount > 0 {
                HStack {
                    Text("Fixed costs paid").font(HV.text(12)).foregroundStyle(HV.muted)
                    Spacer()
                    Text("\(m.paidCount)/\(m.dueCount)\(m.fixedPaid.map { " · \(Money.inr($0, short: true))" } ?? "")\(m.fixedDue.map { " of \(Money.inr($0, short: true))" } ?? "")").font(HV.text(11).monospacedDigit()).foregroundStyle(HV.muted)
                }
                HStack(spacing: HV.z(2)) {
                    ForEach(0..<m.dueCount, id: \.self) { i in
                        Capsule().fill(i < m.paidCount ? HV.good : HV.line).frame(height: HV.z(5))
                    }
                }
            }
            ForEach(m.dueSoon) { b in
                HStack(spacing: HV.z(8)) {
                    Dot(color: b.overdue ? HV.warn : HV.faint, size: HV.z(6))
                    Text(b.name).font(HV.text(12)).foregroundStyle(HV.ink).lineLimit(1)
                    Spacer()
                    Text(b.overdue ? "due" : b.due).font(HV.text(11)).foregroundStyle(b.overdue ? HV.warn : HV.muted)
                    Text(Money.inr(b.amount)).font(HV.text(12).monospacedDigit())
                    Button { model.run("Marked paid.") { try await AppAPI.bill(paid: b.id) } } label: {
                        Image(systemName: "checkmark").font(.system(size: HV.z(11))).foregroundStyle(HV.muted)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Mark \(b.name) paid")
                }
            }
            if let cats = m.byCategory, !cats.isEmpty {
                HvLabel("Where it went")
                ForEach(cats, id: \.name) { c in
                    HStack(spacing: HV.z(8)) {
                        Text(c.name).font(HV.text(12)).foregroundStyle(HV.muted).frame(width: HV.z(90), alignment: .leading).lineLimit(1)
                        HvBar(fraction: c.amount / max(1, top), color: HV.goal, height: HV.z(5))
                        Text(Money.inr(c.amount, short: true)).font(HV.text(11).monospacedDigit()).frame(width: HV.z(64), alignment: .trailing)
                    }
                }
            }
        }
        .hvCard()
    }

    private func box(_ label: String, _ v: Double, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: HV.z(3)) {
            Text(label).font(HV.text(11)).foregroundStyle(HV.muted)
            Text(Money.inr(v, short: true)).font(HV.big(18)).foregroundStyle(color)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(HV.z(10))
        .background(HV.surface, in: RoundedRectangle(cornerRadius: HV.z(8)))
    }
}

/// The day's hours with meetings and Martha's blocks laid out on them (the web's "Today" column).
struct DayGrid: View {
    let events: [DashboardFeed.Event]
    var hourHeight: CGFloat = HV.z(30)
    /// Tap on an empty part of the grid: the full day view.
    var open: (() -> Void)? = nil
    /// Drop an entry at a new start time (15-minute steps).
    var onMove: ((DashboardFeed.Event, Date) -> Void)? = nil
    @State private var drag: (id: String, dy: CGFloat)?

    var body: some View {
        let cal = Calendar.current
        let now = Date()
        let startHour = min(8, events.map { cal.component(.hour, from: $0.start) }.min() ?? 8)
        let endHour = max(21, (events.map { cal.component(.hour, from: $0.end) + 1 }.max() ?? 21))
        let dayStart = cal.date(bySettingHour: startHour, minute: 0, second: 0, of: now) ?? now
        let y = { (d: Date) in CGFloat(d.timeIntervalSince(dayStart) / 3600) * hourHeight }
        let cols = columns(events)
        GeometryReader { g in
            let left: CGFloat = HV.z(40)
            let w = g.size.width - left
            ZStack(alignment: .topLeading) {
                ForEach(startHour...endHour, id: \.self) { h in
                    HStack(spacing: HV.z(6)) {
                        Text(hourLabel(h)).font(HV.text(9)).foregroundStyle(HV.faint).frame(width: left - 6, alignment: .trailing)
                        Rectangle().fill(HV.line).frame(height: HV.z(1))
                    }
                    .offset(y: CGFloat(h - startHour) * hourHeight - 5)
                }
                Color.clear.contentShape(Rectangle()).onTapGesture { open?() }
                ForEach(events) { e in
                    let (col, of) = cols[e.id] ?? (0, 1)
                    let top = max(0, y(e.start)), height = max(HV.z(14), y(e.end) - y(e.start) - 2)
                    let lane = Lane.color(e.lane)
                    let dragging = drag?.id == e.id
                    VStack(alignment: .leading, spacing: HV.z(1)) {
                        Text(e.title).font(HV.text(11, e.kind == "block" ? .regular : .medium)).lineLimit(1)
                        if dragging, let d = drag {
                            Text(Fmt.time(e.start.addingTimeInterval(minutes(d.dy) * 60))).font(HV.text(9, .semibold)).foregroundStyle(HV.accent)
                        } else if height > HV.z(30), let s = e.sub {
                            Text("\(Fmt.time(e.start))–\(Fmt.time(e.end)) · \(s)").font(HV.text(9)).foregroundStyle(HV.muted).lineLimit(1)
                        }
                    }
                    .foregroundStyle(e.end < now ? HV.muted : HV.ink)
                    .padding(.horizontal, HV.z(6)).padding(.vertical, HV.z(2))
                    .frame(width: w / CGFloat(of) - 3, height: height, alignment: .topLeading)
                    .background(lane.opacity(e.kind == "block" ? 0.12 : 0.22), in: RoundedRectangle(cornerRadius: HV.z(4)))
                    .overlay(alignment: .leading) { Rectangle().fill(lane).frame(width: HV.z(2)) }
                    .clipShape(RoundedRectangle(cornerRadius: HV.z(4)))
                    .overlay { if dragging { RoundedRectangle(cornerRadius: HV.z(4)).stroke(HV.accent, lineWidth: 1.5) } }
                    .shadow(color: .black.opacity(dragging ? 0.4 : 0), radius: 6, y: 2)
                    .contentShape(Rectangle())
                    .offset(x: left + CGFloat(col) * w / CGFloat(of), y: top + (dragging ? snap(drag?.dy ?? 0) : 0))
                    .zIndex(dragging ? 1 : 0)
                    .onTapGesture { open?() }
                    .gesture(moveGesture(e), including: onMove != nil && e.movable != false ? .all : .subviews)
                }
                if now > dayStart {
                    HStack(spacing: HV.z(0)) {
                        Circle().fill(HV.bad).frame(width: HV.z(6), height: HV.z(6))
                        Rectangle().fill(HV.bad).frame(height: HV.z(1))
                    }
                    .offset(x: left - 3, y: y(now) - 3)
                }
            }
        }
        .frame(height: CGFloat(endHour - startHour) * hourHeight + 8)
    }

    /// Press and drag (a click and drag on the Mac): snaps to 15 minutes, moves it on release.
    private func moveGesture(_ e: DashboardFeed.Event) -> some Gesture {
        LongPressGesture(minimumDuration: Device.kind == .mac ? 0.05 : 0.35)
            .sequenced(before: DragGesture(minimumDistance: 2))
            .onChanged { v in
                if case .second(true, let d) = v { drag = (e.id, d?.translation.height ?? 0) }
            }
            .onEnded { v in
                defer { drag = nil }
                guard case .second(true, let d) = v, let d else { return }
                let m = minutes(d.translation.height)
                guard m != 0 else { return }
                onMove?(e, e.start.addingTimeInterval(m * 60))
            }
    }

    private func snap(_ dy: CGFloat) -> CGFloat { (dy / (hourHeight / 4)).rounded() * (hourHeight / 4) }
    private func minutes(_ dy: CGFloat) -> Double { Double((dy / (hourHeight / 4)).rounded()) * 15 }

    private func hourLabel(_ h: Int) -> String { h == 12 ? "12 pm" : h > 12 ? "\(h - 12) pm" : "\(h) am" }

    /// Side-by-side columns for overlapping events.
    private func columns(_ es: [DashboardFeed.Event]) -> [String: (Int, Int)] {
        let sorted = es.sorted { $0.start < $1.start }
        var out: [String: (Int, Int)] = [:]
        var group: [DashboardFeed.Event] = []
        var ends: [Date] = []
        var groupEnd = Date.distantPast
        func flush() {
            let n = max(1, ends.count)
            for e in group { out[e.id] = (out[e.id]?.0 ?? 0, n) }
            group = []; ends = []
        }
        for e in sorted {
            if e.start >= groupEnd { flush() }
            if let i = ends.firstIndex(where: { $0 <= e.start }) { ends[i] = e.end; out[e.id] = (i, 1) } else { ends.append(e.end); out[e.id] = (ends.count - 1, 1) }
            group.append(e)
            groupEnd = max(groupEnd, e.end)
        }
        flush()
        return out
    }
}
