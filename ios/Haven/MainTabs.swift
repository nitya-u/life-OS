import SwiftUI

enum AppTab: Hashable { case work, health, martha, money, life }

/// What the Haven button opens Martha with: a blank box, a ready prompt, or a task in focus.
struct MarthaSeed: Identifiable, Equatable {
    var id = UUID()
    var prompt = ""
    var send = false
    var taskId: String?
    var taskTitle: String?
}

/// The native shell (Nitya, 9 Dec): Work, Health, the Haven button for Martha, Money, Life.
struct MainTabs: View {
    @EnvironmentObject var model: AppModel
    @State private var shown: AppTab = .work

    var body: some View {
        TabView(selection: $shown) {
            WorkView()
                .tabItem { Label("Work", systemImage: "checklist") }
                .tag(AppTab.work)
            WebTab(path: model.webPaths[.health] ?? "/health", reload: model.webReload[.health])
                .tabItem { Label("Health", systemImage: "heart") }
                .tag(AppTab.health)
            Color.clear
                .tabItem { Label("Martha", image: "TabLogo") }
                .tag(AppTab.martha)
            WebTab(path: model.webPaths[.money] ?? "/money", reload: model.webReload[.money])
                .tabItem { Label("Money", systemImage: "indianrupeesign.circle") }
                .tag(AppTab.money)
            WebTab(path: model.webPaths[.life] ?? "/life", reload: model.webReload[.life])
                .tabItem { Label("Life", systemImage: "house") }
                .tag(AppTab.life)
        }
        // The middle tab isn't a page: it opens Martha over whatever you were on.
        .onChange(of: shown) { old, now in
            if now == .martha {
                shown = old
                model.openMartha()
            } else {
                model.tab = now
            }
        }
        .onChange(of: model.tab) { _, now in if now != .martha { shown = now } }
        .sheet(item: $model.martha) { seed in
            MarthaView(seed: seed)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
        .sheet(item: $model.page) { page in
            NavigationStack {
                WebTab(path: page.path, reload: page.id)
                    .toolbar {
                        ToolbarItem(placement: .topBarTrailing) { Button("Done") { model.page = nil } }
                    }
                    .navigationBarTitleDisplayMode(.inline)
            }
        }
    }
}

/// A Haven page inside a tab, without the website's own header and tab bar.
struct WebTab: View {
    let path: String
    var reload: UUID?

    var body: some View {
        HavenWebView(route: .init(path: path, id: reload ?? Self.stable(path)), native: true)
            .background(Color(.systemBackground))
    }

    /// The same id every time for a path, so switching tabs doesn't reload the page.
    private static var ids: [String: UUID] = [:]
    private static func stable(_ path: String) -> UUID {
        if let id = ids[path] { return id }
        let id = UUID()
        ids[path] = id
        return id
    }
}
