#if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
import ActivityKit
import SwiftUI
import WidgetKit

/// "On a call with Martha" on the lock screen and in the Dynamic Island, with a running timer. Tap to go back to the call.
struct CallActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CallActivityAttributes.self) { context in
            HStack(spacing: 12) {
                HavenMark(size: 22)
                VStack(alignment: .leading, spacing: 2) {
                    Text("On a call with Martha").font(.headline)
                    Text(timerInterval: context.state.startedAt...Date.distantFuture, countsDown: false)
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Image(systemName: "phone.fill").foregroundStyle(.green)
            }
            .padding(16)
            .widgetURL(URL(string: "haven://call"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label("Martha", systemImage: "phone.fill").foregroundStyle(.green)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(timerInterval: context.state.startedAt...Date.distantFuture, countsDown: false)
                        .monospacedDigit()
                        .frame(maxWidth: 70)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text("Tap to go back to the call").font(.caption).foregroundStyle(.secondary)
                }
            } compactLeading: {
                Image(systemName: "phone.fill").foregroundStyle(.green)
            } compactTrailing: {
                Text(timerInterval: context.state.startedAt...Date.distantFuture, countsDown: false)
                    .monospacedDigit()
                    .frame(maxWidth: 44)
            } minimal: {
                Image(systemName: "phone.fill").foregroundStyle(.green)
            }
            .widgetURL(URL(string: "haven://call"))
        }
    }
}
#endif
