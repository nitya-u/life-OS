import SwiftUI
import WidgetKit

/// Small building blocks shared by the Haven widgets.

struct HavenMark: View {
    var size: CGFloat = 14
    var body: some View {
        Image("Logo").resizable().renderingMode(.template).scaledToFit().frame(width: size, height: size)
    }
}

struct WidgetHeader: View {
    let title: String
    var stale = false
    var body: some View {
        HStack(spacing: 5) {
            HavenMark(size: 12)
            Text(title).font(.caption2.weight(.semibold)).textCase(.uppercase).tracking(0.4)
            Spacer(minLength: 0)
            if stale { Image(systemName: "icloud.slash").font(.caption2) }
        }
        .foregroundStyle(.secondary)
    }
}

struct LaneBar: View {
    let lane: String
    var body: some View {
        RoundedRectangle(cornerRadius: 1.5).fill(Lane.color(lane)).frame(width: 3)
    }
}

struct EventRow: View {
    let event: HavenSnapshot.Event
    let now: Date
    var showSub = true

    var body: some View {
        HStack(alignment: .top, spacing: 7) {
            LaneBar(lane: event.lane)
            VStack(alignment: .leading, spacing: 1) {
                Text(event.title).font(.subheadline.weight(.medium)).lineLimit(1)
                HStack(spacing: 4) {
                    if event.start <= now {
                        Text("Now · until \(Fmt.time(event.end))")
                    } else {
                        Text("\(Fmt.when(event.start, now: now))–\(Fmt.time(event.end))")
                    }
                    if showSub, let s = event.sub { Text("· \(s)").lineLimit(1) }
                }
                .font(.caption2)
                .foregroundStyle(.secondary)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

struct RecoveryRing: View {
    let value: Double?
    var size: CGFloat = 56
    var line: CGFloat = 6

    var body: some View {
        ZStack {
            Circle().stroke(.quaternary, lineWidth: line)
            Circle()
                .trim(from: 0, to: CGFloat(min(max((value ?? 0) / 100, 0), 1)))
                .stroke(Palette.recovery(value), style: StrokeStyle(lineWidth: line, lineCap: .round))
                .rotationEffect(.degrees(-90))
            VStack(spacing: -2) {
                Text(value.map { "\(Int($0))%" } ?? "–").font(.system(size: size * 0.26, weight: .semibold, design: .rounded))
                Text("recovery").font(.system(size: size * 0.13)).foregroundStyle(.secondary)
            }
        }
        .frame(width: size, height: size)
    }
}

struct WaterBar: View {
    let water: HavenSnapshot.Water
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 3) {
                Image(systemName: "drop.fill").foregroundStyle(Palette.water)
                Text("\(Fmt.litres(water.ml)) / \(Fmt.litres(water.targetMl)) L")
            }
            .font(.caption2)
            ProgressView(value: min(water.ml, water.targetMl), total: max(water.targetMl, 1)).tint(Palette.water)
        }
    }
}

struct WaitingPill: View {
    let count: Int
    var body: some View {
        HStack(spacing: 4) {
            Circle().fill(count > 0 ? Palette.warn : Palette.good).frame(width: 6, height: 6)
            Text(count == 0 ? "No one waiting" : count == 1 ? "1 waiting on you" : "\(count) waiting on you")
        }
        .font(.caption2.weight(.medium))
    }
}

/// Shown when the app hasn't been paired yet.
struct PairPrompt: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HavenMark(size: 18)
            Text("Open Haven to pair this iPhone").font(.caption.weight(.medium))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

extension View {
    /// Every widget needs a container background on iOS 17+.
    func havenBackground() -> some View {
        containerBackground(for: .widget) { Color("WidgetBackground") }
    }

    func clearBackground() -> some View {
        containerBackground(for: .widget) { Color.clear }
    }
}
