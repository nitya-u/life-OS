import ActivityKit
import Foundation

/// Starts and ends the "On a call with Martha" Live Activity around the call page.
enum CallLive {
    static func start() {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        end()
        _ = try? Activity.request(attributes: CallActivityAttributes(), content: .init(state: .init(startedAt: Date()), staleDate: nil))
    }

    static func end() {
        for a in Activity<CallActivityAttributes>.activities {
            Task { await a.end(nil, dismissalPolicy: .immediate) }
        }
    }
}
