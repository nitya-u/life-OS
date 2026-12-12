import Foundation
#if canImport(HealthKit)
import HealthKit
#endif

/// Apple Health (12 Dec). Reads daily steps and smart-scale weight / body fat and sends them to Haven;
/// writes each glass of water logged in Haven to Apple Health. Not on the Mac (no Health there).
enum HealthSync {
    #if canImport(HealthKit)
    private static let store = HKHealthStore()
    private static let steps = HKQuantityType(.stepCount)
    private static let mass = HKQuantityType(.bodyMass)
    private static let fat = HKQuantityType(.bodyFatPercentage)
    private static let water = HKQuantityType(.dietaryWater)
    #endif

    static var available: Bool {
        #if canImport(HealthKit) && !targetEnvironment(macCatalyst)
        return HKHealthStore.isHealthDataAvailable()
        #else
        return false
        #endif
    }

    /// iOS shows its Health permission sheet once; later calls return straight away.
    static func authorize() async -> Bool {
        #if canImport(HealthKit) && !targetEnvironment(macCatalyst)
        guard available else { return false }
        do {
            try await store.requestAuthorization(toShare: [water], read: [steps, mass, fat])
            return true
        } catch {
            return false
        }
        #else
        return false
        #endif
    }

    /// Last 7 days of steps and the latest weigh-in per day for 14 days, sent in one call. Quiet on failure.
    static func sync() async {
        #if canImport(HealthKit) && !targetEnvironment(macCatalyst)
        guard available, HavenStore.isPaired, await authorize() else { return }
        let cal = ist
        let today = cal.startOfDay(for: Date())
        var stepRows: [[String: Any]] = []
        for back in 0..<7 {
            guard let start = cal.date(byAdding: .day, value: -back, to: today), let end = cal.date(byAdding: .day, value: 1, to: start) else { continue }
            if let n = await sum(steps, unit: .count(), from: start, to: end), n > 0 {
                stepRows.append(["day": ymd(start), "steps": Int(n)])
            }
        }
        let since = cal.date(byAdding: .day, value: -14, to: today)!
        let weighIns = await samples(mass, since: since)
        let fats = await samples(fat, since: since)
        var byDay: [String: [String: Any]] = [:]
        for s in weighIns { // newest first: keep the latest of each day
            let d = ymd(s.endDate)
            if byDay[d] == nil { byDay[d] = ["day": d, "kg": s.quantity.doubleValue(for: .gramUnit(with: .kilo)), "fat": NSNull()] }
        }
        for s in fats {
            let d = ymd(s.endDate)
            if var row = byDay[d], row["fat"] is NSNull { row["fat"] = s.quantity.doubleValue(for: .percent()) * 100; byDay[d] = row }
        }
        guard !stepRows.isEmpty || !byDay.isEmpty else { return }
        do {
            var r = try HavenAPI.request("api/app/health/sync", method: "POST")
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = try JSONSerialization.data(withJSONObject: ["steps": stepRows, "weights": Array(byDay.values)])
            let (_, response) = try await HavenAPI.session.data(for: r)
            try HavenAPI.check(response)
        } catch {}
        #endif
    }

    /// A glass logged in Haven also lands in Apple Health.
    static func saveWater(ml: Int) {
        #if canImport(HealthKit) && !targetEnvironment(macCatalyst)
        guard available, ml > 0, store.authorizationStatus(for: water) == .sharingAuthorized else { return }
        let q = HKQuantity(unit: .literUnit(with: .milli), doubleValue: Double(ml))
        let now = Date()
        store.save(HKQuantitySample(type: water, quantity: q, start: now, end: now)) { _, _ in }
        #endif
    }

    #if canImport(HealthKit) && !targetEnvironment(macCatalyst)
    private static var ist: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Asia/Kolkata")!
        return c
    }

    private static func ymd(_ d: Date) -> String {
        let c = ist.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    private static func sum(_ type: HKQuantityType, unit: HKUnit, from: Date, to: Date) async -> Double? {
        await withCheckedContinuation { c in
            let pred = HKQuery.predicateForSamples(withStart: from, end: to)
            let q = HKStatisticsQuery(quantityType: type, quantitySamplePredicate: pred, options: .cumulativeSum) { _, stats, _ in
                c.resume(returning: stats?.sumQuantity()?.doubleValue(for: unit))
            }
            store.execute(q)
        }
    }

    private static func samples(_ type: HKQuantityType, since: Date) async -> [HKQuantitySample] {
        await withCheckedContinuation { c in
            let pred = HKQuery.predicateForSamples(withStart: since, end: nil)
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let q = HKSampleQuery(sampleType: type, predicate: pred, limit: 60, sortDescriptors: [sort]) { _, results, _ in
                c.resume(returning: (results as? [HKQuantitySample]) ?? [])
            }
            store.execute(q)
        }
    }
    #endif
}
