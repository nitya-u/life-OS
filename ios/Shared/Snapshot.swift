import Foundation

/// Mirrors `WidgetSnapshot` in src/lib/widget/snapshot.ts (GET /api/widget).
struct HavenSnapshot: Codable, Equatable {
    struct Brief: Codable, Equatable { var headline: String?; var focus: String? }
    struct Event: Codable, Equatable, Identifiable {
        var id: String
        var title: String
        var start: Date
        var end: Date
        var lane: String
        var kind: String
        var sub: String?
    }
    struct WaitingItem: Codable, Equatable { var title: String; var who: String?; var business: String?; var since: Date?; var kind: String }
    struct Waiting: Codable, Equatable { var count: Int; var items: [WaitingItem] }
    struct TaskItem: Codable, Equatable, Identifiable { var id: String; var title: String; var business: String?; var lane: String; var due: Date? }
    struct Health: Codable, Equatable {
        var day: String
        var isToday: Bool
        var recovery: Double?
        var hrv: Double?
        var restingHr: Double?
        var sleepHours: Double?
        var strain: Double?
    }
    struct Balance: Codable, Equatable { var lane: String; var label: String; var planned: Double; var actual: Double; var target: Double? }
    struct Water: Codable, Equatable { var ml: Double; var targetMl: Double }

    var v: Int
    var generatedAt: Date
    var greeting: String
    var brief: Brief?
    var events: [Event]
    var waiting: Waiting
    var tasks: [TaskItem]
    var health: Health?
    var balance: [Balance]
    var water: Water?

    /// Events that haven't finished at `now`, soonest first.
    func upcoming(at now: Date) -> [Event] { events.filter { $0.end > now }.sorted { $0.start < $1.start } }

    /// Recovery only counts if it's today's.
    var todayRecovery: Double? { health?.isToday == true ? health?.recovery : nil }

    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let s = try decoder.singleValueContainer().decode(String.self)
            if let date = HavenSnapshot.isoFrac.date(from: s) ?? HavenSnapshot.iso.date(from: s) { return date }
            // Postgres timestamps can come back as "2026-12-07 10:00:00+00".
            let pg = s.replacingOccurrences(of: " ", with: "T")
            if let date = HavenSnapshot.isoFrac.date(from: pg) ?? HavenSnapshot.iso.date(from: pg) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Bad date \(s)"))
        }
        return d
    }()

    static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .custom { date, encoder in
            var c = encoder.singleValueContainer()
            try c.encode(HavenSnapshot.isoFrac.string(from: date))
        }
        return e
    }()

    private static let isoFrac: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let iso = ISO8601DateFormatter()
}

extension HavenSnapshot {
    /// Used by widget previews and the gallery before the first real fetch.
    static let sample: HavenSnapshot = {
        let now = Date()
        func at(_ minutes: Double) -> Date { now.addingTimeInterval(minutes * 60) }
        return HavenSnapshot(
            v: 1, generatedAt: now, greeting: "Good morning",
            brief: .init(headline: "Two people are waiting on you; clear them before the Sherpa review.", focus: "Ship the Prospicience proposal"),
            events: [
                .init(id: "1", title: "Sherpa weekly review", start: at(25), end: at(85), lane: "team", kind: "event", sub: "Social Sherpa"),
                .init(id: "2", title: "Deep work: proposal", start: at(120), end: at(210), lane: "goal", kind: "block", sub: "Planned"),
                .init(id: "3", title: "Strength training", start: at(300), end: at(360), lane: "fitness", kind: "block", sub: "Planned"),
                .init(id: "4", title: "Dinner with family", start: at(540), end: at(630), lane: "family", kind: "event", sub: "Personal"),
            ],
            waiting: .init(count: 4, items: [
                .init(title: "Approve October vendor payout", who: "Rahela", business: "Social Sherpa", since: at(-600), kind: "reply"),
                .init(title: "Sign off brand deck", who: nil, business: "Aeries Studio", since: at(-1500), kind: "task"),
            ]),
            tasks: [
                .init(id: "a", title: "Send revised quote to client", business: "Prospicience", lane: "team", due: at(300)),
                .init(id: "b", title: "Outline Q1 goals", business: "Personal", lane: "goal", due: nil),
                .init(id: "c", title: "Renew car insurance", business: "Personal", lane: "admin", due: at(2880)),
            ],
            health: .init(day: "", isToday: true, recovery: 72, hrv: 64, restingHr: 54, sleepHours: 7.4, strain: 9.8),
            balance: [
                .init(lane: "team", label: "Team", planned: 18, actual: 12, target: 20),
                .init(lane: "goal", label: "Goals", planned: 8, actual: 5, target: 10),
                .init(lane: "fitness", label: "Fitness", planned: 5, actual: 3, target: 5),
                .init(lane: "family", label: "Family", planned: 10, actual: 7, target: 12),
                .init(lane: "admin", label: "Admin", planned: 3, actual: 2, target: 3),
            ],
            water: .init(ml: 1500, targetMl: 3500)
        )
    }()
}
