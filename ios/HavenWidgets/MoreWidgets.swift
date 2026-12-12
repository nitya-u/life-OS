import SwiftUI
import WidgetKit

// MARK: - Next up (lock screen)

struct NextUpWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "HavenNext", provider: HavenProvider()) { entry in
            NextUpView(entry: entry).clearBackground()
        }
        .configurationDisplayName("Next up")
        .description("Your next meeting or planned block.")
        .supportedFamilies([.accessoryRectangular, .accessoryInline, .accessoryCircular])
    }
}

struct NextUpView: View {
    @Environment(\.widgetFamily) private var family
    let entry: HavenEntry

    var body: some View {
        let next = entry.snapshot?.upcoming(at: entry.date).first
        Group {
            switch family {
            case .accessoryInline:
                if let e = next {
                    Text("\(e.start <= entry.date ? "Now" : Fmt.time(e.start)) \(e.title)")
                } else {
                    Text("Clear for the rest of today")
                }
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    VStack(spacing: 0) {
                        Image(systemName: "calendar").font(.caption2)
                        if let e = next {
                            Text(e.start <= entry.date ? "Now" : Fmt.time(e.start)).font(.system(size: 12, weight: .semibold)).minimumScaleFactor(0.6)
                        } else {
                            Text("Free").font(.system(size: 12, weight: .semibold))
                        }
                    }
                }
            default:
                VStack(alignment: .leading, spacing: 1) {
                    if let e = next {
                        Text(e.start <= entry.date ? "Now · until \(Fmt.time(e.end))" : "\(Fmt.when(e.start, now: entry.date)) · \(e.sub ?? "")")
                            .font(.caption2).widgetAccentable().lineLimit(1)
                        Text(e.title).font(.headline).lineLimit(2)
                    } else if entry.state == .notPaired {
                        Text("Haven").font(.headline)
                        Text("Open the app to pair").font(.caption)
                    } else {
                        Text("Nothing else today").font(.headline)
                        if let n = entry.snapshot?.waiting.count, n > 0 { Text("\(n) waiting on you").font(.caption) }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .widgetURL(HavenLink.today)
    }
}

// MARK: - Body: recovery, sleep, water

struct BodyWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "HavenBody", provider: HavenProvider()) { entry in
            BodyView(entry: entry)
        }
        .configurationDisplayName("Recovery")
        .description("Whoop recovery, sleep and strain, plus water.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular])
    }
}

struct BodyView: View {
    @Environment(\.widgetFamily) private var family
    let entry: HavenEntry

    var body: some View {
        let s = entry.snapshot
        let rec = s?.todayRecovery
        Group {
            switch family {
            case .accessoryCircular:
                Gauge(value: min(rec ?? 0, 100), in: 0...100) {
                    Image(systemName: "heart.fill")
                } currentValueLabel: {
                    Text(rec.map { "\(Int($0))" } ?? "–")
                }
                .gaugeStyle(.accessoryCircular)
                .clearBackground()
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    Text("Recovery \(rec.map { "\(Int($0))%" } ?? "–")").font(.headline).widgetAccentable()
                    if let h = s?.health {
                        Text([h.sleepHours.map { "Sleep \(String(format: "%.1f", $0))h" }, h.strain.map { "Strain \(String(format: "%.1f", $0))" }].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption)
                    }
                    if let w = s?.water { Text("Water \(Fmt.litres(w.ml)) of \(Fmt.litres(w.targetMl)) L").font(.caption) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .clearBackground()
            default:
                VStack(alignment: .leading, spacing: 8) {
                    WidgetHeader(title: "Body", stale: entry.state == .stale)
                    HStack {
                        RecoveryRing(value: rec, size: 64, line: 7)
                        Spacer(minLength: 4)
                        VStack(alignment: .trailing, spacing: 3) {
                            stat("bed.double.fill", s?.health?.sleepHours.map { String(format: "%.1fh", $0) })
                            stat("flame.fill", s?.health?.strain.map { String(format: "%.1f", $0) })
                            stat("waveform.path.ecg", s?.health?.hrv.map { "\(Int($0)) ms" })
                        }
                    }
                    Spacer(minLength: 0)
                    if let w = s?.water { WaterBar(water: w) }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .havenBackground()
            }
        }
        .widgetURL(HavenLink.health)
    }

    private func stat(_ icon: String, _ value: String?) -> some View {
        HStack(spacing: 3) {
            Text(value ?? "–").font(.caption.weight(.medium))
            Image(systemName: icon).font(.caption2).foregroundStyle(.secondary)
        }
    }
}

// MARK: - Water (lock screen ring)

struct WaterWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "HavenWater", provider: HavenProvider()) { entry in
            WaterView(entry: entry)
        }
        .configurationDisplayName("Water")
        .description("Today's water against your target. Tap + to log a glass without opening Haven.")
        .supportedFamilies([.systemSmall, .accessoryCircular])
    }
}

struct WaterView: View {
    @Environment(\.widgetFamily) private var family
    let entry: HavenEntry
    var body: some View {
        if family == .systemSmall { small.havenBackground() } else { ring.clearBackground() }
    }

    /// Home screen: litres, a bar, and a + button that logs a glass in place.
    private var small: some View {
        let w = entry.snapshot?.water
        let ml = w?.ml ?? 0
        let target = max(w?.targetMl ?? 3500, 1)
        return VStack(alignment: .leading, spacing: 8) {
            WidgetHeader(title: "Water", stale: entry.state == .stale)
            Spacer(minLength: 0)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(Fmt.litres(ml)).font(.system(size: 30, weight: .semibold, design: .rounded)).monospacedDigit()
                Text("/ \(Fmt.litres(target)) L").font(.caption).foregroundStyle(.secondary)
            }
            ProgressView(value: min(ml, target), total: target).tint(Palette.water)
            HStack(spacing: 6) {
                Button(intent: LogWaterIntent(ml: 250)) {
                    Label("Glass", systemImage: "plus").font(.caption.weight(.semibold)).frame(maxWidth: .infinity)
                }
                .tint(Palette.water)
                Button(intent: LogWaterIntent(ml: 750)) {
                    Text("750").font(.caption.weight(.semibold))
                }
                .tint(Palette.water.opacity(0.6))
            }
            .buttonStyle(.borderedProminent)
        }
        .widgetURL(HavenLink.health)
    }

    @ViewBuilder private var ring: some View {
        let w = entry.snapshot?.water
        Gauge(value: min(w?.ml ?? 0, w?.targetMl ?? 1), in: 0...max(w?.targetMl ?? 1, 1)) {
            Image(systemName: "drop.fill")
        } currentValueLabel: {
            Text(w.map { Fmt.litres($0.ml) } ?? "–")
        }
        .gaugeStyle(.accessoryCircularCapacity)
        .widgetURL(HavenLink.health)
    }
}

// MARK: - Waiting on you

struct WaitingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "HavenWaiting", provider: HavenProvider()) { entry in
            WaitingView(entry: entry)
        }
        .configurationDisplayName("Waiting on you")
        .description("Replies and decisions people are waiting on, across every inbox.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular])
    }
}

struct WaitingView: View {
    @Environment(\.widgetFamily) private var family
    let entry: HavenEntry

    var body: some View {
        let w = entry.snapshot?.waiting
        Group {
            switch family {
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    VStack(spacing: -1) {
                        Text("\(w?.count ?? 0)").font(.system(size: 20, weight: .semibold, design: .rounded))
                        Text("waiting").font(.system(size: 8))
                    }
                }
                .clearBackground()
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    Text(w.map { $0.count == 0 ? "No one waiting" : "\($0.count) waiting on you" } ?? "Haven").font(.headline).widgetAccentable()
                    ForEach(Array((w?.items ?? []).prefix(2).enumerated()), id: \.offset) { _, i in
                        Text(i.title).font(.caption).lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .clearBackground()
            default:
                VStack(alignment: .leading, spacing: 5) {
                    WidgetHeader(title: "Waiting", stale: entry.state == .stale)
                    Text("\(w?.count ?? 0)").font(.system(size: 34, weight: .semibold, design: .rounded))
                        .foregroundStyle((w?.count ?? 0) > 0 ? Palette.warn : Palette.good)
                    ForEach(Array((w?.items ?? []).prefix(2).enumerated()), id: \.offset) { _, i in
                        VStack(alignment: .leading, spacing: 0) {
                            Text(i.title).font(.caption.weight(.medium)).lineLimit(1)
                            if let who = i.who ?? i.business { Text(who).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
                        }
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .havenBackground()
            }
        }
        .widgetURL(HavenLink.inbox)
    }
}

// MARK: - Ask Martha (one tap)

struct MarthaWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "HavenMartha", provider: HavenProvider()) { entry in
            MarthaView(entry: entry)
        }
        .configurationDisplayName("Ask Martha")
        .description("One tap to talk to Martha.")
        .supportedFamilies([.systemSmall, .accessoryCircular])
    }
}

struct MarthaView: View {
    @Environment(\.widgetFamily) private var family
    let entry: HavenEntry

    var body: some View {
        Group {
            if family == .accessoryCircular {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "mic.fill").font(.title3)
                }
                .clearBackground()
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    HavenMark(size: 22)
                    Spacer(minLength: 0)
                    Text("Ask Martha").font(.headline)
                    if let n = entry.snapshot?.waiting.count, n > 0 {
                        Text("\(n) waiting on you").font(.caption).foregroundStyle(.secondary)
                    } else {
                        Text("What should I focus on?").font(.caption).foregroundStyle(.secondary)
                    }
                    HStack(spacing: 6) {
                        Image(systemName: "mic.fill")
                        Text("Tap to talk")
                    }
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 10).padding(.vertical, 6)
                    .background(.primary.opacity(0.08), in: Capsule())
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .havenBackground()
            }
        }
        .widgetURL(HavenLink.martha)
    }
}

// MARK: - Week balance

struct WeekWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "HavenWeek", provider: HavenProvider()) { entry in
            WeekView(entry: entry).havenBackground()
        }
        .configurationDisplayName("This week")
        .description("Hours this week for the team, your goals, fitness, family and admin.")
        .supportedFamilies([.systemMedium])
    }
}

struct WeekView: View {
    let entry: HavenEntry
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            WidgetHeader(title: "This week", stale: entry.state == .stale)
            ForEach(entry.snapshot?.balance ?? [], id: \.lane) { b in
                let goal = max(b.target ?? b.planned, 0.1)
                HStack(spacing: 8) {
                    Text(b.label).font(.caption).frame(width: 48, alignment: .leading)
                    ProgressView(value: min(b.actual, goal), total: goal).tint(Lane.color(b.lane))
                    Text("\(Int(b.actual.rounded()))/\(Int(goal.rounded()))h").font(.caption2.monospacedDigit()).foregroundStyle(.secondary).frame(width: 44, alignment: .trailing)
                }
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(HavenLink.week)
    }
}

#Preview(as: .accessoryRectangular) { NextUpWidget() } timeline: { HavenEntry.placeholder }
#Preview(as: .systemSmall) { BodyWidget() } timeline: { HavenEntry.placeholder }
#Preview(as: .systemSmall) { MarthaWidget() } timeline: { HavenEntry.placeholder }
#Preview(as: .systemMedium) { WeekWidget() } timeline: { HavenEntry.placeholder }


// MARK: - Tasks you can tick (Phase 4)

struct TasksWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "HavenTasks", provider: HavenProvider()) { entry in
            TasksView(entry: entry).havenBackground()
        }
        .configurationDisplayName("My tasks")
        .description("Your top open tasks. Tap the circle to mark one done without opening Haven.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline, .accessoryCircular])
    }
}

struct TasksView: View {
    @Environment(\.widgetFamily) private var family
    let entry: HavenEntry

    var body: some View {
        switch family {
        case .accessoryInline, .accessoryCircular, .accessoryRectangular: lockScreen
        default: list
        }
    }

    /// Lock screen and StandBy: how many, and the top one.
    @ViewBuilder private var lockScreen: some View {
        let tasks = entry.snapshot?.tasks ?? []
        switch family {
        case .accessoryInline:
            Text(tasks.isEmpty ? "No open tasks" : "\(tasks.count) tasks · \(tasks[0].title)")
                .widgetURL(HavenLink.open("/tasks"))
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Text("\(tasks.count)").font(.title2.weight(.semibold))
                    Image(systemName: "checklist").font(.caption2)
                }
            }
            .widgetURL(HavenLink.open("/tasks"))
        default:
            VStack(alignment: .leading, spacing: 2) {
                Label("\(tasks.count) open", systemImage: "checklist").font(.caption.weight(.semibold))
                ForEach(tasks.prefix(2)) { t in Text(t.title).font(.caption).lineLimit(1) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .widgetURL(HavenLink.open("/tasks"))
        }
    }

    private var list: some View {
        let tasks = Array((entry.snapshot?.tasks ?? []).prefix(family == .systemLarge ? 6 : family == .systemSmall ? 2 : 3))
        return VStack(alignment: .leading, spacing: 8) {
            WidgetHeader(title: "My tasks", stale: entry.state == .stale)
            if entry.state == .notPaired {
                Text("Open Haven to pair this iPhone.").font(.caption).foregroundStyle(.secondary)
            } else if tasks.isEmpty {
                Spacer(minLength: 0)
                Text("Nothing open. Nice.").font(.callout).foregroundStyle(.secondary)
            }
            ForEach(tasks) { t in
                HStack(spacing: 10) {
                    Button(intent: CompleteTaskIntent(taskId: t.id)) {
                        Image(systemName: "circle").font(.system(size: 18)).foregroundStyle(Lane.color(t.lane))
                    }
                    .buttonStyle(.plain)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(t.title).font(.subheadline).lineLimit(1)
                        if let b = t.business { Text(b).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
                    }
                    Spacer(minLength: 0)
                }
            }
            Spacer(minLength: 0)
        }
        .widgetURL(HavenLink.open("/tasks"))
    }
}
