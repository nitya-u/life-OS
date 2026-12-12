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
        shell
            .background(HV.bg.ignoresSafeArea())
            .sheet(item: $model.martha) { seed in
                MarthaView(seed: seed)
                    .presentationDetents(Device.isPhone ? [.medium, .large] : [.large])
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
            .sheet(isPresented: $model.showTraining) { TrainingView() }
            .sheet(isPresented: $model.showCalendar) { CalendarDayView() }
            .fullScreenCover(isPresented: $model.showCall) { CallScreen() }
    }

    @ViewBuilder private var shell: some View {
        switch Device.kind {
        case .mac:
            // Mac (12 Dec): a sidebar like a normal Mac app, Martha and Call in the toolbar, ⌘1-5 between sections.
            MacShell()
        case .pad:
            // iPad (Nitya, 12 Dec): a normal bottom tab bar, not the Duo's side rail.
            tabs.safeAreaInset(edge: .bottom, spacing: 0) { TabBar(style: .bottom) }
        case .phone:
            // On the iPhone Duo, iOS keeps a strip down the right edge (clock, Wi-Fi) and puts an app's
            // side buttons in it, as the Claude app does (Nitya, 10 Dec). When that strip is there, our
            // buttons float inside it and the page keeps its full width. Otherwise they get a rail of their own.
            GeometryReader { geo in
                let strip = geo.safeAreaInsets.trailing
                tabs
                    .safeAreaInset(edge: .trailing, spacing: 0) {
                        if strip < 40 { TabBar(style: .rail) }
                    }
                    .overlay(alignment: .trailing) {
                        if strip >= 40 {
                            TabBar(style: .floating)
                                .frame(width: strip)
                                .offset(x: strip)
                        }
                    }
            }
        }
    }

    var tabs: some View {
        TabView(selection: $model.tab) {
            DashboardView()
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.dashboard)
            WorkView()
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.work)
            HealthView()
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.health)
            MoneyView()
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.money)
            LifeView()
                .toolbar(.hidden, for: .tabBar)
                .tag(AppTab.life)
        }
    }
}

enum Device {
    enum Kind { case phone, pad, mac }
    static var kind: Kind {
        #if targetEnvironment(macCatalyst)
        return .mac
        #else
        switch UIDevice.current.userInterfaceIdiom {
        case .pad: return .pad
        case .mac: return .mac
        default: return .phone
        }
        #endif
    }
    static var isPhone: Bool { kind == .phone }
}

/// The app's sections, in rail order.
enum AppSection: CaseIterable, Identifiable {
    case dashboard, work, health, money, life
    var id: Self { self }
    var tab: AppTab {
        switch self {
        case .dashboard: return .dashboard
        case .work: return .work
        case .health: return .health
        case .money: return .money
        case .life: return .life
        }
    }
    var title: String {
        switch self {
        case .dashboard: return "Dashboard"
        case .work: return "Work"
        case .health: return "Health"
        case .money: return "Money"
        case .life: return "Life"
        }
    }
    var icon: String {
        switch self {
        case .dashboard: return "square.grid.2x2"
        case .work: return "checklist"
        case .health: return "heart"
        case .money: return "indianrupeesign.circle"
        case .life: return "house"
        }
    }
    @ViewBuilder var view: some View {
        switch self {
        case .dashboard: DashboardView()
        case .work: WorkView()
        case .health: HealthView()
        case .money: MoneyView()
        case .life: LifeView()
        }
    }
}

/// Mac: sidebar + detail, Martha and Call in the toolbar, keyboard shortcuts for everything.
private struct MacShell: View {
    @EnvironmentObject var model: AppModel
    /// ⌘+ / ⌘- on top of the automatic size (Nitya, 12 Dec).
    @AppStorage("hv.zoom") private var zoom: Double = 1

    /// Haven's web layout is drawn for a ~1280 px wide page; a wider Mac window draws everything bigger
    /// instead of leaving a narrow column in the middle. Rounded to 0.05 so resizing doesn't redraw constantly.
    private func scale(for width: CGFloat) -> CGFloat {
        let auto = min(1.5, max(1, width / 1280))
        return ((auto * zoom) * 20).rounded() / 20
    }

    var body: some View {
        NavigationSplitView {
            List(selection: Binding(get: { AppSection.allCases.first { $0.tab == model.tab } }, set: { if let s = $0 { model.tab = s.tab } })) {
                ForEach(Array(AppSection.allCases.enumerated()), id: \.element) { i, s in
                    Label(s.title, systemImage: s.icon)
                        .tag(s)
                        .keyboardShortcut(KeyEquivalent(Character("\(i + 1)")), modifiers: .command)
                }
            }
            .scrollContentBackground(.hidden)
            .background(HV.surface)
            .navigationTitle("Haven")
            .navigationSplitViewColumnWidth(min: 180, ideal: 210)
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 8) {
                    Button { model.openMartha() } label: { Label("Ask Martha", systemImage: "sparkles").frame(maxWidth: .infinity) }
                        .buttonStyle(.bordered)
                        .keyboardShortcut("k", modifiers: .command)
                    Button { model.callMartha() } label: { Label("Call Martha", systemImage: "phone.fill").frame(maxWidth: .infinity) }
                        .buttonStyle(.borderedProminent)
                        .tint(.green)
                        .keyboardShortcut("c", modifiers: [.command, .shift])
                }
                .padding(12)
            }
        } detail: {
            GeometryReader { g in
                let s = scale(for: g.size.width)
                let _ = HV.setScale(s)
                (AppSection.allCases.first { $0.tab == model.tab } ?? AppSection.dashboard).view
                    .id(s) // redraw at the new size
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .background(HV.bg.ignoresSafeArea())
            .background {
                // Zoom like a browser: ⌘+, ⌘-, ⌘0.
                Group {
                    Button("Bigger") { zoom = min(1.8, zoom + 0.1) }.keyboardShortcut("+", modifiers: .command)
                    Button("Bigger") { zoom = min(1.8, zoom + 0.1) }.keyboardShortcut("=", modifiers: .command)
                    Button("Smaller") { zoom = max(0.7, zoom - 0.1) }.keyboardShortcut("-", modifiers: .command)
                    Button("Actual size") { zoom = 1 }.keyboardShortcut("0", modifiers: .command)
                }
                .opacity(0)
                .allowsHitTesting(false)
            }
        }
    }
}

/// The tab buttons plus Martha and a green Call button.
/// `floating`: icon-only capsule inside the Duo's side strip, like the Claude app. `rail`: a labelled rail beside the page.
/// `bottom`: a normal bottom tab bar (iPad).
private struct TabBar: View {
    enum Style { case floating, rail, bottom }
    @EnvironmentObject var model: AppModel
    let style: Style
    private var floating: Bool { style == .floating }

    @ViewBuilder private var items: some View {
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

    var body: some View {
        switch style {
        case .floating:
            VStack(spacing: 4) { items }
                .padding(.vertical, 6)
                .padding(.horizontal, 4)
                .background(HV.raised, in: Capsule())
                .overlay(Capsule().strokeBorder(HV.line))
                .shadow(color: .black.opacity(0.25), radius: 8, y: 2)
                .padding(.bottom, 12)
                .frame(maxHeight: .infinity, alignment: .bottom) // Nitya (12 Dec): sit low, clear of the clock and Wi-Fi at the top
        case .rail:
            VStack { Spacer(minLength: 0); VStack(spacing: 6) { items }; Spacer(minLength: 0) }
                .frame(width: 76)
                .padding(.vertical, 8)
                .background(HV.surface)
                .overlay(alignment: .leading) { Rectangle().fill(HV.line).frame(width: 1) }
        case .bottom:
            HStack(spacing: 0) { items }
                .frame(maxWidth: 720)
                .frame(maxWidth: .infinity)
                .padding(.top, 6)
                .padding(.bottom, 2)
                .background(HV.surface.ignoresSafeArea(edges: .bottom))
                .overlay(alignment: .top) { Rectangle().fill(HV.line).frame(height: 1) }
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
                        Image(systemName: "phone.fill").font(.system(size: style == .bottom ? 14 : 18, weight: .semibold)).foregroundStyle(.white)
                            .frame(width: style == .bottom ? 28 : 36, height: style == .bottom ? 28 : 36).background(Color.green, in: Circle())
                        Text("Call").font(.system(size: 10)).foregroundStyle(HV.muted)
                    }
                    .frame(maxWidth: style == .bottom ? .infinity : 68)
                    .padding(.vertical, style == .bottom ? 2 : 6)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.top, style == .rail ? 2 : style == .floating ? 4 : 0)
        .accessibilityLabel("Call Martha")
    }

    /// `tab == nil` is Martha: she opens over the page you're on instead of being a page.
    private func item<Icon: View>(_ tab: AppTab?, _ title: String, @ViewBuilder icon: () -> Icon) -> some View {
        let on = tab != nil && model.tab == tab
        return Button {
            guard let tab else { model.openMartha(); return }
            model.tab = tab
        } label: {
            Group {
                if floating {
                    icon()
                        .font(.system(size: 19, weight: on ? .semibold : .regular))
                        .frame(width: 44, height: 44)
                        .background(on ? HV.hover : .clear, in: Circle())
                } else {
                    VStack(spacing: 3) {
                        icon().font(.system(size: 20, weight: on ? .semibold : .regular)).frame(height: 22)
                        Text(title).font(.system(size: 10, weight: on ? .semibold : .regular)).lineLimit(1).minimumScaleFactor(0.8)
                    }
                    .frame(maxWidth: style == .bottom ? .infinity : 68)
                    .padding(.vertical, style == .bottom ? 4 : 8)
                    .background(on && style == .rail ? HV.hover : .clear, in: RoundedRectangle(cornerRadius: 12))
                }
            }
            .foregroundStyle(on ? HV.ink : HV.muted)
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
