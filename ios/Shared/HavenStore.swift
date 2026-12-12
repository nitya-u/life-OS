import Foundation
import Security

/// Shared by the app and the widget extension through the App Group:
/// the device token (Keychain), the Haven address, and the last snapshot (cached for offline widgets).
enum HavenStore {
    static let appGroup: String = Bundle.main.object(forInfoDictionaryKey: "HavenAppGroup") as? String ?? "group.com.nityaumat.haven"
    static var defaults: UserDefaults { UserDefaults(suiteName: appGroup) ?? .standard }

    // MARK: Haven address

    static var baseURL: URL {
        if let s = defaults.string(forKey: "baseURL"), let u = URL(string: s) { return u }
        let s = Bundle.main.object(forInfoDictionaryKey: "HavenBaseURL") as? String ?? ""
        return URL(string: s.isEmpty ? "https://www.nityaumat.com" : s)!
    }

    static func setBaseURL(_ url: URL?) {
        if let url, url.scheme == "https" { defaults.set(url.absoluteString, forKey: "baseURL") }
    }

    // MARK: Device token (Keychain, shared with the widgets via the App Group)

    private static let account = "haven-device-token"

    static var token: String? {
        var q = keychainQuery()
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data, let s = String(data: d, encoding: .utf8) { return s }
        return defaults.string(forKey: account) // fallback if the Keychain group wasn't available
    }

    static var isPaired: Bool { token != nil }

    static func saveToken(_ token: String) {
        SecItemDelete(keychainQuery() as CFDictionary)
        var q = keychainQuery()
        q[kSecValueData as String] = Data(token.utf8)
        // Widgets refresh while the phone is locked, so the token must be readable after first unlock.
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        if SecItemAdd(q as CFDictionary, nil) != errSecSuccess {
            defaults.set(token, forKey: account)
        } else {
            defaults.removeObject(forKey: account)
        }
    }

    static func forget() {
        SecItemDelete(keychainQuery() as CFDictionary)
        defaults.removeObject(forKey: account)
        defaults.removeObject(forKey: "snapshot")
    }

    private static func keychainQuery() -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "com.nityaumat.haven",
            kSecAttrAccount as String: account,
            kSecAttrAccessGroup as String: appGroup,
        ]
    }

    // MARK: Cached snapshot

    static var cachedSnapshot: HavenSnapshot? {
        guard let d = defaults.data(forKey: "snapshot") else { return nil }
        return try? HavenSnapshot.decoder.decode(HavenSnapshot.self, from: d)
    }

    static func cache(_ s: HavenSnapshot) {
        if let d = try? HavenSnapshot.encoder.encode(s) { defaults.set(d, forKey: "snapshot") }
    }
}

enum HavenAPIError: Error { case notPaired, unauthorized, server(Int), badResponse }

enum HavenAPI {
    static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 15
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: c)
    }()

    static func request(_ path: String, method: String = "GET") throws -> URLRequest {
        guard let token = HavenStore.token else { throw HavenAPIError.notPaired }
        var r = URLRequest(url: HavenStore.baseURL.appendingPathComponent(path))
        r.httpMethod = method
        r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }

    /// Same, with a query string (appendingPathComponent would escape a "?" in the path).
    static func request(_ path: String, query: [String: String], method: String = "GET") throws -> URLRequest {
        var r = try request(path, method: method)
        if let url = r.url, var c = URLComponents(url: url, resolvingAgainstBaseURL: false) {
            c.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
            r.url = c.url
        }
        return r
    }

    static func check(_ response: URLResponse) throws {
        guard let http = response as? HTTPURLResponse else { throw HavenAPIError.badResponse }
        if http.statusCode == 401 { throw HavenAPIError.unauthorized }
        if !(200..<300).contains(http.statusCode) { throw HavenAPIError.server(http.statusCode) }
    }

    /// Fetches the widget feed and caches it for the widgets.
    static func snapshot() async throws -> HavenSnapshot {
        let (data, response) = try await session.data(for: try request("api/widget"))
        try check(response)
        let s = try HavenSnapshot.decoder.decode(HavenSnapshot.self, from: data)
        HavenStore.cache(s)
        return s
    }

    /// A one-time sign-in link for the app's web view (no email involved).
    static func sessionLink() async throws -> URL {
        let (data, response) = try await session.data(for: try request("api/widget/session", method: "POST"))
        try check(response)
        struct Body: Decodable { var url: String }
        guard let url = URL(string: try JSONDecoder().decode(Body.self, from: data).url) else { throw HavenAPIError.badResponse }
        return url
    }
}
