import SwiftUI

// Haven's web building blocks, drawn natively (12 Dec): cards, labels, bars, and the Whoop-style
// rings and dials from the web Health page (src/components/health/Vitals.tsx).

/// One day of Whoop numbers, as the app feeds send it.
struct VitalDay: Codable, Hashable {
    var day: String
    var recovery: Double?
    var hrv: Double?
    var restingHr: Double?
    var sleepHours: Double?
    var sleepPerf: Double?
    var sleepNeed: Double?
    var strain: Double?
}

// MARK: Cards and text

extension View {
    /// The web `.card`: raised grey, hairline border, 12pt corners.
    func hvCard(padding: CGFloat = 14) -> some View {
        self.padding(HV.z(padding))
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(HV.raised, in: RoundedRectangle(cornerRadius: HV.z(12), style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: HV.z(12), style: .continuous).stroke(HV.line, lineWidth: HV.z(1)))
    }

    /// The page background every Haven screen sits on.
    func hvPage() -> some View {
        self.background(HV.bg.ignoresSafeArea())
    }
}

/// The web `.label`: small, medium weight, muted.
struct HvLabel: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(HV.text(12, .medium)).foregroundStyle(HV.muted) }
}

/// A card header: label on the left, an optional "Week →" style link on the right.
struct HvHeader: View {
    let title: String
    var icon: String? = nil
    var link: String? = nil
    var action: (() -> Void)? = nil

    var body: some View {
        HStack(spacing: HV.z(6)) {
            if let icon { Image(systemName: icon).font(.system(size: HV.z(12))).foregroundStyle(HV.muted) }
            Text(title).font(HV.text(13, .medium)).foregroundStyle(icon == nil ? HV.muted : HV.ink)
            Spacer(minLength: HV.z(8))
            if let link {
                Button { action?() } label: {
                    Text("\(link) →").font(HV.text(12)).foregroundStyle(HV.muted)
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// A thin rounded progress bar (water, fixed costs, quests).
struct HvBar: View {
    let fraction: Double
    var color: Color = HV.accent
    var height: CGFloat = HV.z(4)
    /// Optional marker (a goal line) as a fraction of the width.
    var marker: Double? = nil

    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(HV.line)
                Capsule().fill(color).frame(width: fraction <= 0 ? 0 : max(height, g.size.width * min(1, fraction)))
                if let marker {
                    Rectangle().fill(HV.ink.opacity(0.6)).frame(width: HV.z(2), height: height + 4).offset(x: g.size.width * min(1, marker) - 1)
                }
            }
        }
        .frame(height: height)
    }
}

/// A coloured dot (lane, status).
struct Dot: View {
    let color: Color
    var size: CGFloat = HV.z(8)
    var body: some View { Circle().fill(color).frame(width: size, height: size) }
}

// MARK: Rings and dials

/// Recovery, sleep and strain as one Activity-style stack of rings (outer to inner).
struct NestedRings: View {
    struct Ring: Identifiable { var id: String { label }; var value: Double?; var max: Double; var color: Color; var label: String }
    let rings: [Ring]
    var size: CGFloat = HV.z(96)
    var stroke: CGFloat = HV.z(10)
    var gap: CGFloat = HV.z(3)
    @State private var shown = false

    var body: some View {
        ZStack {
            ForEach(Array(rings.enumerated()), id: \.element.id) { i, ring in
                let d = size - stroke - CGFloat(i) * 2 * (stroke + gap)
                if d > stroke {
                    let v = ring.value.map { Swift.max(0.02, Swift.min(1, $0 / ring.max)) } ?? 0
                    Circle().stroke(ring.color.opacity(0.18), lineWidth: stroke).frame(width: d, height: d)
                    if ring.value != nil, v > 0 {
                        Circle()
                            .trim(from: 0, to: shown ? v : 0)
                            .stroke(ring.color, style: StrokeStyle(lineWidth: stroke, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                            .frame(width: d, height: d)
                    }
                }
            }
        }
        .frame(width: size, height: size)
        .onAppear { withAnimation(.easeOut(duration: 0.9)) { shown = true } }
        .accessibilityElement()
        .accessibilityLabel(rings.map { "\($0.label) \($0.value.map { String(Int($0)) } ?? "no data")" }.joined(separator: ", "))
    }
}

/// A full ring with the figure in the middle (recovery, sleep performance).
struct Dial: View {
    let value: Double?
    var max: Double = 100
    let color: Color
    var size: CGFloat = HV.z(120)
    var stroke: CGFloat = HV.z(10)
    var center: String? = nil
    var unit: String? = nil
    var caption: String? = nil
    @State private var shown = false

    var body: some View {
        let v = value.map { Swift.max(0, Swift.min(1, $0 / max)) } ?? 0
        ZStack {
            Circle().stroke(HV.line, lineWidth: stroke)
            if value != nil {
                Circle()
                    .trim(from: 0, to: shown ? v : 0)
                    .stroke(color, style: StrokeStyle(lineWidth: stroke, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .shadow(color: color.opacity(0.4), radius: HV.z(6))
            }
            VStack(spacing: HV.z(3)) {
                HStack(alignment: .firstTextBaseline, spacing: HV.z(1)) {
                    Text(center ?? value.map { String(Int($0.rounded())) } ?? "—").font(HV.big(size * 0.24))
                    if value != nil, let unit { Text(unit).font(HV.text(size * 0.12)).foregroundStyle(HV.muted) }
                }
                if let caption {
                    Text(caption).font(HV.text(11)).foregroundStyle(HV.muted).multilineTextAlignment(.center).lineLimit(2).padding(.horizontal, HV.z(6))
                }
            }
        }
        .padding(stroke / 2)
        .frame(width: size, height: size)
        .onAppear { withAnimation(.easeOut(duration: 0.9)) { shown = true } }
    }
}

/// Strain on Whoop's 0–21 scale: a 270° gauge with quiet ticks at 10, 14 and 18.
struct StrainGauge: View {
    let value: Double?
    var size: CGFloat = HV.z(120)
    var stroke: CGFloat = HV.z(10)
    var caption = true
    @State private var shown = false

    var body: some View {
        let v = value.map { Swift.max(0.012, Swift.min(1, $0 / 21)) } ?? 0
        ZStack {
            Circle().trim(from: 0, to: 0.75)
                .stroke(HV.line, style: StrokeStyle(lineWidth: stroke, lineCap: .round))
                .rotationEffect(.degrees(135))
            if let value, value > 0 {
                Circle().trim(from: 0, to: shown ? 0.75 * v : 0)
                    .stroke(HV.strain, style: StrokeStyle(lineWidth: stroke, lineCap: .round))
                    .rotationEffect(.degrees(135))
                    .shadow(color: HV.strain.opacity(0.4), radius: HV.z(6))
            }
            if size > 60 {
                ForEach([10.0, 14.0, 18.0], id: \.self) { s in
                    let a = Angle.degrees(135 + s / 21 * 270)
                    let r = (size - stroke) / 2 - stroke / 2 - 4
                    Rectangle().fill(HV.faint).frame(width: HV.z(1), height: HV.z(4))
                        .offset(y: -r)
                        .rotationEffect(a + .degrees(90))
                }
            }
            VStack(spacing: HV.z(3)) {
                Text(value.map { String(format: "%.1f", $0) } ?? "—").font(HV.big(size * 0.24))
                if caption { Text(HV.strainWord(value)).font(HV.text(11)).foregroundStyle(HV.muted) }
            }
        }
        .padding(stroke / 2)
        .frame(width: size, height: size)
        .onAppear { withAnimation(.easeOut(duration: 0.9)) { shown = true } }
    }
}

// MARK: 7-day bars and lines

private func weekdayLetter(_ ymd: String) -> String {
    let f = DateFormatter()
    f.dateFormat = "yyyy-MM-dd"
    f.timeZone = TimeZone(identifier: "Asia/Kolkata")
    guard let d = f.date(from: ymd) else { return "" }
    f.dateFormat = "EEEEE"
    return f.string(from: d)
}

/// Seven small recovery bars, each coloured by its band; today is full strength.
struct RecoveryBars: View {
    let days: [VitalDay]
    let today: String
    var height: CGFloat = HV.z(40)
    var labels = true

    var body: some View {
        HStack(alignment: .bottom, spacing: HV.z(3)) {
            ForEach(days, id: \.day) { d in
                VStack(spacing: HV.z(4)) {
                    let b = HV.recoveryBand(d.recovery)
                    VStack { Spacer(minLength: HV.z(0))
                        UnevenRoundedRectangle(topLeadingRadius: 3, bottomLeadingRadius: 1, bottomTrailingRadius: 1, topTrailingRadius: 3)
                            .fill(b.color.opacity(d.recovery == nil ? 0.4 : d.day == today ? 1 : 0.7))
                            .frame(height: d.recovery.map { Swift.max(4, $0 / 100 * height) } ?? 3)
                    }
                    .frame(height: height)
                    if labels {
                        Text(weekdayLetter(d.day)).font(HV.text(10, d.day == today ? .semibold : .regular)).foregroundStyle(d.day == today ? HV.ink : HV.faint)
                    }
                }
                .frame(maxWidth: .infinity)
            }
        }
    }
}

/// Sleep hours per night, with a tick for the hours needed.
struct SleepBars: View {
    let days: [VitalDay]
    let today: String
    var height: CGFloat = HV.z(40)

    var body: some View {
        let top = Swift.max(9, days.map { Swift.max($0.sleepHours ?? 0, $0.sleepNeed ?? 0) }.max() ?? 9)
        HStack(alignment: .bottom, spacing: HV.z(3)) {
            ForEach(days, id: \.day) { d in
                VStack(spacing: HV.z(4)) {
                    ZStack(alignment: .bottom) {
                        VStack { Spacer(minLength: HV.z(0))
                            UnevenRoundedRectangle(topLeadingRadius: 3, bottomLeadingRadius: 1, bottomTrailingRadius: 1, topTrailingRadius: 3)
                                .fill(HV.sleep.opacity(d.sleepHours == nil ? 0.3 : d.day == today ? 1 : 0.7))
                                .frame(height: d.sleepHours.map { $0 / top * height } ?? 3)
                        }
                        if let need = d.sleepNeed {
                            Capsule().fill(HV.ink.opacity(0.4)).frame(height: HV.z(2)).offset(y: -need / top * height)
                        }
                    }
                    .frame(height: height)
                    Text(weekdayLetter(d.day)).font(HV.text(10, d.day == today ? .semibold : .regular)).foregroundStyle(d.day == today ? HV.ink : HV.faint)
                }
                .frame(maxWidth: .infinity)
            }
        }
    }
}

/// A sparkline with a dashed 7-day average and the latest point marked.
struct Spark: View {
    let values: [Double?]
    var color: Color = HV.ink
    var height: CGFloat = HV.z(32)

    var body: some View {
        GeometryReader { g in
            let pts = values.enumerated().compactMap { i, v in v.map { (i, $0) } }
            if pts.count >= 2 {
                let ys = pts.map(\.1)
                let lo = ys.min()!, hi = ys.max()!
                let pad = Swift.max(1, (hi - lo) * 0.15)
                let w = g.size.width, h = g.size.height
                let x = { (i: Int) in 4 + CGFloat(i) / CGFloat(Swift.max(1, values.count - 1)) * (w - 8) }
                let y = { (v: Double) in h - 4 - CGFloat((v - (lo - pad)) / (hi - lo + 2 * pad)) * (h - 8) }
                let avg = ys.reduce(0, +) / Double(ys.count)
                ZStack {
                    Path { p in p.move(to: CGPoint(x: 0, y: y(avg))); p.addLine(to: CGPoint(x: w, y: y(avg))) }
                        .stroke(HV.faint, style: StrokeStyle(lineWidth: HV.z(1), dash: [3, 3]))
                    Path { p in
                        for (k, pt) in pts.enumerated() {
                            let c = CGPoint(x: x(pt.0), y: y(pt.1))
                            if k == 0 { p.move(to: c) } else { p.addLine(to: c) }
                        }
                    }
                    .stroke(color, style: StrokeStyle(lineWidth: HV.z(2), lineCap: .round, lineJoin: .round))
                    let last = pts.last!
                    Circle().fill(color).frame(width: HV.z(7), height: HV.z(7)).position(x: x(last.0), y: y(last.1))
                }
            }
        }
        .frame(height: height)
    }
}

/// "▼ 12 ms vs avg": today against the earlier days, coloured by which way is better.
struct DeltaText: View {
    let values: [Double?]
    let betterUp: Bool
    var unit = ""

    var body: some View {
        let prev = values.dropLast().compactMap { $0 }
        if let cur = values.last ?? nil, prev.count >= 2 {
            let diff = Int((cur - prev.reduce(0, +) / Double(prev.count)).rounded())
            if diff == 0 {
                Text("at your average").font(HV.text(11)).foregroundStyle(HV.muted)
            } else {
                let good = betterUp ? diff > 0 : diff < 0
                (Text(diff > 0 ? "▲" : "▼").foregroundColor(good ? HV.good : HV.bad) + Text(" \(abs(diff))\(unit) vs avg").foregroundColor(HV.muted))
                    .font(HV.text(11))
            }
        }
    }
}

// MARK: Screen scaffolding shared by Work, Money and Life

/// A web-style pill button: filled blue for the main action, quiet grey otherwise.
struct HvPill: View {
    let title: String
    var icon: String? = nil
    var filled = false
    var tint: Color? = nil
    let action: () -> Void

    init(_ title: String, icon: String? = nil, filled: Bool = false, tint: Color? = nil, action: @escaping () -> Void) {
        self.title = title; self.icon = icon; self.filled = filled; self.tint = tint; self.action = action
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: HV.z(5)) {
                if let icon { Image(systemName: icon).font(.system(size: HV.z(11), weight: .medium)) }
                Text(title).font(HV.text(13, .medium)).lineLimit(1)
            }
            .foregroundStyle(filled ? Color.white : (tint ?? HV.ink))
            .padding(.horizontal, HV.z(12)).frame(height: HV.z(30))
            .background(filled ? (tint ?? HV.strain) : HV.surface, in: Capsule())
            .overlay(Capsule().stroke(filled ? Color.clear : HV.line, lineWidth: HV.z(1)))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// The web tab strip ("Today 4 · To sort 2 · …"): text pills, the chosen one raised.
struct HvChips<T: Hashable>: View {
    let options: [T]
    @Binding var selection: T
    let label: (T) -> String

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: HV.z(6)) {
                ForEach(options, id: \.self) { o in
                    Button { withAnimation(.snappy) { selection = o } } label: {
                        Text(label(o)).font(HV.text(13, selection == o ? .semibold : .regular))
                            .foregroundStyle(selection == o ? HV.ink : HV.muted)
                            .padding(.horizontal, HV.z(12)).frame(height: HV.z(30))
                            .background(selection == o ? HV.hover : Color.clear, in: Capsule())
                            .overlay(Capsule().stroke(selection == o ? HV.line : Color.clear, lineWidth: HV.z(1)))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

/// The "Tell Martha…" box drawn as a web card.
struct HvAskBox: View {
    let placeholder: String
    let lead: String
    var body: some View {
        AskRow(placeholder: placeholder, lead: lead)
            .font(HV.text(15))
            .padding(HV.z(12))
            .background(HV.raised, in: RoundedRectangle(cornerRadius: HV.z(12)))
            .overlay(RoundedRectangle(cornerRadius: HV.z(12)).stroke(HV.line, lineWidth: HV.z(1)))
    }
}

/// A scrolling Haven page: big title, then cards, centred with a max width on iPad and Mac.
struct HvScreen<Content: View>: View {
    let title: String
    var maxWidth: CGFloat = HV.z(1300)
    var refresh: (() async -> Void)? = nil
    @ViewBuilder let content: (CGFloat) -> Content

    var body: some View {
        GeometryReader { g in
            ScrollView {
                VStack(alignment: .leading, spacing: HV.z(14)) {
                    Text(title).font(HV.text(g.size.width >= HV.z(640) ? 26 : 22, .semibold)).foregroundStyle(HV.ink)
                    content(g.size.width)
                }
                .padding(.horizontal, g.size.width >= HV.z(640) ? HV.z(28) : HV.z(16))
                .padding(.top, HV.z(12))
                .padding(.bottom, HV.z(28))
                .frame(maxWidth: maxWidth)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await refresh?() }
        }
        .hvPage()
    }
}

extension View {
    /// A List row drawn as a web card (keeps native swipe actions on iPhone).
    func hvListRow() -> some View {
        self.listRowBackground(
            RoundedRectangle(cornerRadius: HV.z(12), style: .continuous)
                .fill(HV.raised)
                .overlay(RoundedRectangle(cornerRadius: HV.z(12), style: .continuous).stroke(HV.line, lineWidth: HV.z(1)))
                .padding(.horizontal, HV.z(16)).padding(.vertical, HV.z(4))
        )
        .listRowSeparator(.hidden)
        .listRowInsets(EdgeInsets(top: 14, leading: 30, bottom: 14, trailing: 30))
    }

    /// A List row with no card (headers, chips, hints).
    func hvPlainRow() -> some View {
        self.listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
            .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
    }
}

/// A thin labelled meter in the web style (category spend, goals, food).
struct HvMeter: View {
    let title: String
    let value: String
    let fraction: Double
    var color: Color = HV.accent
    var body: some View {
        VStack(alignment: .leading, spacing: HV.z(6)) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(HV.text(14)).foregroundStyle(HV.ink).lineLimit(1)
                Spacer(minLength: HV.z(8))
                Text(value).font(HV.text(13).monospacedDigit()).foregroundStyle(HV.muted)
            }
            HvBar(fraction: fraction, color: color, height: HV.z(5))
        }
    }
}
