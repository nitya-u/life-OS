import Foundation

// MARK: Health tab feed (GET /api/app/health)

struct HealthFeed: Codable {
    var day: String
    var vitals: Vitals
    var water: Water
    var food: Food
    var training: Training
    var weight: Weight
    var week: [WeekDay]
    var goal: String?
    var review: String?
    var days: [VitalDay]?
    var sleepNeed: Double?
    var martha: String?

    struct Vitals: Codable { var recovery: Double?; var sleepHours: Double?; var sleepPerf: Double?; var strain: Double?; var hrv: Double?; var restingHr: Double?; var steps: Double?; var scored: Bool; var day: String? }
    struct Water: Codable { var ml: Int; var targetMl: Int; var glassMl: Int; var glasses: Int; var goalGlasses: Int }
    struct Food: Codable { var kcal: Int; var kcalTarget: Int; var protein: Int; var proteinTarget: Int; var meals: [Meal] }
    struct Meal: Codable, Identifiable { var id: String; var at: Date; var text: String; var kcal: Double? }
    struct Training: Codable { var today: String?; var gym: Int; var gymGoal: Int; var sport: Int; var sportGoal: Int; var active: Bool; var recent: [Workout] }
    struct Workout: Codable, Hashable { var day: String; var kind: String; var minutes: Double? }
    struct Weight: Codable { var latest: Double?; var start: Double?; var target: Double?; var points: [Point] }
    struct Point: Codable, Hashable { var day: String; var kg: Double }
    struct WeekDay: Codable, Hashable { var day: String; var kcal: Int; var burned: Int?; var waterMl: Int; var recovery: Double? }
}

// MARK: Money tab feed (GET /api/app/money)

struct MoneyFeed: Codable {
    var month: String
    var received: Double
    var fixedPaid: Double
    var fixedLeft: Double
    var paidCount: Int
    var dueCount: Int
    var variable: Double
    var left: Double
    var invested: Double
    var toReview: Int
    var bills: [Bill]
    var categories: [Category]
    var recent: [Spend]
    var goals: [Goal]

    struct Bill: Codable, Identifiable, Hashable { var id: String; var name: String; var amount: Double; var due: String?; var overdue: Bool; var paidId: String?; var paidOn: String?; var account: String? }
    struct Category: Codable, Hashable { var name: String; var amount: Double }
    struct Spend: Codable, Identifiable, Hashable { var id: String; var text: String; var amount: Double; var at: Date; var who: String? }
    struct Goal: Codable, Hashable { var name: String; var target: Double; var saved: Double; var by: String? }
}

extension AppAPI {
    /// GET a feed, keeping the last copy so the tab opens instantly (and offline).
    static func feed<T: Decodable>(_ path: String, cacheKey: String) async throws -> T {
        let (data, response) = try await HavenAPI.session.data(for: try HavenAPI.request(path))
        try HavenAPI.check(response)
        let out = try decoder.decode(T.self, from: data)
        HavenStore.defaults.set(data, forKey: cacheKey)
        return out
    }

    static func cached<T: Decodable>(_ cacheKey: String) -> T? {
        guard let data = HavenStore.defaults.data(forKey: cacheKey) else { return nil }
        return try? decoder.decode(T.self, from: data)
    }

    /// A glass of water, or take back today's last one.
    static func water(add ml: Int?) async throws {
        try await act(Act(kind: "water", id: "-", action: ml == nil ? "undo" : "add", ml: ml))
        if let ml { HealthSync.saveWater(ml: ml) }
    }

    /// Tick a fixed cost as paid (full amount, today, its usual account), or untick a payment.
    static func bill(paid recurringId: String) async throws { try await act(Act(kind: "bill", id: recurringId, action: "paid")) }
    static func bill(unpay paymentId: String) async throws { try await act(Act(kind: "bill", id: paymentId, action: "unpaid")) }
}

/// Shared shape for the Health and Money tabs: cached feed, refresh, a short toast.
@MainActor
final class FeedModel<T: Decodable>: ObservableObject {
    @Published var feed: T?
    @Published var loading = false
    @Published var toast: String?
    @Published var failed = false
    private let path: String
    private let key: String

    init(path: String, key: String) {
        self.path = path
        self.key = key
        feed = AppAPI.cached(key)
    }

    func load() async {
        loading = true
        defer { loading = false }
        do {
            feed = try await AppAPI.feed(path, cacheKey: key)
            failed = false
        } catch {
            failed = feed == nil
        }
    }

    /// Runs a tap, says so, then reloads.
    func run(_ message: String, _ work: @escaping () async throws -> Void) {
        Task {
            do {
                try await work()
                show(message)
            } catch {
                show("That didn't go through. Try again.")
            }
            await load()
        }
    }

    func show(_ message: String) {
        toast = message
        Task {
            try? await Task.sleep(for: .seconds(2.5))
            if toast == message { toast = nil }
        }
    }
}

enum Money {
    static func inr(_ v: Double, short: Bool = false) -> String {
        if short, abs(v) >= 100_000 { return "₹" + String(format: "%.1fL", v / 100_000) }
        if short, abs(v) >= 1000 { return "₹" + String(format: "%.1fk", v / 1000) }
        return "₹" + v.formatted(.number.precision(.fractionLength(0)).locale(Locale(identifier: "en_IN")))
    }
}

// MARK: Life tab feed (GET /api/app/life)

struct LifeFeed: Codable {
    var partner: String?
    var requests: [Request]
    var shared: Shared
    var records: [Record]
    var journal: [Entry]
    var notes: [Note]

    struct Request: Codable, Identifiable, Hashable { var id: String; var body: String; var kind: String?; var status: String; var due: String?; var at: Date }
    struct Shared: Codable { var you: Double; var partner: Double; var joint: Double }
    struct Record: Codable, Identifiable, Hashable { var id: String; var title: String; var provider: String?; var keptIn: String?; var renews: String?; var soon: Bool; var shared: Bool }
    struct Entry: Codable, Identifiable, Hashable { var id: String; var at: Date; var body: String; var mood: Int? }
    struct Note: Codable, Identifiable, Hashable { var id: String; var body: String; var at: Date; var business: String? }
}

extension AppAPI {
    /// Answer one of Aishu's requests: "accepted" (on it), "done" or "declined".
    static func answer(request id: String, _ status: String, reply: String? = nil) async throws {
        try await act(Act(kind: "request", id: id, action: status, response: reply))
    }
}
