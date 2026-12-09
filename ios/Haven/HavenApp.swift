import SwiftUI
import WidgetKit

@main
struct HavenApp: App {
    @StateObject private var model = AppModel()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .onOpenURL { model.handle($0) }
        }
        .onChange(of: phase) { _, now in
            switch now {
            case .active: model.refreshInBackground()
            case .background: WidgetCenter.shared.reloadAllTimelines()
            default: break
            }
        }
    }
}

@MainActor
final class AppModel: ObservableObject {
    @Published var paired = HavenStore.isPaired
    @Published var pairError: String?
    @Published var pairing = false
    /// The Haven page the web view should show next (set by widget taps).
    @Published var route: Route = .init(path: "/")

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
            route = .init(path: "/", openMartha: true)
        case "open":
            let path = q("path") ?? "/"
            route = .init(path: path.hasPrefix("/") ? path : "/")
        default:
            break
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
            HavenWebView(route: model.route)
                .ignoresSafeArea()
        } else {
            PairView()
        }
    }
}
