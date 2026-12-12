import Foundation
#if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
import ActivityKit
#endif

/// Starts and ends the "On a call with Martha" Live Activity around a call.
enum CallLive {
    static func start() {
        #if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        end()
        _ = try? Activity.request(attributes: CallActivityAttributes(), content: .init(state: .init(startedAt: Date()), staleDate: nil))
        #endif
    }

    static func end() {
        #if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
        for a in Activity<CallActivityAttributes>.activities {
            Task { await a.end(nil, dismissalPolicy: .immediate) }
        }
        #endif
    }
}

/// The next meeting as a Live Activity, from 15 minutes before it starts until it ends.
/// iOS only lets the app start one while it's open; it then counts down and ends by itself.
enum MeetingLive {
    @MainActor
    static func update(_ timeline: [DashboardFeed.Event]) async {
        #if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let now = Date()
        let next = timeline
            .filter { $0.kind == "event" && $0.end > now && $0.start.timeIntervalSince(now) <= 15 * 60 }
            .sorted { $0.start < $1.start }
            .first
        for a in Activity<MeetingActivityAttributes>.activities where a.attributes.eventId != next?.id {
            await a.end(nil, dismissalPolicy: .immediate)
        }
        guard let e = next else { return }
        let state = MeetingActivityAttributes.ContentState(title: e.title, start: e.start, end: e.end, sub: e.sub, lane: e.lane)
        if let a = Activity<MeetingActivityAttributes>.activities.first(where: { $0.attributes.eventId == e.id }) {
            await a.update(.init(state: state, staleDate: e.end))
        } else {
            _ = try? Activity.request(attributes: MeetingActivityAttributes(eventId: e.id), content: .init(state: state, staleDate: e.end))
        }
        #endif
    }
}

/// Training mode on the lock screen: updated on every tap in the native training screen.
enum TrainingLive {
    struct State {
        var sessionId: String
        var exercise: String
        var setsDone: Int
        var target: String?
        var restFrom: Date?
        var restSeconds: Int
        var setFrom: Date?
    }

    @MainActor
    static func show(_ s: State) async {
        #if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let state = TrainingActivityAttributes.ContentState(exercise: s.exercise, setsDone: s.setsDone, target: s.target, restFrom: s.restFrom, restSeconds: s.restSeconds, setFrom: s.setFrom)
        if let a = Activity<TrainingActivityAttributes>.activities.first(where: { $0.attributes.sessionId == s.sessionId }) {
            await a.update(.init(state: state, staleDate: nil))
        } else {
            await end()
            _ = try? Activity.request(attributes: TrainingActivityAttributes(sessionId: s.sessionId), content: .init(state: state, staleDate: nil))
        }
        #endif
    }

    @MainActor
    static func end() async {
        #if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
        for a in Activity<TrainingActivityAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
        #endif
    }
}
