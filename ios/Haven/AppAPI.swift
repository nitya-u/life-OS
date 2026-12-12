import Foundation

// MARK: Work tab feed (GET /api/app/work)

struct WorkFeed: Codable {
    var generatedAt: Date
    var today: [WorkTask]
    var plateCount: Int
    var later: [WorkTask]
    var sort: [WorkTask]
    var replies: [ReplyItem]
    var team: [WorkTask]
    var suggestions: [HandoffSuggestion]
    var people: [Person]
    var defaultPersonId: String?
}

struct WorkTask: Codable, Identifiable, Hashable {
    var id: String
    var title: String
    var details: String?
    var quote: String?
    var business: String?
    var source: String
    var account: String?
    var url: String?
    var dueAt: Date?
    var overdue: Bool
    var createdAt: Date
    var withPerson: String?
    var suggestedId: String?
    var update: TaskUpdate?

    struct TaskUpdate: Codable, Hashable {
        var by: String?
        var text: String
        var at: Date?
    }
}

struct ReplyItem: Codable, Identifiable, Hashable {
    var id: String
    var subject: String
    var summary: String?
    var source: String
    var account: String?
    var business: String?
    var at: Date?
}

struct HandoffSuggestion: Codable, Identifiable, Hashable {
    var id: String
    var reason: String
    var taskId: String
    var title: String
    var personId: String
    var person: String
}

struct Person: Codable, Identifiable, Hashable {
    var id: String
    var name: String
    var first: String { name.split(separator: " ").first.map(String.init) ?? name }
}

// MARK: Calls

enum AppAPI {
    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { dec in
            let s = try dec.singleValueContainer().decode(String.self)
            // Postgres sends microseconds ("…48.954298+00:00"); drop the fraction if the formatter balks.
            let trimmed = s.replacingOccurrences(of: #"\.\d+"#, with: "", options: .regularExpression)
            if let date = ISO.frac.date(from: s) ?? ISO.plain.date(from: s) ?? ISO.plain.date(from: trimmed) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: dec.codingPath, debugDescription: "Bad date \(s)"))
        }
        return d
    }()

    private enum ISO {
        static let frac: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
        static let plain = ISO8601DateFormatter()
    }

    static func work() async throws -> WorkFeed {
        let (data, response) = try await HavenAPI.session.data(for: try HavenAPI.request("api/app/work"))
        try HavenAPI.check(response)
        let feed = try decoder.decode(WorkFeed.self, from: data)
        if let enc = try? JSONEncoder().encode(CachedWork(data: data)) { HavenStore.defaults.set(enc, forKey: "work") }
        return feed
    }

    /// The last Work feed, so the tab opens instantly (and offline) while it refreshes.
    static var cachedWork: WorkFeed? {
        guard let enc = HavenStore.defaults.data(forKey: "work"), let c = try? JSONDecoder().decode(CachedWork.self, from: enc) else { return nil }
        return try? decoder.decode(WorkFeed.self, from: c.data)
    }

    private struct CachedWork: Codable { var data: Data }

    struct Act: Encodable {
        var kind: String
        var id: String
        var action: String
        var personId: String?
        var brief: String?
        var clear: String?
        var why: String?
        var ml: Int?
        var response: String?
    }

    /// One tap from the Work tab. Returns Haven's note (e.g. "Sent to Asha on Slack."), if any.
    @discardableResult
    static func act(_ a: Act) async throws -> String {
        var r = try HavenAPI.request("api/app/act", method: "POST")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONEncoder().encode(a)
        r.timeoutInterval = 60 // a hand-off writes to ClickUp and Slack
        let (data, response) = try await HavenAPI.session.data(for: r)
        try HavenAPI.check(response)
        struct Out: Decodable { var note: String? }
        return (try? JSONDecoder().decode(Out.self, from: data).note) ?? ""
    }

    static func registerPush(token: String, sandbox: Bool) async throws {
        var r = try HavenAPI.request("api/app/push", method: "POST")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONSerialization.data(withJSONObject: ["token": token, "sandbox": sandbox])
        let (_, response) = try await HavenAPI.session.data(for: r)
        try HavenAPI.check(response)
    }

    /// The "Drank a glass" button on a water notification.
    static func logWater(ml: Int) async throws {
        var r = try HavenAPI.request("api/app/water", method: "POST")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONSerialization.data(withJSONObject: ["ml": ml])
        let (_, response) = try await HavenAPI.session.data(for: r)
        try HavenAPI.check(response)
        HealthSync.saveWater(ml: ml)
    }

    // MARK: Martha

    enum ChatEvent { case text(String), step(String), done(String) }

    struct Turn: Codable, Equatable { var role: String; var text: String }

    /// Streams Martha's reply: her words as she writes them, a short line per look-up, then the final reply.
    static func chat(history: [Turn], conversation: UUID, task: String? = nil, deep: Bool = false) -> AsyncThrowingStream<ChatEvent, Error> {
        AsyncThrowingStream { cont in
            let job = Task {
                do {
                    var r = try HavenAPI.request("api/app/chat", method: "POST")
                    r.setValue("application/json", forHTTPHeaderField: "Content-Type")
                    r.timeoutInterval = 300
                    var body: [String: Any] = [
                        "history": history.map { ["role": $0.role, "text": $0.text] },
                        "stream": true,
                        "page": "/ (Haven iPhone app)",
                        "conversation": conversation.uuidString.lowercased(),
                        "deep": deep,
                    ]
                    if let task { body["task"] = task }
                    r.httpBody = try JSONSerialization.data(withJSONObject: body)
                    let (bytes, response) = try await URLSession.shared.bytes(for: r)
                    try HavenAPI.check(response)
                    for try await line in bytes.lines {
                        guard let d = line.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let t = o["t"] as? String else { continue }
                        switch t {
                        case "text": cont.yield(.text(o["v"] as? String ?? ""))
                        case "step": cont.yield(.step(o["v"] as? String ?? ""))
                        case "done": cont.yield(.done(o["reply"] as? String ?? ""))
                        default: break
                        }
                    }
                    cont.finish()
                } catch {
                    cont.finish(throwing: error)
                }
            }
            cont.onTermination = { _ in job.cancel() }
        }
    }
}
