import SwiftUI
import UserNotifications
import WidgetKit

@main
struct HavenApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var model = AppModel.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .onOpenURL { model.handle($0) }
        }
        .commands { MacCommands() }
        .onChange(of: phase) { _, now in
            switch now {
            case .active:
                QuickAction.runPending()
                model.refreshInBackground()
                Push.registerIfAllowed()
            case .background: WidgetCenter.shared.reloadAllTimelines()
            default: break
            }
        }
    }
}

@MainActor
final class AppModel: ObservableObject {
    static let shared = AppModel()

    @Published var paired = HavenStore.isPaired
    /// The native shell: which tab is showing, Martha's sheet, and any other Haven page in a sheet.
    @Published var tab: AppTab = .work
    @Published var martha: MarthaSeed?
    @Published var page: PageSheet? {
        didSet {
            // The Live Activity lasts as long as the call page is open.
            let was = oldValue?.path.hasPrefix("/talk") == true, now = page?.path.hasPrefix("/talk") == true
            if was && !now { CallLive.end() }
            if now && !was { CallLive.start() }
        }
    }
    /// Native screens that open over the tabs: training mode and the calendar day view.
    @Published var showTraining = false
    @Published var showCalendar = false
    @Published var showCall = false

    struct PageSheet: Identifiable { var path: String; var id = UUID() }
    /// Mac (12 Dec, Nitya): the window is Haven's desktop web app, exactly as in a browser.
    /// Links, notifications and menu commands steer it through this route.
    @Published var macRoute = Route(path: "/")
    /// The page the Mac window is on now, so Ask Martha and Reload stay on it.
    var macPath = "/"
    private var isMac: Bool { Device.kind == .mac }
    @Published var pairError: String?
    @Published var pairing = false

    init() {
        NotificationCenter.default.addObserver(forName: .havenUnpaired, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.unpair() }
        }
    }

    struct Route: Equatable {
        var path: String
        var openMartha = false
        var id = UUID()
    }

    func handle(_ url: URL) {
        guard url.scheme == "haven" else { return }
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let q = { (name: String) in items.first { $0.name == name }?.value }
        switch url.host {
        case "pair":
            if let base = q("base") { HavenStore.setBaseURL(URL(string: base)) }
            if let token = q("token") { pair(with: token) }
        case "martha":
            openMartha()
        case "call":
            callMartha()
        case "open":
            let path = q("path") ?? "/"
            open(path: path.hasPrefix("/") ? path : "/")
        default:
            break
        }
    }

    /// A live voice call with Martha, over whatever page you're on (side rail, home-screen shortcut, haven://call).
    func callMartha() {
        guard paired else { return }
        if isMac {
            // The desktop web app's in-window call (the same as Call Martha in its sidebar).
            macRoute = Route(path: "/talk?start=1")
            return
        }
        // iPhone and iPad: a native call through CallKit (12 Dec). Mac: the in-app web call.
        if MarthaCall.available {
            let covered = martha != nil || page != nil || showTraining || showCalendar
            martha = nil
            page = nil
            showTraining = false
            showCalendar = false
            MarthaCall.shared.start()
            DispatchQueue.main.asyncAfter(deadline: .now() + (covered ? 0.45 : 0)) { self.showCall = true }
            return
        }
        if page?.path.hasPrefix("/talk") == true { martha = nil; return } // already on a call: just show it
        open(path: "/talk?start=1")
    }

    func openMartha(_ seed: MarthaSeed = MarthaSeed()) {
        if isMac {
            // The web app's own Martha panel, over the page you're on.
            macRoute = Route(path: macPath, openMartha: true)
            return
        }
        // Only one sheet at a time: close a page, training or the calendar first, then open Martha.
        let covered = page != nil || showTraining || showCalendar
        page = nil
        showTraining = false
        showCalendar = false
        if covered {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { self.martha = seed }
        } else {
            martha = seed
        }
    }

    /// Widget taps, notification taps and links: the right tab for the page, or a sheet for anything else.
    func open(path: String) {
        if isMac {
            macRoute = Route(path: path.hasPrefix("/") ? path : "/")
            return
        }
        let hadMartha = martha != nil
        martha = nil
        let p = path.split(separator: "?").first.map(String.init) ?? "/"
        // Martha's notifications (e.g. after a share) say "?martha=1": open her chat.
        if path.contains("martha=1") && ["/", "/tasks", "/health", "/money", "/life"].contains(p) {
            DispatchQueue.main.asyncAfter(deadline: .now() + (hadMartha ? 0.45 : 0)) { self.openMartha() }
            return
        }
        if p == "/" {
            page = nil
            tab = .dashboard
            return
        }
        // Native since 12 Dec: training mode and the calendar.
        if p == "/health/train" || p == "/calendar" || (p == "/tasks" && path.contains("cal=")) {
            page = nil
            showTraining = false
            showCalendar = false
            let training = p == "/health/train"
            DispatchQueue.main.asyncAfter(deadline: .now() + (hadMartha ? 0.45 : 0.05)) {
                if training { self.showTraining = true } else { self.showCalendar = true }
            }
            return
        }
        // Health, Money and Life are native tabs now; their sub-pages (training mode, the audit) open as a sheet.
        let native: [String: AppTab] = ["/health": .health, "/money": .money, "/life": .life, "/household": .life, "/journal": .life]
        if let t = native[p] {
            page = nil
            tab = t
            return
        }
        if ["/tasks", "/today", "/inbox", "/week", "/delegate"].contains(p) {
            page = nil
            tab = .work
        } else if hadMartha {
            // Let Martha's sheet finish closing before the page opens (e.g. her Call button).
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { self.page = PageSheet(path: path) }
        } else {
            page = PageSheet(path: path)
        }
    }

    func pair(with raw: String) {
        let token = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard token.hasPrefix("hv_"), token.count > 20 else {
            pairError = "That doesn't look like a Haven pairing code. It starts with hv_."
            return
        }
        pairing = true
        pairError = nil
        HavenStore.saveToken(token)
        Task {
            do {
                _ = try await HavenAPI.snapshot()
                paired = true
                WidgetCenter.shared.reloadAllTimelines()
                Push.ask()
            } catch HavenAPIError.unauthorized {
                HavenStore.forget()
                pairError = "Haven didn't accept that code. Make a new one in Settings → iPhone app and widgets."
            } catch is URLError {
                // Saved anyway: the code is probably fine and the network isn't.
                paired = true
            } catch {
                HavenStore.forget()
                pairError = "Couldn't reach Haven with that code (\(error.localizedDescription)). Try again in a moment."
            }
            pairing = false
        }
    }

    func unpair() {
        HavenStore.forget()
        paired = false
        WidgetCenter.shared.reloadAllTimelines()
    }

    func refreshInBackground() {
        guard HavenStore.isPaired else { return }
        Task {
            do {
                _ = try await HavenAPI.snapshot()
                WidgetCenter.shared.reloadAllTimelines()
            } catch HavenAPIError.unauthorized {
                unpair() // unpaired from Haven's Settings
            } catch {}
        }
    }
}

struct RootView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        if model.paired {
            MainTabs()
        } else {
            PairView()
        }
    }
}

/// The Mac menu bar: jump between Haven's pages, Martha, reload.
struct MacCommands: Commands {
    var body: some Commands {
        CommandMenu("Go") {
            Button("Home") { AppModel.shared.open(path: "/") }.keyboardShortcut("1", modifiers: .command)
            Button("Tasks") { AppModel.shared.open(path: "/tasks") }.keyboardShortcut("2", modifiers: .command)
            Button("Calendar") { AppModel.shared.open(path: "/calendar") }.keyboardShortcut("3", modifiers: .command)
            Button("Health") { AppModel.shared.open(path: "/health") }.keyboardShortcut("4", modifiers: .command)
            Button("Money") { AppModel.shared.open(path: "/money") }.keyboardShortcut("5", modifiers: .command)
            Button("Life") { AppModel.shared.open(path: "/life") }.keyboardShortcut("6", modifiers: .command)
            Divider()
            Button("Ask Martha") { AppModel.shared.openMartha() }.keyboardShortcut("k", modifiers: .command)
            Button("Call Martha") { AppModel.shared.callMartha() }.keyboardShortcut("c", modifiers: [.command, .shift])
            Divider()
            Button("Reload") {
                let m = AppModel.shared
                m.macRoute = AppModel.Route(path: m.macPath)
            }.keyboardShortcut("r", modifiers: .command)
        }
    }
}
