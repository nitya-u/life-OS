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

/// The native shell (Nitya, 9 Dec): Dashboard, Work, Health, Martha, Money, Life.
/// Our own buttons, so six fit without iOS folding them into "More".
struct MainTabs: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        // On the iPhone Duo, iOS keeps a strip down the right edge (clock, Wi-Fi) and puts an app's
        // side buttons in it, as the Claude app does (Nitya, 10 Dec). When that strip is there, our
        // buttons float inside it and the page keeps its full width. Otherwise they get a rail of their own.
        GeometryReader { geo in
            let strip = geo.safeAreaInsets.trailing
            tabs
                .safeAreaInset(edge: .trailing, spacing: 0) {
                    if strip < 40 { TabBar(floating: false) }
                }
                .overlay(alignment: .trailing) {
                    if strip >= 40 {
                        TabBar(floating: true)
                            .frame(width: strip)
                            .offset(x: strip)
                    }
                }
        }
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

    private var tabs: some View {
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
    }
}

/// Six equal buttons down the right edge, then a green Call button. `floating`: icon-only capsule inside the Duo's side strip,
/// like the Claude app. Otherwise a labelled rail beside the page.
private struct TabBar: View {
    @EnvironmentObject var model: AppModel
    let floating: Bool

    var body: some View {
        let stack = VStack(spacing: floating ? 4 : 6) {
            item(.dashboard, "Dashboard") { Image(systemName: "square.grid.2x2") }
            item(.work, "Work") { Image(systemName: "checklist") }
            item(.health, "Health") { Image(systemName: "heart") }
            item(nil, "Martha") {
                Image("TabLogo").renderingMode(.template).resizable().scaledToFit().frame(width: 20, height: 20)
            }
            item(.money, "Money") { Image(systemName: "indianrupeesign.circle") }
            item(.life, "Life") { Image(systemName: "house") }
            callItem
        }
        if floating {
            stack
                .padding(.vertical, 6)
                .padding(.horizontal, 4)
                .background(.regularMaterial, in: Capsule())
                .overlay(Capsule().strokeBorder(Color.primary.opacity(0.08)))
                .shadow(color: .black.opacity(0.25), radius: 8, y: 2)
                .padding(.bottom, 12)
                .frame(maxHeight: .infinity, alignment: .bottom) // Nitya (12 Dec): sit low, clear of the clock and Wi-Fi at the top
        } else {
            VStack { Spacer(minLength: 0); stack; Spacer(minLength: 0) }
                .frame(width: 76)
                .padding(.vertical, 8)
                .background(.bar)
                .overlay(alignment: .leading) { Divider() }
        }
    }

    /// A live voice call with Martha from any tab (Nitya, 10 Dec): a full-size button, not a small corner icon.
    private var callItem: some View {
        Button { model.callMartha() } label: {
            Group {
                if floating {
                    Image(systemName: "phone.fill")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 44, height: 44)
                        .background(Color.green, in: Circle())
                } else {
                    VStack(spacing: 3) {
                        Image(systemName: "phone.fill").font(.system(size: 18, weight: .semibold)).foregroundStyle(.white)
                            .frame(width: 36, height: 36).background(Color.green, in: Circle())
                        Text("Call").font(.system(size: 10)).foregroundStyle(Color.secondary)
                    }
                    .frame(maxWidth: 68)
                    .padding(.vertical, 6)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.top, floating ? 4 : 2)
        .accessibilityLabel("Call Martha")
    }

    /// `tab == nil` is Martha: she opens over the page you're on instead of being a page.
    private func item<Icon: View>(_ tab: AppTab?, _ title: String, @ViewBuilder icon: () -> Icon) -> some View {
        let on = tab != nil && model.tab == tab
        return Button {
            guard let tab else { model.openMartha(); return }
            if on, tab != .work { model.webPaths[tab] = nil; model.webReload[tab] = UUID() } // tap again: back to the top page
            model.tab = tab
        } label: {
            Group {
                if floating {
                    icon()
                        .font(.system(size: 19, weight: on ? .semibold : .regular))
                        .frame(width: 44, height: 44)
                        .background(on ? Color.primary.opacity(0.14) : .clear, in: Circle())
                } else {
                    VStack(spacing: 3) {
                        icon().font(.system(size: 20, weight: on ? .semibold : .regular)).frame(height: 22)
                        Text(title).font(.system(size: 10, weight: on ? .semibold : .regular)).lineLimit(1).minimumScaleFactor(0.8)
                    }
                    .frame(maxWidth: 68)
                    .padding(.vertical, 8)
                    .background(on ? Color.accentColor.opacity(0.12) : .clear, in: RoundedRectangle(cornerRadius: 12))
                }
            }
            .foregroundStyle(on ? (floating ? Color.primary : Color.accentColor) : Color.secondary)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(tab == nil ? "Ask Martha" : title)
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
