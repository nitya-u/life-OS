import SwiftUI
import UserNotifications

/// Martha's notifications in the native app (Apple Push), replacing the website's web push on this phone.
enum Push {
    /// Asks once, right after pairing. Later launches just re-register (tokens can change).
    static func ask() {
        Task {
            let granted = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            if granted { await MainActor.run { UIApplication.shared.registerForRemoteNotifications() } }
        }
    }

    static func registerIfAllowed() {
        guard HavenStore.isPaired else { return }
        Task {
            let settings = await UNUserNotificationCenter.current().notificationSettings()
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral:
                await MainActor.run { UIApplication.shared.registerForRemoteNotifications() }
            case .notDetermined:
                ask()
            default:
                break
            }
        }
    }

    static func send(token: Data) {
        let hex = token.map { String(format: "%02x", $0) }.joined()
        #if DEBUG
        let sandbox = true // installed from Xcode
        #else
        let sandbox = false // TestFlight / App Store
        #endif
        Task { try? await AppAPI.registerPush(token: hex, sandbox: sandbox) }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        PushActions.register()
        Refresh.register()
        return true
    }

    // Home-screen quick action (press and hold the Haven icon → Call Martha).
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        if let item = options.shortcutItem { QuickAction.pending = item.type }
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = SceneDelegate.self
        return config
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Push.send(token: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        print("push registration failed", error)
    }

    // Show Martha's notifications even while the app is open.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound, .list]
    }

    // Tapping one opens the page it's about; a button (Done, Paid, a glass...) acts without opening Haven.
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        if await PushActions.handle(response.actionIdentifier, info: info) { return }
        let path = info["url"] as? String ?? "/"
        await MainActor.run { AppModel.shared.open(path: path.hasPrefix("/") ? path : "/") }
    }

    // A silent push from Haven ("something changed"): refresh widgets and the cached tabs.
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any]) async -> UIBackgroundFetchResult {
        await Refresh.run() ? .newData : .failed
    }
}

/// Quick actions on the app icon. Cold launch leaves the action in `pending` until the app is up.
enum QuickAction {
    static let call = "com.nityaumat.haven.call"
    @MainActor static var pending: String?

    @MainActor static func run(_ type: String) {
        if type == call { AppModel.shared.callMartha() }
    }

    @MainActor static func runPending() {
        guard let type = pending else { return }
        pending = nil
        // Give the tabs a moment to appear before the call sheet opens.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { run(type) }
    }
}

final class SceneDelegate: NSObject, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        #if targetEnvironment(macCatalyst)
        // Fits a 13" MacBook Air with room to spare; grows to fill a 24" display.
        if let ws = scene as? UIWindowScene {
            ws.sizeRestrictions?.minimumSize = CGSize(width: 900, height: 620)
            ws.titlebar?.titleVisibility = .hidden
        }
        #endif
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        Task { @MainActor in QuickAction.run(shortcutItem.type) }
        completionHandler(true)
    }
}
