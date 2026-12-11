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
        CallActivityWidget()
    }
}
