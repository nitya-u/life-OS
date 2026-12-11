import AppIntents

/// "Call Martha" for Siri, Spotlight and the Shortcuts app (add it to the Home Screen from there).
struct CallMarthaIntent: AppIntent {
    static var title: LocalizedStringResource = "Call Martha"
    static var description = IntentDescription("Start a live voice call with Martha in Haven.")
    static var openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        QuickAction.pending = QuickAction.call
        QuickAction.runPending()
        return .result()
    }
}

struct HavenShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: CallMarthaIntent(),
            phrases: ["Call Martha in \(.applicationName)", "Talk to Martha in \(.applicationName)"],
            shortTitle: "Call Martha",
            systemImageName: "phone.fill"
        )
        AppShortcut(
            intent: LogWaterIntent(),
            phrases: ["Log water in \(.applicationName)", "I drank a glass of water in \(.applicationName)"],
            shortTitle: "Log water",
            systemImageName: "drop.fill"
        )
    }
}
