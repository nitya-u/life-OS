import Foundation
#if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
import ActivityKit

/// The Live Activity while you're on a call with Martha (Phase 4): lock screen and Dynamic Island.
struct CallActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var startedAt: Date
    }
}
#endif
