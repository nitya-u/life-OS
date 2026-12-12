import BackgroundTasks
import UserNotifications
import WidgetKit

/// Buttons on Haven's notifications (12 Dec). Long-press a notification and act without opening the app.
/// The server picks the set with `aps.category` and puts the ids in the payload (src/lib/app/nudges.ts).
enum PushActions {
    static func register() {
        func a(_ id: String, _ title: String, _ icon: String, destructive: Bool = false, open: Bool = false) -> UNNotificationAction {
            var o: UNNotificationActionOptions = []
            if destructive { o.insert(.destructive) }
            if open { o.insert(.foreground) }
            return UNNotificationAction(identifier: id, title: title, options: o, icon: UNNotificationActionIcon(systemImageName: icon))
        }
        let cats: [UNNotificationCategory] = [
            .init(identifier: "water", actions: [a("water-250", "Drank a glass", "drop.fill"), a("water-500", "Drank 500 ml", "drop.circle.fill")], intentIdentifiers: []),
            .init(identifier: "task", actions: [a("task-done", "Done", "checkmark.circle"), a("task-tomorrow", "Tomorrow", "moon"), a("task-handoff", "Hand off…", "person.crop.circle.badge.arrow.forward", open: true)], intentIdentifiers: []),
            .init(identifier: "team", actions: [a("task-done", "Mark done", "checkmark.circle"), a("task-takeback", "Take it back", "arrow.uturn.backward")], intentIdentifiers: []),
            .init(identifier: "bill", actions: [a("bill-paid", "Paid", "checkmark.seal")], intentIdentifiers: []),
            .init(identifier: "draft", actions: [a("draft-send", "Approve and send", "paperplane.fill"), a("draft-discard", "Discard", "trash", destructive: true)], intentIdentifiers: []),
        ]
        UNUserNotificationCenter.current().setNotificationCategories(Set(cats))
    }

    /// Returns true when the button was handled here (no need to open a page).
    static func handle(_ action: String, info: [AnyHashable: Any]) async -> Bool {
        let task = info["task_id"] as? String, bill = info["bill_id"] as? String, draft = info["draft_id"] as? String
        do {
            switch action {
            case "water-250", "water-500":
                try await AppAPI.logWater(ml: Int(action.dropFirst(6)) ?? 250)
            case "task-done" where task != nil:
                try await AppAPI.act(.init(kind: "task", id: task!, action: "done"))
            case "task-tomorrow" where task != nil:
                try await AppAPI.act(.init(kind: "task", id: task!, action: "tomorrow"))
            case "task-takeback" where task != nil:
                try await AppAPI.act(.init(kind: "task", id: task!, action: "takeback"))
            case "task-handoff" where task != nil:
                await MainActor.run { AppModel.shared.openMartha(.init(prompt: "", send: false, taskId: task, taskTitle: nil)) }
            case "bill-paid" where bill != nil:
                try await AppAPI.bill(paid: bill!)
            case "draft-send" where draft != nil:
                let note = try await AppAPI.act(.init(kind: "draft", id: draft!, action: "send"))
                await confirm(note.isEmpty ? "Sent." : note)
            case "draft-discard" where draft != nil:
                try await AppAPI.act(.init(kind: "draft", id: draft!, action: "discard"))
            default:
                return false
            }
            _ = await Refresh.run()
        } catch {
            await confirm("That didn't go through. Open Haven to try again.")
        }
        return true
    }

    /// A quiet follow-up so you know a lock-screen tap worked (or didn't).
    private static func confirm(_ text: String) async {
        let c = UNMutableNotificationContent()
        c.title = "Haven"
        c.body = text
        c.interruptionLevel = .passive
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "haven.confirm", content: c, trigger: nil))
    }
}

/// Keeps widgets and cached tabs current without opening the app: a background refresh every ~30 min
/// (iOS decides exactly when) and on Haven's silent pushes.
enum Refresh {
    static let id = "com.nityaumat.haven.refresh"

    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: nil) { task in
            schedule()
            let work = Task { let ok = await run(); task.setTaskCompleted(success: ok) }
            task.expirationHandler = { work.cancel() }
        }
        schedule()
    }

    static func schedule() {
        let r = BGAppRefreshTaskRequest(identifier: id)
        r.earliestBeginDate = Date(timeIntervalSinceNow: 30 * 60)
        try? BGTaskScheduler.shared.submit(r)
    }

    /// Fetches the widget snapshot and every tab's feed into the cache, then reloads widgets.
    @discardableResult
    static func run() async -> Bool {
        guard HavenStore.isPaired else { return false }
        do {
            _ = try await HavenAPI.snapshot()
            let dash: DashboardFeed? = try? await AppAPI.feed("api/app/dashboard", cacheKey: "dashboard")
            let _: HealthFeed? = try? await AppAPI.feed("api/app/health", cacheKey: "health")
            let _: MoneyFeed? = try? await AppAPI.feed("api/app/money", cacheKey: "money")
            _ = try? await AppAPI.work()
            WidgetCenter.shared.reloadAllTimelines()
            if let dash { await MeetingLive.update(dash.timeline) }
            return true
        } catch {
            return false
        }
    }
}
