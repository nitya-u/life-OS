import SwiftUI
import WidgetKit

/// Home screen: what's next, who's waiting, recovery and water. Small, medium and large.
struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "HavenToday", provider: HavenProvider()) { entry in
            TodayView(entry: entry).havenBackground()
        }
        .configurationDisplayName("Today")
        .description("What's next, who's waiting on you, and how your body is doing.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct TodayView: View {
    @Environment(\.widgetFamily) private var family
    let entry: HavenEntry

    var body: some View {
        if let s = entry.snapshot {
            switch family {
            case .systemSmall: small(s)
            case .systemMedium: medium(s)
            default: large(s)
            }
        } else {
            PairPrompt().widgetURL(HavenLink.home)
        }
    }

    private var stale: Bool { entry.state == .stale }

    // MARK: Small: the next thing, and the waiting count

    private func small(_ s: HavenSnapshot) -> some View {
        let next = s.upcoming(at: entry.date).first
        return VStack(alignment: .leading, spacing: 6) {
            WidgetHeader(title: "Next", stale: stale)
            if let e = next {
                VStack(alignment: .leading, spacing: 2) {
                    if e.start > entry.date {
                        Text("in \(e.start, style: .relative)").font(.caption).foregroundStyle(Lane.color(e.lane))
                    } else {
                        Text("Now").font(.caption.weight(.semibold)).foregroundStyle(Lane.color(e.lane))
                    }
                    Text(e.title).font(.headline).lineLimit(3)
                    Text("\(Fmt.when(e.start, now: entry.date))–\(Fmt.time(e.end))").font(.caption2).foregroundStyle(.secondary)
                }
            } else {
                Text("Nothing else today").font(.headline)
            }
            Spacer(minLength: 0)
            WaitingPill(count: s.waiting.count)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(HavenLink.today)
    }

    // MARK: Medium: recovery + water on the left, the next three on the right

    private func medium(_ s: HavenSnapshot) -> some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 8) {
                Link(destination: HavenLink.health) { RecoveryRing(value: s.todayRecovery, size: 62) }
                if let w = s.water { WaterBar(water: w).frame(width: 74) }
                Spacer(minLength: 0)
            }
            VStack(alignment: .leading, spacing: 6) {
                WidgetHeader(title: s.greeting, stale: stale)
                let events = s.upcoming(at: entry.date).prefix(3)
                if events.isEmpty {
                    Text("Nothing else on the calendar today.").font(.subheadline).foregroundStyle(.secondary)
                }
                ForEach(Array(events)) { e in
                    Link(destination: HavenLink.today) { EventRow(event: e, now: entry.date, showSub: false) }
                }
                Spacer(minLength: 0)
                Link(destination: HavenLink.inbox) { WaitingPill(count: s.waiting.count) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(HavenLink.home)
    }

    // MARK: Large: the brief, the day, who's waiting, the week

    private func large(_ s: HavenSnapshot) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    WidgetHeader(title: s.greeting, stale: stale)
                    if let h = s.brief?.headline ?? s.brief?.focus {
                        Text(h).font(.subheadline.weight(.medium)).lineLimit(3)
                    }
                }
                Spacer(minLength: 0)
                Link(destination: HavenLink.health) { RecoveryRing(value: s.todayRecovery, size: 52, line: 5) }
            }

            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(s.upcoming(at: entry.date).prefix(3))) { e in
                    Link(destination: HavenLink.today) { EventRow(event: e, now: entry.date) }
                }
            }

            if !s.waiting.items.isEmpty {
                Link(destination: HavenLink.inbox) {
                    VStack(alignment: .leading, spacing: 3) {
                        WaitingPill(count: s.waiting.count)
                        ForEach(Array(s.waiting.items.prefix(2).enumerated()), id: \.offset) { _, w in
                            Text([w.title, w.who].compactMap { $0 }.joined(separator: " · ")).font(.caption).lineLimit(1)
                        }
                    }
                }
            }

            Spacer(minLength: 0)
            Link(destination: HavenLink.week) { BalanceStrip(balance: s.balance) }
            if let w = s.water { WaterBar(water: w) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(HavenLink.home)
    }
}

/// This week's hours by lane: done vs planned.
struct BalanceStrip: View {
    let balance: [HavenSnapshot.Balance]

    var body: some View {
        HStack(spacing: 6) {
            ForEach(balance, id: \.lane) { b in
                let goal = max(b.target ?? b.planned, 0.1)
                VStack(alignment: .leading, spacing: 2) {
                    ProgressView(value: min(b.actual, goal), total: goal).tint(Lane.color(b.lane))
                    Text("\(b.label) \(Int(b.actual.rounded()))/\(Int(goal.rounded()))h").font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
                }
            }
        }
    }
}

#Preview(as: .systemSmall) { TodayWidget() } timeline: { HavenEntry.placeholder }
#Preview(as: .systemMedium) { TodayWidget() } timeline: { HavenEntry.placeholder }
#Preview(as: .systemLarge) { TodayWidget() } timeline: { HavenEntry.placeholder }
