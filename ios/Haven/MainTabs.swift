import SwiftUI

enum AppTab: Hashable { case dashboard, work, health, martha, money, life }

/// What the Haven button opens Martha with: a blank box, a ready prompt, or a task in focus.
struct MarthaSeed: Identifiable, Equatable {
    var id = UUID()
    var prompt = ""
    var send = false
    var taskId: String?
    var taskTitle: String?
}

/// The native shell (Nitya, 9 Dec): Dashboard, Work, Health, the Haven button for Martha, Money, Life.
/// Our own tab bar, so six slots fit without iOS folding them into "More".
struct MainTabs: View {
    @EnvironmentObject var model: AppModel
    /// Nitya (9 Dec): on his iPhone Duo the tabs belong down the right edge, folded and unfolded, as in the first build.
    private let rail = true

    var body: some View {
        TabView(selection: $model.tab) {
            WebTab(path: model.webPaths[.dashboard] ?? "/", reload: model.webReload[.dashboard], wide: true)
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.dashboard)
            WorkView()
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.work)
            WebTab(path: model.webPaths[.health] ?? "/health", reload: model.webReload[.health])
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.health)
            WebTab(path: model.webPaths[.money] ?? "/money", reload: model.webReload[.money])
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.money)
            WebTab(path: model.webPaths[.life] ?? "/life", reload: model.webReload[.life])
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.life)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { if !rail { TabBar(vertical: false) } }
        .safeAreaInset(edge: .trailing, spacing: 0) { if rail { TabBar(vertical: true) } }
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

private struct TabBar: View {
    @EnvironmentObject var model: AppModel
    let vertical: Bool

    var body: some View {
        if vertical {
            VStack(spacing: 6) {
                Spacer(minLength: 0)
                item(.dashboard, "Dashboard", "square.grid.2x2")
                item(.work, "Work", "checklist")
                item(.health, "Health", "heart")
                marthaItem
                item(.money, "Money", "indianrupeesign.circle")
                item(.life, "Life", "house")
                Spacer(minLength: 0)
            }
            .frame(width: 76)
            .padding(.vertical, 8)
            .background(.bar)
            .overlay(alignment: .leading) { Divider() }
        } else {
            HStack(alignment: .bottom, spacing: 0) {
                item(.dashboard, "Dashboard", "square.grid.2x2")
                item(.work, "Work", "checklist")
                item(.health, "Health", "heart")
                martha.offset(y: -10).frame(maxWidth: .infinity)
                item(.money, "Money", "indianrupeesign.circle")
                item(.life, "Life", "house")
            }
            .padding(.top, 6)
            .padding(.horizontal, 4)
            .background(.bar)
            .overlay(alignment: .top) { Divider() }
        }
    }

    /// In the side rail Martha is a plain item, the same size as the others (Nitya, 10 Dec).
    private var marthaItem: some View {
        Button { model.openMartha() } label: {
            VStack(spacing: 3) {
                Image("TabLogo")
                    .renderingMode(.template)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 20, height: 20)
                Text("Martha").font(.system(size: 10)).lineLimit(1)
            }
            .foregroundStyle(Color.secondary)
            .frame(maxWidth: 68)
            .padding(.vertical, 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Ask Martha")
    }

    private var martha: some View {
        Button { model.openMartha() } label: {
            Image("TabLogo")
                .renderingMode(.template)
                .resizable()
                .scaledToFit()
                .frame(width: 24, height: 24)
                .foregroundStyle(Color(.systemBackground))
                .frame(width: 54, height: 54)
                .background(Color.primary, in: Circle())
                .shadow(color: .black.opacity(0.25), radius: 6, y: 2)
        }
        .accessibilityLabel("Ask Martha")
    }

    private func item(_ tab: AppTab, _ title: String, _ icon: String) -> some View {
        let on = model.tab == tab
        return Button {
            if on, tab != .work { model.webPaths[tab] = nil; model.webReload[tab] = UUID() } // tap again: back to the top page
            model.tab = tab
        } label: {
            VStack(spacing: 3) {
                Image(systemName: icon).font(.system(size: 20, weight: on ? .semibold : .regular))
                Text(title).font(.system(size: 10, weight: on ? .semibold : .regular)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(on ? Color.accentColor : Color.secondary)
            .frame(maxWidth: vertical ? 68 : .infinity)
            .padding(.vertical, vertical ? 8 : 0)
            .padding(.bottom, vertical ? 0 : 2)
            .background(on && vertical ? Color.accentColor.opacity(0.12) : .clear, in: RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// A Haven page inside a tab, without the website's own header and tab bar.
struct WebTab: View {
    let path: String
    var reload: UUID?
    var wide = false

    var body: some View {
        HavenWebView(route: .init(path: path, id: reload ?? Self.stable(path)), native: true, wide: wide)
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
