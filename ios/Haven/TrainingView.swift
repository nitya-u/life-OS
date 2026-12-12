import SwiftUI

// MARK: Feed (GET/POST /api/app/training)

struct TrainingState: Codable {
    var session: Session?
    var sets: [SetRow]
    var planTitle: String?
    var plan: [Planned]
    var current: Current?
    var water: Water

    struct Session: Codable {
        var id: String
        var startedAt: Date
        var title: String?
        var currentExercise: String?
        var setStartedAt: Date?
        var restStartedAt: Date?
        enum CodingKeys: String, CodingKey { case id, title, startedAt = "started_at", currentExercise = "current_exercise", setStartedAt = "set_started_at", restStartedAt = "rest_started_at" }
    }
    struct SetRow: Codable, Identifiable, Hashable {
        var id: String
        var exercise: String
        var reps: Double?
        var weightKg: Double?
        var seconds: Double?
        var createdAt: Date
        enum CodingKeys: String, CodingKey { case id, exercise, reps, seconds, weightKg = "weight_kg", createdAt = "created_at" }
        var label: String {
            if let s = seconds { return "\(Int(s))s" }
            let w = weightKg.map { $0 == $0.rounded() ? "\(Int($0)) kg" : String(format: "%.1f kg", $0) } ?? "body weight"
            return "\(w) × \(reps.map { "\(Int($0))" } ?? "?")"
        }
    }
    struct Planned: Codable, Hashable { var name: String; var key: String; var sets: Int; var reps: String }
    struct Current: Codable {
        var key: String
        var name: String
        var planned: Planned?
        var last: Last?
        var target: String?
        var targetWeight: Double?
        var targetReps: Double?
        struct Last: Codable { var date: String; var sets: [String] }
    }
    struct Water: Codable { var ml: Int; var target: Int }
}

struct TrainingSummary: Codable { var minutes: Double; var sets: Int; var volumeKg: Double; var exercises: Int; var prs: [String]
    enum CodingKeys: String, CodingKey { case minutes, sets, exercises, prs, volumeKg = "volume_kg" }
}

extension AppAPI {
    struct TrainingReply: Decodable { var state: TrainingState; var reply: String?; var finished: TrainingSummary?; var error: String? }

    static func training() async throws -> TrainingState {
        let (data, response) = try await HavenAPI.session.data(for: try HavenAPI.request("api/app/training"))
        try HavenAPI.check(response)
        return try decoder.decode(TrainingReply.self, from: data).state
    }

    static func training(_ body: [String: Any]) async throws -> TrainingReply {
        var r = try HavenAPI.request("api/app/training", method: "POST")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONSerialization.data(withJSONObject: body)
        r.timeoutInterval = 45
        let (data, response) = try await HavenAPI.session.data(for: r)
        try HavenAPI.check(response)
        return try decoder.decode(TrainingReply.self, from: data)
    }
}

// MARK: View

/// Native training mode (12 Dec): one big Set button, a rest timer that rings with the phone locked
/// and shows on the lock screen, and sets logged by tapping or by saying "8 at 40".
struct TrainingView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var state: TrainingState?
    @State private var busy = false
    @State private var toast: String?
    @State private var reps = 8
    @State private var weight = 20.0
    @State private var say = ""
    @State private var summary: TrainingSummary?
    @AppStorage("restSeconds") private var restSeconds = 90
    @StateObject private var dictation = Dictation()

    var body: some View {
        NavigationStack {
            Group {
                if let s = state {
                    if s.session == nil { start(s) } else { session(s) }
                } else {
                    ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .navigationTitle(state?.session?.title ?? state?.planTitle ?? "Training")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
                if state?.session != nil {
                    ToolbarItem(placement: .confirmationAction) { Button("Finish") { send(["action": "finish"]) }.disabled(busy) }
                }
            }
            .overlay(alignment: .bottom) { Toast(text: toast).animation(.spring, value: toast) }
            .alert("Workout done", isPresented: Binding(get: { summary != nil }, set: { if !$0 { summary = nil; dismiss() } })) {
                Button("Close") { summary = nil; dismiss() }
            } message: {
                if let m = summary {
                    Text("\(Int(m.minutes)) min · \(m.sets) sets · \(Int(m.volumeKg)) kg moved\(m.prs.isEmpty ? "" : "\nNew bests: \(m.prs.joined(separator: ", "))")")
                }
            }
        }
        .task { await load() }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false }
        .onChange(of: dictation.listening) { _, on in
            if !on, !dictation.text.isEmpty { say = dictation.text }
        }
    }

    // MARK: Before starting

    private func start(_ s: TrainingState) -> some View {
        List {
            Section(s.planTitle ?? "Today") {
                if s.plan.isEmpty { Text("No workout planned today. Start anyway and pick exercises as you go.").foregroundStyle(.secondary) }
                ForEach(s.plan, id: \.key) { p in
                    HStack { Text(p.name); Spacer(); Text("\(p.sets) × \(p.reps)").foregroundStyle(.secondary).monospacedDigit() }
                }
            }
            Section {
                Button { send(["action": "start"]) } label: {
                    Label("Start workout", systemImage: "play.fill").frame(maxWidth: .infinity).font(.headline)
                }
                .buttonStyle(.borderedProminent)
                .tint(.orange)
                .listRowBackground(Color.clear)
                .disabled(busy)
            }
        }
    }

    // MARK: In a session

    @ViewBuilder private func session(_ s: TrainingState) -> some View {
        let sess = s.session!
        let inSet = sess.setStartedAt != nil && (sess.restStartedAt == nil || sess.setStartedAt! > sess.restStartedAt!)
        let restFrom = inSet ? nil : (sess.restStartedAt ?? s.sets.last?.createdAt)
        ScrollView {
            VStack(spacing: 16) {
                exerciseCard(s)
                // The clock: time in the set, or rest left then over.
                VStack(spacing: 4) {
                    Text(inSet ? "In set" : restFrom == nil ? "Ready" : "Resting").font(.subheadline).foregroundStyle(.secondary)
                    Group {
                        if inSet, let f = sess.setStartedAt {
                            Text(timerInterval: f...Date.distantFuture, countsDown: false)
                        } else if let r = restFrom {
                            RestClock(from: r, seconds: restSeconds)
                        } else {
                            Text("0:00")
                        }
                    }
                    .font(.system(size: 56, weight: .semibold, design: .rounded).monospacedDigit())
                    Picker("Rest", selection: $restSeconds) {
                        ForEach([60, 90, 120, 180], id: \.self) { Text($0 < 120 ? "\($0)s" : "\($0 / 60) min").tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .frame(maxWidth: 360)
                }
                Button {
                    if inSet {
                        RestAlarm.schedule(after: Double(restSeconds), exercise: s.current?.name)
                        send(["action": "end"])
                    } else {
                        RestAlarm.cancel()
                        send(["action": "begin"])
                    }
                } label: {
                    Text(inSet ? "End set" : "Start set")
                        .font(.title2.weight(.bold))
                        .frame(maxWidth: .infinity, minHeight: 64)
                }
                .buttonStyle(.borderedProminent)
                .tint(inSet ? .red : .green)
                .disabled(busy)
                logCard(s)
                setsCard(s)
                exercisePicker(s)
            }
            .padding()
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .background(Color(uiColor: .systemGroupedBackground))
    }

    private func exerciseCard(_ s: TrainingState) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(s.current?.name ?? "Pick an exercise").font(.title3.weight(.semibold))
            if let t = s.current?.target { Label("Aim: \(t)", systemImage: "target").font(.subheadline) }
            if let l = s.current?.last { Text("Last time (\(l.date)): \(l.sets.joined(separator: ", "))").font(.caption).foregroundStyle(.secondary) }
            HStack {
                Label("\(Fmt.litres(Double(s.water.ml))) of \(Fmt.litres(Double(s.water.target))) L", systemImage: "drop.fill").font(.caption).foregroundStyle(Palette.water)
                Spacer()
                Button("+ glass") { Task { try? await AppAPI.logWater(ml: 250); await load(); show("A glass logged.") } }.font(.caption).buttonStyle(.bordered)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private func logCard(_ s: TrainingState) -> some View {
        VStack(spacing: 10) {
            HStack {
                Stepper("\(reps) reps", value: $reps, in: 1...50)
            }
            HStack {
                Stepper(weight == weight.rounded() ? "\(Int(weight)) kg" : String(format: "%.1f kg", weight), value: $weight, in: 0...400, step: 2.5)
            }
            Button {
                send(["action": "log", "set": ["reps": reps, "weight_kg": weight, "seconds": NSNull()]])
            } label: { Label("Log this set", systemImage: "checkmark").frame(maxWidth: .infinity) }
            .buttonStyle(.bordered)
            .disabled(busy)
            HStack(spacing: 8) {
                TextField("Or say it: \"8 at 40\", \"plank 60s\"", text: $say)
                    .textFieldStyle(.roundedBorder)
                    .submitLabel(.send)
                    .onSubmit(sayIt)
                Button {
                    if dictation.listening { dictation.stop() } else { Task { await dictation.start() } }
                } label: { Image(systemName: dictation.listening ? "stop.circle.fill" : "mic.fill").font(.title3) }
                .accessibilityLabel(dictation.listening ? "Stop dictation" : "Dictate the set")
                if !say.isEmpty {
                    Button(action: sayIt) { Image(systemName: "arrow.up.circle.fill").font(.title2) }
                }
            }
        }
        .padding(14)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
        .onAppear { prefill(s) }
    }

    private func setsCard(_ s: TrainingState) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Sets today · \(s.sets.count)").font(.subheadline.weight(.semibold))
            if s.sets.isEmpty { Text("None yet.").font(.caption).foregroundStyle(.secondary) }
            ForEach(Array(s.sets.enumerated().reversed()), id: \.element.id) { i, set in
                HStack {
                    Text("\(i + 1)").font(.caption.monospacedDigit()).foregroundStyle(.secondary).frame(width: 22, alignment: .leading)
                    Text(set.exercise).font(.subheadline).lineLimit(1)
                    Spacer()
                    Text(set.label).font(.subheadline.monospacedDigit())
                    Button(role: .destructive) { send(["action": "remove", "id": set.id]) } label: { Image(systemName: "xmark.circle") }
                        .buttonStyle(.plain).foregroundStyle(.secondary)
                        .accessibilityLabel("Remove set \(i + 1)")
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private func exercisePicker(_ s: TrainingState) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Switch exercise").font(.subheadline.weight(.semibold))
            ForEach(s.plan, id: \.key) { p in
                Button {
                    send(["action": "pick", "name": p.name])
                } label: {
                    HStack {
                        Image(systemName: p.key == s.current?.key ? "largecircle.fill.circle" : "circle")
                        Text(p.name)
                        Spacer()
                        Text("\(s.sets.filter { $0.exercise == p.name }.count)/\(p.sets)").monospacedDigit().foregroundStyle(.secondary)
                    }
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    // MARK: Actions

    private func prefill(_ s: TrainingState) {
        if let w = s.current?.targetWeight { weight = w }
        if let r = s.current?.targetReps { reps = Int(r) }
    }

    private func sayIt() {
        let t = say.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        say = ""
        send(["action": "say", "text": t])
    }

    private func load() async {
        if let s = try? await AppAPI.training() { apply(s) }
    }

    private func send(_ body: [String: Any]) {
        busy = true
        Task {
            defer { busy = false }
            do {
                let r = try await AppAPI.training(body)
                apply(r.state)
                if let e = r.error { show(e) } else if let m = r.reply { show(m) }
                if let f = r.finished {
                    RestAlarm.cancel()
                    await TrainingLive.end()
                    summary = f
                }
            } catch {
                show("That didn't go through. Try again.")
            }
        }
    }

    private func apply(_ s: TrainingState) {
        let exerciseChanged = state?.current?.key != s.current?.key
        state = s
        if exerciseChanged { prefill(s) }
        guard let sess = s.session else { Task { await TrainingLive.end() }; return }
        let inSet = sess.setStartedAt != nil && (sess.restStartedAt == nil || sess.setStartedAt! > sess.restStartedAt!)
        let live = TrainingLive.State(
            sessionId: sess.id,
            exercise: s.current?.name ?? "Workout",
            setsDone: s.sets.count,
            target: s.current?.target,
            restFrom: inSet ? nil : (sess.restStartedAt ?? s.sets.last?.createdAt),
            restSeconds: restSeconds,
            setFrom: inSet ? sess.setStartedAt : nil
        )
        Task { await TrainingLive.show(live) }
    }

    private func show(_ m: String) {
        toast = m
        Task {
            try? await Task.sleep(for: .seconds(2.5))
            if toast == m { toast = nil }
        }
    }
}

/// Counts down the rest, then counts up in orange once it's over.
private struct RestClock: View {
    let from: Date
    let seconds: Int
    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { ctx in
            let up = from.addingTimeInterval(TimeInterval(seconds))
            let left = up.timeIntervalSince(ctx.date)
            let t = Int(abs(left))
            Text("\(left < 0 ? "+" : "")\(t / 60):\(String(format: "%02d", t % 60))")
                .foregroundStyle(left < 0 ? Color.orange : Color.green)
        }
    }
}
