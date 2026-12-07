import Foundation

/// Deep links the widgets use to open a page in the Haven app.
/// haven://open?path=/today · haven://martha · haven://pair?token=…&base=…
enum HavenLink {
    static func open(_ path: String) -> URL {
        var c = URLComponents()
        c.scheme = "haven"
        c.host = "open"
        c.queryItems = [URLQueryItem(name: "path", value: path)]
        return c.url!
    }

    static let home = open("/")
    static let today = open("/today")
    static let inbox = open("/inbox")
    static let health = open("/health")
    static let week = open("/week")
    static let martha = URL(string: "haven://martha")!
}
