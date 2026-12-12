import AppIntents
import SwiftUI
import WidgetKit
#if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
import ActivityKit

/// "Next: Client call in 9 min" (12 Dec). Counts down to the start, then shows time left.
struct MeetingActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: MeetingActivityAttributes.self) { context in
            let s = context.state
            HStack(spacing: 12) {
                RoundedRectangle(cornerRadius: 2).fill(Lane.color(s.lane)).frame(width: 4, height: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(s.title).font(.headline).lineLimit(1)
                    Text("\(s.start.formatted(date: .omitted, time: .shortened)) – \(s.end.formatted(date: .omitted, time: .shortened))\(s.sub.map { " · \($0)" } ?? "")")
                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 0) {
                    Text(Date() < s.start ? "in" : "left").font(.caption2).foregroundStyle(.secondary)
                    Text(timerInterval: Date() < s.start ? Date()...s.start : Date()...s.end, countsDown: true)
                        .font(.title3.weight(.semibold).monospacedDigit())
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 80)
                }
            }
            .padding(16)
            .widgetURL(HavenLink.open("/calendar"))
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label("Next", systemImage: "calendar").foregroundStyle(Lane.color(s.lane))
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(timerInterval: Date() < s.start ? Date()...s.start : Date()...s.end, countsDown: true)
                        .monospacedDigit().frame(maxWidth: 70)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(s.title).font(.subheadline).lineLimit(1)
                }
            } compactLeading: {
                Image(systemName: "calendar").foregroundStyle(Lane.color(s.lane))
            } compactTrailing: {
                Text(timerInterval: Date() < s.start ? Date()...s.start : Date()...s.end, countsDown: true)
                    .monospacedDigit().frame(maxWidth: 44)
            } minimal: {
                Image(systemName: "calendar")
            }
            .widgetURL(HavenLink.open("/calendar"))
        }
    }
}

/// Training mode on the lock screen (12 Dec): the exercise, sets done, and the rest timer counting up.
struct TrainingActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TrainingActivityAttributes.self) { context in
            let s = context.state
            HStack(spacing: 12) {
                Image(systemName: "dumbbell.fill").font(.title2).foregroundStyle(.orange)
                VStack(alignment: .leading, spacing: 2) {
                    Text(s.exercise).font(.headline).lineLimit(1)
                    Text("\(s.setsDone) sets done\(s.target.map { " · aim \($0)" } ?? "")").font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer()
                TrainingClock(state: s).font(.title2.weight(.semibold).monospacedDigit())
            }
            .padding(16)
            .widgetURL(HavenLink.open("/health/train"))
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(s.setFrom != nil ? "Set" : "Rest", systemImage: "dumbbell.fill").foregroundStyle(.orange)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    TrainingClock(state: s).monospacedDigit().frame(maxWidth: 70)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text("\(s.exercise) · \(s.setsDone) sets").font(.subheadline).lineLimit(1)
                }
            } compactLeading: {
                Image(systemName: "dumbbell.fill").foregroundStyle(.orange)
            } compactTrailing: {
                TrainingClock(state: s).monospacedDigit().frame(maxWidth: 44)
            } minimal: {
                Image(systemName: "dumbbell.fill").foregroundStyle(.orange)
            }
            .widgetURL(HavenLink.open("/health/train"))
        }
    }
}

/// Lifting: time in the set. Resting: time left until the rest is up, then time over.
private struct TrainingClock: View {
    let state: TrainingActivityAttributes.ContentState
    var body: some View {
        if let f = state.setFrom {
            Text(timerInterval: f...Date.distantFuture, countsDown: false)
        } else if let r = state.restFrom {
            let up = r.addingTimeInterval(TimeInterval(state.restSeconds))
            if up > Date() {
                Text(timerInterval: Date()...up, countsDown: true).foregroundStyle(.green)
            } else {
                Text(timerInterval: up...Date.distantFuture, countsDown: false).foregroundStyle(.orange)
            }
        } else {
            Text("Ready")
        }
    }
}
#endif

#if !targetEnvironment(macCatalyst)
/// Control Center, the Lock Screen and the Action button (iOS 18): log water, call Martha, ask Martha.
@available(iOS 18.0, *)
struct WaterControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.nityaumat.haven.control.water") {
            ControlWidgetButton(action: LogWaterIntent(ml: 250)) {
                Label("Log a glass", systemImage: "drop.fill")
            }
        }
        .displayName("Log water")
        .description("Adds a glass of water in Haven.")
    }
}

@available(iOS 18.0, *)
struct CallControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.nityaumat.haven.control.call") {
            ControlWidgetButton(action: OpenURLIntent(URL(string: "haven://call")!)) {
                Label("Call Martha", systemImage: "phone.fill")
            }
        }
        .displayName("Call Martha")
        .description("Starts a voice call with Martha.")
    }
}

@available(iOS 18.0, *)
struct AskControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.nityaumat.haven.control.ask") {
            ControlWidgetButton(action: OpenURLIntent(URL(string: "haven://martha")!)) {
                Label("Ask Martha", systemImage: "sparkles")
            }
        }
        .displayName("Ask Martha")
        .description("Opens Martha to type or dictate.")
    }
}
#endif
