import WidgetKit
import SwiftUI

struct HavenEntry: TimelineEntry {
    enum State { case live, stale, notPaired }
    let date: Date
    let snapshot: HavenSnapshot?
    let state: State

    static let placeholder = HavenEntry(date: Date(), snapshot: .sample, state: .live)
}

/// One provider for every Haven widget: fetch the feed, fall back to the cached copy,
/// and add entries at upcoming event boundaries so "next" moves on without a refetch.
struct HavenProvider: TimelineProvider {
    func placeholder(in context: Context) -> HavenEntry { .placeholder }

    func getSnapshot(in context: Context, completion: @escaping (HavenEntry) -> Void) {
        if context.isPreview { return completion(.placeholder) }
        if let cached = HavenStore.cachedSnapshot { return completion(HavenEntry(date: Date(), snapshot: cached, state: .live)) }
        completion(HavenStore.isPaired ? .placeholder : HavenEntry(date: Date(), snapshot: nil, state: .notPaired))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<HavenEntry>) -> Void) {
        Task {
            let now = Date()
            guard HavenStore.isPaired else {
                return completion(Timeline(entries: [HavenEntry(date: now, snapshot: nil, state: .notPaired)], policy: .after(now.addingTimeInterval(3600))))
            }
            var snapshot: HavenSnapshot?
            var state = HavenEntry.State.live
            do {
                snapshot = try await HavenAPI.snapshot()
            } catch HavenAPIError.unauthorized {
                return completion(Timeline(entries: [HavenEntry(date: now, snapshot: nil, state: .notPaired)], policy: .after(now.addingTimeInterval(3600))))
            } catch {
                snapshot = HavenStore.cachedSnapshot
                state = .stale
            }

            // Re-render when an event starts or ends in the next six hours.
            let horizon = now.addingTimeInterval(6 * 3600)
            var dates: Set<Date> = [now]
            for e in snapshot?.events ?? [] {
                for d in [e.start, e.end] where d > now && d < horizon { dates.insert(d) }
            }
            let entries = dates.sorted().prefix(12).map { HavenEntry(date: $0, snapshot: snapshot, state: state) }
            let next = now.addingTimeInterval(state == .live ? 15 * 60 : 10 * 60)
            completion(Timeline(entries: Array(entries), policy: .after(next)))
        }
    }
}
