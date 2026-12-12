import SwiftUI
import WidgetKit

@main
struct HavenWidgetsBundle: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        NextUpWidget()
        WaitingWidget()
        BodyWidget()
        WaterWidget()
        MarthaWidget()
        WeekWidget()
        TasksWidget()
        #if canImport(ActivityKit) && !targetEnvironment(macCatalyst)
        CallActivityWidget()
        MeetingActivityWidget()
        TrainingActivityWidget()
        #endif
        #if !targetEnvironment(macCatalyst)
        WaterControl()
        CallControl()
        AskControl()
        #endif
    }
}
