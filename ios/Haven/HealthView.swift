import SwiftUI
import Charts

/// The native Health tab (Phase 2): today's body, water as glasses, food against target, training this week,
/// weight trend. Everything is logged by telling Martha; water is the one-tap exception.
struct HealthView: View {
    @EnvironmentObject var app: AppModel
    @StateObject private var model = FeedModel<HealthFeed>(path: "api/app/health", key: "health")

    var body: some View {
        NavigationStack {
            List {
                Section {
                    AskRow(placeholder: "Tell Martha what you ate, weighed or trained", lead: "Log this for my health (meal, weight, workout or how I feel; work out which):")
                }
                if let f = model.feed {
                    vitals(f)
                    water(f)
                    food(f)
                    training(f)
                    weight(f)
                    if let r = f.review, !r.isEmpty {
                        Section("Martha's last weekly review") {
                            Text(r).font(.callout).foregroundStyle(.secondary)
                        }
                    }
                    // Goals change about once a month (Nitya, 12 Dec), so they sit at the bottom.
                    Section {
                        if let g = f.goal { Text(g).font(.callout).foregroundStyle(.secondary) }
                        Button { app.openMartha(.init(prompt: "Coach me today: given my recovery, my plan and what I've eaten so far, what should I do for training and food today?", send: true)) } label: {
                            Label("Coach me today", systemImage: "figure.run")
                        }
                        Button { app.openMartha(.init(prompt: f.goal == nil ? "Let's set my fitness goals and make my workout and diet plans." : "Let's update my fitness goals and plans.", send: true)) } label: {
                            Label(f.goal == nil ? "Set my goals" : "Update goals", systemImage: "target")
                        }
                        Button { app.page = .init(path: "/health") } label: { Label("Full Health page", systemImage: "rectangle.stack") }
                    }
                } else if model.loading {
                    HStack { Spacer(); ProgressView(); Spacer() }.listRowBackground(Color.clear)
                } else if model.failed {
                    Text("Couldn't load Health. Pull down to try again.").foregroundStyle(.secondary)
                }
            }
            .listStyle(.insetGrouped)
            .refreshable { await model.load() }
            .navigationTitle("Health")
            .overlay(alignment: .bottom) { Toast(text: model.toast).animation(.spring, value: model.toast) }
        }
        .task {
            await model.load()
            // Steps and smart-scale weight from Apple Health, then show them.
            await HealthSync.sync()
            await model.load()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in Task { await model.load() } }
    }

    // MARK: Sections

    @ViewBuilder private func vitals(_ f: HealthFeed) -> some View {
        Section {
            HStack(spacing: 0) {
                stat("Recovery", f.vitals.recovery.map { "\(Int($0))%" }, color: Palette.recovery(f.vitals.recovery))
                Divider()
                stat("Sleep", f.vitals.sleepHours.map { String(format: "%.1fh", $0) }, color: .purple)
                Divider()
                stat("Strain", f.vitals.strain.map { String(format: "%.1f", $0) }, color: .blue)
            }
            .padding(.vertical, 4)
            if !f.vitals.scored {
                Text("Whoop hasn't scored today yet.").font(.caption).foregroundStyle(.secondary)
            } else if let hrv = f.vitals.hrv {
                Text("HRV \(Int(hrv)) ms\(f.vitals.restingHr.map { " · resting HR \(Int($0))" } ?? "")").font(.caption).foregroundStyle(.secondary)
            }
            if let steps = f.vitals.steps {
                Label("\(Int(steps).formatted()) steps today", systemImage: "figure.walk").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func stat(_ title: String, _ value: String?, color: Color) -> some View {
        VStack(spacing: 4) {
            Text(value ?? "–").font(.title2.weight(.semibold).monospacedDigit()).foregroundStyle(value == nil ? Color.secondary : color)
            Text(title).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private func water(_ f: HealthFeed) -> some View {
        let w = f.water
        Section {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text("\(Fmt.litres(Double(w.ml))) of \(Fmt.litres(Double(w.targetMl))) L").font(.headline.monospacedDigit())
                    Spacer()
                    Text("\(w.glasses)/\(w.goalGlasses) glasses").font(.subheadline).foregroundStyle(.secondary)
                }
                // One drop per glass of the day's goal; filled ones are drunk.
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 7), spacing: 8) {
                    ForEach(0..<max(w.goalGlasses, w.glasses), id: \.self) { i in
                        Image(systemName: i < w.glasses ? "drop.fill" : "drop")
                            .font(.system(size: 18))
                            .foregroundStyle(i < w.glasses ? Palette.water : Color.secondary.opacity(0.5))
                    }
                }
                HStack(spacing: 10) {
                    Button {
                        model.run("A glass logged.") { try await AppAPI.water(add: w.glassMl) }
                    } label: {
                        Label("A glass", systemImage: "plus").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Palette.water)
                    Button {
                        model.run("Big bottle logged.") { try await AppAPI.water(add: 750) }
                    } label: {
                        Text("Bottle 750").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    Button {
                        model.run("Took one back.") { try await AppAPI.water(add: nil) }
                    } label: {
                        Image(systemName: "arrow.uturn.backward")
                    }
                    .buttonStyle(.bordered)
                    .disabled(w.ml == 0)
                    .accessibilityLabel("Undo the last glass")
                }
            }
            .padding(.vertical, 4)
        } header: {
            Text("Water")
        }
    }

    @ViewBuilder private func food(_ f: HealthFeed) -> some View {
        Section("Food today") {
            Meter(title: "Calories", value: "\(f.food.kcal) / \(f.food.kcalTarget)", fraction: Double(f.food.kcal) / Double(max(1, f.food.kcalTarget)), color: f.food.kcal > f.food.kcalTarget ? Palette.warn : Palette.good)
            Meter(title: "Protein", value: "\(f.food.protein) / \(f.food.proteinTarget) g", fraction: Double(f.food.protein) / Double(max(1, f.food.proteinTarget)), color: .orange)
            if f.food.meals.isEmpty {
                Text("Nothing logged yet. Tell Martha what you ate above.").font(.callout).foregroundStyle(.secondary)
            }
            ForEach(f.food.meals) { m in
                HStack(alignment: .firstTextBaseline) {
                    Text(Fmt.time(m.at)).font(.caption.monospacedDigit()).foregroundStyle(.secondary).frame(width: 52, alignment: .leading)
                    Text(m.text).lineLimit(2)
                    Spacer()
                    if let k = m.kcal { Text("\(Int(k))").font(.caption.monospacedDigit()).foregroundStyle(.secondary) }
                }
            }
        }
    }

    @ViewBuilder private func training(_ f: HealthFeed) -> some View {
        let t = f.training
        Section("Training") {
            if t.active {
                Button { app.showTraining = true } label: { Label("Back to your workout", systemImage: "timer") }
                    .font(.headline)
            }
            if let s = t.today, !s.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Today's plan").font(.caption).foregroundStyle(.secondary)
                    Text(s).font(.callout)
                }
            }
            HStack(spacing: 16) {
                count("Gym", t.gym, t.gymGoal)
                count("Sport", t.sport, t.sportGoal)
            }
            ForEach(t.recent, id: \.self) { w in
                HStack {
                    Text(w.kind.capitalized)
                    Spacer()
                    Text([w.minutes.map { "\(Int($0)) min" }, short(w.day)].compactMap { $0 }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            if !t.active {
                Button { app.showTraining = true } label: { Label("Start a workout", systemImage: "dumbbell") }
            }
        }
    }

    private func count(_ title: String, _ n: Int, _ goal: Int) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("\(title) \(n)/\(goal) this week").font(.subheadline)
            HStack(spacing: 4) {
                ForEach(0..<max(goal, n), id: \.self) { i in
                    Capsule().fill(i < n ? Palette.good : Color.primary.opacity(0.1)).frame(height: 6)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func weight(_ f: HealthFeed) -> some View {
        let w = f.weight
        if let latest = w.latest {
            Section("Weight") {
                HStack(alignment: .firstTextBaseline) {
                    Text(String(format: "%.1f kg", latest)).font(.title3.weight(.semibold).monospacedDigit())
                    if let s = w.start, s != latest {
                        let d = latest - s
                        Text(String(format: "%+.1f", d)).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if let t = w.target { Text(String(format: "goal %.0f", t)).font(.caption).foregroundStyle(.secondary) }
                }
                if w.points.count > 1 {
                    Chart(w.points, id: \.day) { p in
                        LineMark(x: .value("Day", p.day), y: .value("kg", p.kg))
                            .interpolationMethod(.catmullRom)
                            .foregroundStyle(Palette.good)
                    }
                    .chartXAxis(.hidden)
                    .chartYScale(domain: .automatic(includesZero: false))
                    .frame(height: 90)
                }
            }
        }
    }

    private func short(_ ymd: String) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: ymd) else { return ymd }
        return Calendar.current.isDateInToday(d) ? "today" : d.formatted(.dateTime.weekday(.abbreviated))
    }
}
