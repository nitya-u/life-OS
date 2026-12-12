import SwiftUI
import Charts

/// The Health tab, drawn like Haven's web Health page (12 Dec, Nitya): Martha's line beside a lit
/// recovery dial, then "Body today" with the recovery, strain and sleep dials, 7-day bars, HRV and
/// heart-rate lines; then water as glasses, food, training and weight. Logging is a message to Martha;
/// water is the one-tap exception.
struct HealthView: View {
    @EnvironmentObject var app: AppModel
    @StateObject private var model = FeedModel<HealthFeed>(path: "api/app/health", key: "health")

    var body: some View {
        GeometryReader { g in
            ScrollView {
                VStack(alignment: .leading, spacing: HV.z(14)) {
                    Text("Health").font(HV.text(g.size.width >= HV.z(640) ? 26 : 22, .semibold)).foregroundStyle(HV.ink)
                    AskRow(placeholder: "Tell Martha what you ate, weighed or trained", lead: "Log this for my health (meal, weight, workout or how I feel; work out which):")
                        .padding(HV.z(12))
                        .background(HV.raised, in: RoundedRectangle(cornerRadius: HV.z(12)))
                        .overlay(RoundedRectangle(cornerRadius: HV.z(12)).stroke(HV.line, lineWidth: HV.z(1)))
                    if let f = model.feed {
                        if g.size.width >= HV.z(760) {
                            HStack(alignment: .top, spacing: HV.z(14)) {
                                VStack(spacing: HV.z(14)) { hero(f, wide: true); bodyToday(f) }.frame(maxWidth: .infinity)
                                VStack(spacing: HV.z(14)) { water(f); food(f); training(f); weight(f); goals(f) }.frame(maxWidth: .infinity)
                            }
                        } else {
                            hero(f, wide: false)
                            bodyToday(f)
                            water(f)
                            food(f)
                            training(f)
                            weight(f)
                            goals(f)
                        }
                    } else if model.loading {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, HV.z(80))
                    } else if model.failed {
                        Text("Couldn't load Health. Pull down to try again.").font(HV.text(14)).foregroundStyle(HV.muted)
                    }
                }
                .padding(.horizontal, g.size.width >= HV.z(640) ? HV.z(28) : HV.z(16))
                .padding(.top, HV.z(12))
                .padding(.bottom, HV.z(28))
                .frame(maxWidth: HV.z(1300))
                .frame(maxWidth: .infinity)
            }
            .refreshable { await model.load() }
        }
        .hvPage()
        .overlay(alignment: .bottom) { Toast(text: model.toast).animation(.spring, value: model.toast) }
        .task {
            await model.load()
            // Steps and smart-scale weight from Apple Health, then show them.
            await HealthSync.sync()
            await model.load()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in Task { await model.load() } }
    }

    // MARK: Top card: Martha + recovery

    @ViewBuilder private func hero(_ f: HealthFeed, wide: Bool) -> some View {
        let v = f.vitals
        let band = HV.recoveryBand(v.recovery)
        let days = f.days ?? []
        VStack(alignment: .leading, spacing: HV.z(16)) {
            HStack(alignment: .top, spacing: HV.z(18)) {
                VStack(spacing: HV.z(10)) {
                    Dial(value: v.recovery, color: band.color, size: wide ? HV.z(140) : HV.z(118), stroke: HV.z(11), unit: "%", caption: "recovery")
                    Text(band.word).font(HV.text(13, .medium)).foregroundStyle(band.color)
                    if !days.isEmpty { RecoveryBars(days: days, today: f.day, height: HV.z(22), labels: false).frame(width: wide ? HV.z(140) : HV.z(118)) }
                }
                VStack(alignment: .leading, spacing: HV.z(6)) {
                    Text("From Martha").font(HV.text(12)).foregroundStyle(HV.muted)
                    Text(f.martha ?? (v.scored ? "Recovery \(Int(v.recovery ?? 0))% today." : "Whoop hasn't scored last night yet."))
                        .font(HV.text(wide ? 20 : 17)).foregroundStyle(HV.ink).lineLimit(8)
                }
            }
            HStack(spacing: HV.z(8)) {
                VStack(alignment: .leading, spacing: HV.z(6)) {
                    Text("Sleep").font(HV.text(12)).foregroundStyle(HV.muted)
                    HStack(alignment: .firstTextBaseline, spacing: HV.z(2)) {
                        Text(v.sleepHours.map { String(format: "%gh", ($0 * 10).rounded() / 10) } ?? "—").font(HV.big(18))
                        if let need = f.sleepNeed { Text("/ \(String(format: "%g", need))h").font(HV.text(12)).foregroundStyle(HV.muted) }
                    }
                    HvBar(fraction: (v.sleepPerf ?? 0) / 100, color: HV.sleep)
                    Text(v.sleepPerf.map { "\(Int($0))% · \(HV.sleepBand($0).word)" } ?? "").font(HV.text(11)).foregroundStyle(HV.muted)
                }
                .tile()
                VStack(alignment: .leading, spacing: HV.z(6)) {
                    StrainGauge(value: v.strain, size: HV.z(44), stroke: HV.z(5), caption: false)
                    Text("Strain").font(HV.text(12)).foregroundStyle(HV.muted)
                    Text("\(HV.strainWord(v.strain)) · of 21").font(HV.text(11)).foregroundStyle(HV.muted)
                }
                .tile()
                VStack(alignment: .leading, spacing: HV.z(6)) {
                    Text("HRV").font(HV.text(12)).foregroundStyle(HV.muted)
                    HStack(alignment: .firstTextBaseline, spacing: HV.z(2)) {
                        Text(v.hrv.map { "\(Int($0))" } ?? "—").font(HV.big(18))
                        Text("ms").font(HV.text(12)).foregroundStyle(HV.muted)
                    }
                    Spark(values: days.map(\.hrv), color: HV.ink, height: HV.z(16))
                    DeltaText(values: days.map(\.hrv), betterUp: true, unit: " ms")
                }
                .tile()
            }
            if let steps = v.steps {
                Label("\(Int(steps).formatted()) steps today", systemImage: "figure.walk").font(HV.text(12)).foregroundStyle(HV.muted)
            }
        }
        .hvCard(padding: 16)
    }

    // MARK: Body today: three dials and the week

    @ViewBuilder private func bodyToday(_ f: HealthFeed) -> some View {
        let v = f.vitals
        let band = HV.recoveryBand(v.recovery)
        let sleep = HV.sleepBand(v.sleepPerf)
        let days = f.days ?? []
        VStack(alignment: .leading, spacing: HV.z(16)) {
            HStack { HvLabel("Body today"); Spacer(); Text("From Whoop").font(HV.text(12)).foregroundStyle(HV.muted) }
            HStack(alignment: .top, spacing: HV.z(8)) {
                VStack(spacing: HV.z(8)) {
                    Dial(value: v.recovery, color: band.color, size: HV.z(96), stroke: HV.z(9), unit: "%", caption: "recovery")
                    Text(band.word).font(HV.text(14, .medium)).foregroundStyle(band.color)
                    Text([v.restingHr.map { "RHR \(Int($0))" }, v.hrv.map { "HRV \(Int($0)) ms" }].compactMap { $0 }.joined(separator: " · "))
                        .font(HV.text(11)).foregroundStyle(HV.muted).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                VStack(spacing: HV.z(8)) {
                    StrainGauge(value: v.strain, size: HV.z(96), stroke: HV.z(9))
                    Text("Strain").font(HV.text(14, .medium)).foregroundStyle(HV.ink)
                    Text("\(HV.strainWord(v.strain)) day so far · 0–21").font(HV.text(11)).foregroundStyle(HV.muted).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                VStack(spacing: HV.z(8)) {
                    Dial(value: v.sleepPerf, color: HV.sleep, size: HV.z(96), stroke: HV.z(9),
                         center: v.sleepHours.map { String(format: "%gh", ($0 * 10).rounded() / 10) } ?? "—",
                         caption: f.sleepNeed.map { "of \(String(format: "%g", $0))h needed" })
                    Text("Sleep\(v.sleepPerf.map { " · \(Int($0))%" } ?? "")").font(HV.text(14, .medium)).foregroundStyle(HV.ink)
                    Text(sleep.word).font(HV.text(11)).foregroundStyle(sleep.color)
                }
                .frame(maxWidth: .infinity)
            }
            if !days.isEmpty {
                Divider().overlay(HV.line)
                HStack(alignment: .top, spacing: HV.z(18)) {
                    VStack(alignment: .leading, spacing: HV.z(8)) {
                        Text("Recovery · 7 days").font(HV.text(13)).foregroundStyle(HV.muted)
                        RecoveryBars(days: days, today: f.day, height: HV.z(50))
                    }
                    VStack(alignment: .leading, spacing: HV.z(8)) {
                        Text("Sleep vs need · 7 nights").font(HV.text(13)).foregroundStyle(HV.muted)
                        SleepBars(days: days, today: f.day, height: HV.z(50))
                    }
                }
                HStack(alignment: .top, spacing: HV.z(18)) {
                    VStack(alignment: .leading, spacing: HV.z(6)) {
                        HStack { Text("HRV").font(HV.text(13)).foregroundStyle(HV.muted); Spacer(); DeltaText(values: days.map(\.hrv), betterUp: true, unit: " ms") }
                        Spark(values: days.map(\.hrv), color: HV.good, height: HV.z(40))
                        Text("Higher is better · dashed line is your 7-day average").font(HV.text(11)).foregroundStyle(HV.faint)
                    }
                    VStack(alignment: .leading, spacing: HV.z(6)) {
                        HStack { Text("Resting heart rate").font(HV.text(13)).foregroundStyle(HV.muted); Spacer(); DeltaText(values: days.map(\.restingHr), betterUp: false, unit: " bpm") }
                        Spark(values: days.map(\.restingHr), color: Lane.color("family"), height: HV.z(40))
                        Text("Lower is better").font(HV.text(11)).foregroundStyle(HV.faint)
                    }
                }
            }
        }
        .hvCard(padding: 16)
    }

    // MARK: Water, food, training, weight

    @ViewBuilder private func water(_ f: HealthFeed) -> some View {
        let w = f.water
        VStack(alignment: .leading, spacing: HV.z(12)) {
            HStack(alignment: .firstTextBaseline) {
                HvLabel("Water")
                Spacer()
                Text("\(Fmt.litres(Double(w.ml))) / \(Fmt.litres(Double(w.targetMl))) L").font(HV.big(15))
                Text("· \(w.glasses)/\(w.goalGlasses)").font(HV.text(12)).foregroundStyle(HV.muted)
            }
            // One glass per glass of the day's goal; filled ones are drunk.
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: HV.z(6)), count: 8), spacing: HV.z(8)) {
                ForEach(0..<max(w.goalGlasses, w.glasses), id: \.self) { i in
                    Image(systemName: i < w.glasses ? "waterbottle.fill" : "waterbottle")
                        .font(.system(size: HV.z(18)))
                        .foregroundStyle(i < w.glasses ? HV.strain : HV.faint)
                }
            }
            HStack(spacing: HV.z(8)) {
                pill("+ glass", filled: true) { model.run("A glass logged.") { try await AppAPI.water(add: w.glassMl) } }
                pill("+ bottle 750") { model.run("Big bottle logged.") { try await AppAPI.water(add: 750) } }
                Spacer()
                Button { model.run("Took one back.") { try await AppAPI.water(add: nil) } } label: {
                    Image(systemName: "arrow.uturn.backward").font(.system(size: HV.z(13))).foregroundStyle(HV.muted)
                }
                .buttonStyle(.plain)
                .disabled(w.ml == 0)
                .accessibilityLabel("Undo the last glass")
            }
        }
        .hvCard()
    }

    private func pill(_ title: String, filled: Bool = false, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(HV.text(13, .medium))
                .foregroundStyle(filled ? Color.white : HV.ink)
                .padding(.horizontal, HV.z(12)).frame(height: HV.z(30))
                .background(filled ? HV.strain : HV.surface, in: Capsule())
                .overlay(Capsule().stroke(filled ? .clear : HV.line, lineWidth: HV.z(1)))
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private func food(_ f: HealthFeed) -> some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            HvLabel("Food today")
            meter("Calories", "\(f.food.kcal.formatted()) / \(f.food.kcalTarget.formatted()) kcal", Double(f.food.kcal) / Double(max(1, f.food.kcalTarget)), f.food.kcal > f.food.kcalTarget ? HV.warn : HV.goal)
            meter("Protein", "\(f.food.protein) / \(f.food.proteinTarget) g", Double(f.food.protein) / Double(max(1, f.food.proteinTarget)), HV.good)
            if f.food.meals.isEmpty {
                Text("Nothing logged yet. Tell Martha what you ate above.").font(HV.text(13)).foregroundStyle(HV.muted)
            }
            ForEach(f.food.meals) { m in
                HStack(alignment: .firstTextBaseline, spacing: HV.z(10)) {
                    Text(Fmt.time(m.at)).font(HV.text(12).monospacedDigit()).foregroundStyle(HV.muted).frame(width: HV.z(56), alignment: .leading)
                    Text(m.text).font(HV.text(14)).foregroundStyle(HV.ink).lineLimit(2)
                    Spacer()
                    if let k = m.kcal { Text("\(Int(k))").font(HV.text(12).monospacedDigit()).foregroundStyle(HV.muted) }
                }
            }
        }
        .hvCard()
    }

    private func meter(_ title: String, _ value: String, _ fraction: Double, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: HV.z(6)) {
            HStack { Text(title).font(HV.text(13)).foregroundStyle(HV.muted); Spacer(); Text(value).font(HV.text(13).monospacedDigit()).foregroundStyle(HV.ink) }
            HvBar(fraction: fraction, color: color, height: HV.z(5), marker: 1 / max(1, fraction > 1 ? fraction : 1))
        }
    }

    @ViewBuilder private func training(_ f: HealthFeed) -> some View {
        let t = f.training
        VStack(alignment: .leading, spacing: HV.z(12)) {
            HStack {
                HvLabel("Training")
                Spacer()
                Button { app.showTraining = true } label: {
                    Label(t.active ? "Back to your workout" : "Start a workout", systemImage: t.active ? "timer" : "dumbbell")
                        .font(HV.text(12, .medium)).foregroundStyle(t.active ? HV.good : HV.ink)
                }
                .buttonStyle(.plain)
            }
            if let s = t.today, !s.isEmpty {
                VStack(alignment: .leading, spacing: HV.z(3)) {
                    Text("Today's plan").font(HV.text(11)).foregroundStyle(HV.muted)
                    Text(s).font(HV.text(14)).foregroundStyle(HV.ink)
                }
            }
            HStack(spacing: HV.z(16)) {
                count("Gym", t.gym, t.gymGoal)
                count("Sport", t.sport, t.sportGoal)
            }
            ForEach(t.recent, id: \.self) { w in
                HStack {
                    Text(w.kind.capitalized).font(HV.text(13)).foregroundStyle(HV.ink)
                    Spacer()
                    Text([w.minutes.map { "\(Int($0)) min" }, short(w.day)].compactMap { $0 }.joined(separator: " · "))
                        .font(HV.text(11)).foregroundStyle(HV.muted)
                }
            }
        }
        .hvCard()
    }

    private func count(_ title: String, _ n: Int, _ goal: Int) -> some View {
        VStack(alignment: .leading, spacing: HV.z(6)) {
            Text("\(title) \(n)/\(goal) this week").font(HV.text(13)).foregroundStyle(HV.ink)
            HStack(spacing: HV.z(3)) {
                ForEach(0..<max(goal, n), id: \.self) { i in
                    Capsule().fill(i < n ? HV.good : HV.line).frame(height: HV.z(5))
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func weight(_ f: HealthFeed) -> some View {
        let w = f.weight
        if let latest = w.latest {
            VStack(alignment: .leading, spacing: HV.z(10)) {
                HStack(alignment: .firstTextBaseline) {
                    HvLabel("Weight")
                    Spacer()
                    Text(String(format: "%.1f kg", latest)).font(HV.big(16))
                    if let s = w.start, s != latest {
                        Text(String(format: "%+.1f", latest - s)).font(HV.text(12).monospacedDigit()).foregroundStyle(HV.muted)
                    }
                    if let t = w.target { Text(String(format: "· goal %.0f", t)).font(HV.text(12)).foregroundStyle(HV.muted) }
                }
                if w.points.count > 1 {
                    Chart(w.points, id: \.day) { p in
                        LineMark(x: .value("Day", p.day), y: .value("kg", p.kg))
                            .interpolationMethod(.catmullRom)
                            .foregroundStyle(HV.good)
                    }
                    .chartXAxis(.hidden)
                    .chartYAxis { AxisMarks { _ in AxisValueLabel().foregroundStyle(HV.faint) } }
                    .chartYScale(domain: .automatic(includesZero: false))
                    .frame(height: HV.z(90))
                }
            }
            .hvCard()
        }
    }

    // Goals change about once a month (Nitya, 12 Dec), so they sit at the bottom.
    @ViewBuilder private func goals(_ f: HealthFeed) -> some View {
        VStack(alignment: .leading, spacing: HV.z(10)) {
            if let r = f.review, !r.isEmpty {
                HvLabel("Martha's last weekly review")
                Text(r).font(HV.text(13)).foregroundStyle(HV.muted)
                Divider().overlay(HV.line)
            }
            if let g = f.goal {
                HvLabel("Your goals")
                Text(g).font(HV.text(13)).foregroundStyle(HV.muted)
            }
            HStack(spacing: HV.z(8)) {
                pill("Coach me today") { app.openMartha(.init(prompt: "Coach me today: given my recovery, my plan and what I've eaten so far, what should I do for training and food today?", send: true)) }
                pill(f.goal == nil ? "Set my goals" : "Update goals") { app.openMartha(.init(prompt: f.goal == nil ? "Let's set my fitness goals and make my workout and diet plans." : "Let's update my fitness goals and plans.", send: true)) }
            }
        }
        .hvCard()
    }

    private func short(_ ymd: String) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: ymd) else { return ymd }
        return Calendar.current.isDateInToday(d) ? "today" : d.formatted(.dateTime.weekday(.abbreviated))
    }
}

private extension View {
    /// The small inner tiles of the top card (Sleep, Strain, HRV).
    func tile() -> some View {
        self.padding(HV.z(12))
            .frame(maxWidth: .infinity, minHeight: HV.z(112), alignment: .topLeading)
            .background(HV.surface, in: RoundedRectangle(cornerRadius: HV.z(10)))
    }
}
