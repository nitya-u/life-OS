import SwiftUI
import WebKit

/// Haven itself, inside the app, so widget taps land in Haven rather than in Safari.
/// Signs in on its own with the device token (no magic-link email), and hands
/// other sites (Google sign-in, mail links) to Safari.
struct HavenWebView: UIViewRepresentable {
    let route: AppModel.Route
    /// In a native tab: hide the website's own header and tab bar (the app draws its own).
    var native = false

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.applicationNameForUserAgent = "HavenApp/1.0"
        if native {
            let js = "document.documentElement.classList.add('haven-native');"
            config.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.scrollView.contentInsetAdjustmentBehavior = .never // the page handles safe areas itself
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        web.scrollView.backgroundColor = .systemBackground

        let refresh = UIRefreshControl()
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.pulled(_:)), for: .valueChanged)
        web.scrollView.refreshControl = refresh

        context.coordinator.web = web
        context.coordinator.go(route)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        if context.coordinator.lastRoute != route.id { context.coordinator.go(route) }
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        weak var web: WKWebView?
        var lastRoute: UUID?
        private var pending: AppModel.Route?
        private var lastSignIn: Date?

        private var base: URL { HavenStore.baseURL }

        func go(_ route: AppModel.Route) {
            lastRoute = route.id
            pending = route
            load(route)
        }

        private func load(_ route: AppModel.Route) {
            guard var c = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return }
            let parts = route.path.split(separator: "?", maxSplits: 1).map(String.init)
            c.path = parts.first ?? "/"
            var items = parts.count > 1 ? (URLComponents(string: "?" + parts[1])?.queryItems ?? []) : []
            if route.openMartha { items.append(URLQueryItem(name: "martha", value: "1")) }
            c.queryItems = items.isEmpty ? nil : items
            if let url = c.url { web?.load(URLRequest(url: url)) }
        }

        @objc func pulled(_ sender: UIRefreshControl) {
            web?.reload()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { sender.endRefreshing() }
        }

        private func isHaven(_ url: URL) -> Bool {
            guard let h = url.host?.lowercased(), let b = base.host?.lowercased() else { return false }
            let strip = { (s: String) in s.hasPrefix("www.") ? String(s.dropFirst(4)) : s }
            return strip(h) == strip(b)
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .allow }
            let web = ["http", "https"].contains(url.scheme ?? "")
            if url.scheme == "haven" {
                await UIApplication.shared.open(url)
                return .cancel
            }
            if web && isHaven(url) { return .allow }
            if action.targetFrame?.isMainFrame == false, web || ["about", "blob", "data"].contains(url.scheme ?? "") {
                return .allow // embedded frames stay put
            }
            if ["about", "blob", "data"].contains(url.scheme ?? "") { return .allow }
            await UIApplication.shared.open(url) // Google sign-in, mailto:, tel:, other sites
            return .cancel
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard let url = webView.url, isHaven(url) else { return }
            if url.path.hasPrefix("/login") {
                signIn()
                return
            }
            // Just signed in and landed on Home: carry on to where the widget pointed.
            if let p = pending, url.path == "/", p.path != "/" || p.openMartha, url.query?.contains("martha") != true {
                pending = nil
                load(p)
                return
            }
            pending = nil
        }

        /// Haven sent us to /login: trade the device token for a one-time sign-in link.
        private func signIn() {
            if let t = lastSignIn, Date().timeIntervalSince(t) < 20 { return } // don't loop if it fails
            lastSignIn = Date()
            Task { @MainActor in
                do {
                    let link = try await HavenAPI.sessionLink()
                    web?.load(URLRequest(url: link))
                } catch HavenAPIError.unauthorized {
                    // Unpaired in Haven's Settings: go back to the pairing screen instead of a login page.
                    NotificationCenter.default.post(name: .havenUnpaired, object: nil)
                } catch {
                    // Network trouble: stay put; pulling down to refresh tries again.
                }
            }
        }

        // target="_blank" links: open in place if Haven, otherwise Safari.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url {
                if isHaven(url) { webView.load(action.request) } else { UIApplication.shared.open(url) }
            }
            return nil
        }

        // "Hold the mic to talk": Haven's own pages get the mic without a second prompt.
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
            decisionHandler(isHavenHost(origin.host) ? .grant : .prompt)
        }

        private func isHavenHost(_ host: String) -> Bool {
            guard let u = URL(string: "https://\(host)") else { return false }
            return isHaven(u)
        }
    }
}

extension Notification.Name {
    static let havenUnpaired = Notification.Name("HavenUnpaired")
}
