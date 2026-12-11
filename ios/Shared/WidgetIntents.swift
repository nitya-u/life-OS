import AppIntents
import WidgetKit

/// Taps that work straight from a widget, without opening Haven (Phase 4).
/// They run in the widget's process with the paired device token from the App Group.

struct LogWaterIntent: AppIntent {
    static var title: LocalizedStringResource = "Log a glass of water"
    static var description = IntentDescription("Adds a glass of water to today in Haven.")

    @Parameter(title: "Millilitres", default: 250)
    var ml: Int

    init() {}
    init(ml: Int) { self.ml = ml }

    func perform() async throws -> some IntentResult {
        // Show it at once; the refetch below confirms it.
        if var s = HavenStore.cachedSnapshot, let w = s.water {
            s.water = .init(ml: w.ml + Double(ml), targetMl: w.targetMl)
            HavenStore.cache(s)
        }
        var r = try HavenAPI.request("api/app/water", method: "POST")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONSerialization.data(withJSONObject: ["ml": ml])
        let (_, response) = try await HavenAPI.session.data(for: r)
        try HavenAPI.check(response)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

struct CompleteTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Mark a Haven task done"
    static var isDiscoverable = false

    @Parameter(title: "Task id")
    var taskId: String

    init() {}
    init(taskId: String) { self.taskId = taskId }

    func perform() async throws -> some IntentResult {
        if var s = HavenStore.cachedSnapshot {
            s.tasks.removeAll { $0.id == taskId }
            HavenStore.cache(s)
        }
        var r = try HavenAPI.request("api/app/act", method: "POST")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONSerialization.data(withJSONObject: ["kind": "task", "id": taskId, "action": "done"])
        r.timeoutInterval = 30
        let (_, response) = try await HavenAPI.session.data(for: r)
        try HavenAPI.check(response)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
