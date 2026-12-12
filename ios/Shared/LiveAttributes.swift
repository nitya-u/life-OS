import Foundation
#if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
import ActivityKit

/// "Next: Client call in 9 min" on the lock screen and Dynamic Island (12 Dec).
struct MeetingActivityAttributes: ActivityAttributes {
    var eventId: String
    struct ContentState: Codable, Hashable {
        var title: String
        var start: Date
        var end: Date
        var sub: String?
        var lane: String
    }
}

/// Training mode on the lock screen (12 Dec): the exercise, the set, and the rest timer.
struct TrainingActivityAttributes: ActivityAttributes {
    var sessionId: String
    struct ContentState: Codable, Hashable {
        var exercise: String
        var setsDone: Int
        var target: String?
        /// While resting: when the rest started and how long it should be.
        var restFrom: Date?
        var restSeconds: Int
        /// While lifting: when the set started.
        var setFrom: Date?
    }
}
#endif
