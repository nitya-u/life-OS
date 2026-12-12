import SwiftUI

// MARK: Feed (GET/POST /api/app/calendar)

struct CalendarDay: Codable {
    var day: String
    var items: [Item]
    var workStart: Int
    var workEnd: Int

    struct Item: Codable, Identifiable, Hashable {
        var id: String
        var kind: String
        var title: String
        var startsAt: Date
        var endsAt: Date
        var allDay: Bool
        var lane: String
        var sub: String?
        var account: String?
        var others: Int
        var movable: Bool
        var declined: Bool
        enum CodingKeys: String, CodingKey {
            case id, kind, title, lane, sub, account, others, movable, declined
            case startsAt = "starts_at", endsAt = "ends_at", allDay = "all_day"
        }
    }
}

struct EventInsight: Codable {
    var title: String
    var location: String?
    var description: String?
    var joinUrl: String?
    var openUrl: String?
    var organiser: String?
    var business: String?
    var attendees: [Attendee]
    var mail: [Mail]
    var notes: Notes?
    var plan: Plan?
    struct Attendee: Codable, Hashable { var email: String?; var name: String?; var response: String? }
    struct Mail: Codable, Hashable { var subject: String; var summary: String?; var threadId: String }
    struct Notes: Codable { var title: String; var url: String?; var gist: String? }
    struct Plan: Codable { var reason: String?; var outcome: String?; var moved: String?; var tasks: [String] }
}

extension AppAPI {
    static func calendar(day: String) async throws -> CalendarDay {
        let (data, response) = try await HavenAPI.session.data(for: try HavenAPI.request("api/app/calendar", query: ["day": day]))
        try HavenAPI.check(response)
        return try decoder.decode(CalendarDay.self, from: data)
    }

    static func insight(_ item: CalendarDay.Item) async throws -> EventInsight? {
        let (data, response) = try await HavenAPI.session.data(for: try HavenAPI.request("api/app/calendar", query: ["kind": item.kind, "id": item.id]))
        try HavenAPI.check(response)
        struct Out: Decodable { var insight: EventInsight? }
        return try decoder.decode(Out.self, from: data).insight
    }

    /// Same as dragging on the web grid. Returns Haven's message ("Moved … to Tue 4:30 pm").
    static func move(_ item: CalendarDay.Item, to start: Date) async throws -> (ok: Bool, message: String) {
        try await move(kind: item.kind, id: item.id, start: start, end: start.addingTimeInterval(item.endsAt.timeIntervalSince(item.startsAt)))
    }

    static func move(kind: String, id: String, start: Date, end: Date) async throws -> (ok: Bool, message: String) {
        var r = try HavenAPI.request("api/app/calendar", method: "POST")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let iso = ISO8601DateFormatter()
        r.httpBody = try JSONSerialization.data(withJSONObject: ["kind": kind, "id": id, "starts_at": iso.string(from: start), "ends_at": iso.string(from: end)])
        r.timeoutInterval = 45
        let (data, response) = try await HavenAPI.session.data(for: r)
        try HavenAPI.check(response)
        struct Out: Decodable { var ok: Bool; var message: String }
        let o = try JSONDecoder().decode(Out.self, from: data)
        return (o.ok, o.message)
    }
}

// MARK: View

/// Native day view (12 Dec): every calendar plus Martha's blocks on a 24-hour grid.
/// Swipe or use the arrows to change day, tap an entry for who's coming and the meeting link,
/// press and drag to move it (15-minute steps).
struct CalendarDayView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var date = Date()
    @State private var feed: CalendarDay?
    @State private var loading = false
    @State private var picked: CalendarDay.Item?
    @State private var toast: String?
    @State private var drag: (id: String, offset: CGFloat)?

    private let hour: CGFloat = 56
    private static let ist = TimeZone(identifier: "Asia/Kolkata")!

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                header
                Divider()
                allDay
                ScrollViewReader { proxy in
                    ScrollView {
                        grid
                            .padding(.trailing, 12)
                    }
                    .onAppear { proxy.scrollTo(max(0, Calendar.current.component(.hour, from: Date()) - 1), anchor: .top) }
                    .onChange(of: feed?.day) { _, _ in proxy.scrollTo(max(0, (feed?.workStart ?? 540) / 60 - 1), anchor: .top) }
                }
            }
            .navigationTitle("Calendar")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
                ToolbarItem(placement: .primaryAction) { Button("Today") { date = Date() } }
            }
            .overlay(alignment: .bottom) { Toast(text: toast).animation(.spring, value: toast) }
            .sheet(item: $picked) { EventDetail(item: $0) }
            .gesture(DragGesture(minimumDistance: 40).onEnded { v in
                guard abs(v.translation.width) > abs(v.translation.height) * 2 else { return }
                date = Calendar.current.date(byAdding: .day, value: v.translation.width < 0 ? 1 : -1, to: date)!
            })
        }
        .task(id: ymd(date)) { await load() }
    }

    private var header: some View {
        HStack {
            Button { date = Calendar.current.date(byAdding: .day, value: -1, to: date)! } label: { Image(systemName: "chevron.left") }
                .keyboardShortcut(.leftArrow, modifiers: [])
            Spacer()
            VStack(spacing: 2) {
                Text(date.formatted(.dateTime.weekday(.wide).day().month(.wide))).font(.headline)
                if loading { ProgressView().controlSize(.mini) }
            }
            Spacer()
            Button { date = Calendar.current.date(byAdding: .day, value: 1, to: date)! } label: { Image(systemName: "chevron.right") }
                .keyboardShortcut(.rightArrow, modifiers: [])
        }
        .font(.title3)
        .padding(.horizontal)
        .padding(.vertical, 10)
    }

    @ViewBuilder private var allDay: some View {
        let items = feed?.items.filter(\.allDay) ?? []
        if !items.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(items) { i in
                        Button { picked = i } label: {
                            Text(i.title).font(.caption).lineLimit(1)
                                .padding(.horizontal, 8).padding(.vertical, 4)
                                .background(Lane.color(i.lane).opacity(0.18), in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal)
                .padding(.vertical, 6)
            }
            Divider()
        }
    }

    private var grid: some View {
        let items = (feed?.items ?? []).filter { !$0.allDay && !$0.declined }
        let cols = columns(items)
        return ZStack(alignment: .topLeading) {
            // Hour lines
            VStack(spacing: 0) {
                ForEach(0..<24, id: \.self) { h in
                    HStack(alignment: .top, spacing: 6) {
                        Text(label(h)).font(.caption2.monospacedDigit()).foregroundStyle(.secondary).frame(width: 44, alignment: .trailing).offset(y: -6)
                        VStack { Divider() }
                    }
                    .frame(height: hour, alignment: .top)
                    .background(inWork(h) ? Color.clear : Color.primary.opacity(0.03))
                    .id(h)
                }
            }
            GeometryReader { g in
                let width = g.size.width - 54
                ForEach(items) { i in
                    let c = cols[i.id] ?? (0, 1)
                    let colW = width / CGFloat(c.1)
                    block(i)
                        .frame(width: colW - 3, height: max(22, height(i)))
                        .offset(x: 54 + colW * CGFloat(c.0), y: top(i.startsAt) + (drag?.id == i.id ? drag!.offset : 0))
                        .zIndex(drag?.id == i.id ? 1 : 0)
                        .onTapGesture { picked = i }
                        .gesture(moveGesture(i), including: i.movable ? .all : .subviews)
                }
                if Calendar.current.isDateInToday(date) {
                    Rectangle().fill(Color.red).frame(width: width, height: 2).offset(x: 54, y: top(Date()))
                }
            }
        }
        .frame(height: hour * 24)
    }

    private func block(_ i: CalendarDay.Item) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(i.title).font(.caption.weight(.semibold)).lineLimit(2)
            if height(i) > 34 {
                Text("\(Fmt.time(i.startsAt)) – \(Fmt.time(i.endsAt))\(i.sub.map { " · \($0)" } ?? "")").font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .padding(4)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Lane.color(i.lane).opacity(i.kind == "block" ? 0.14 : 0.24), in: RoundedRectangle(cornerRadius: 6))
        .overlay(alignment: .leading) { RoundedRectangle(cornerRadius: 1.5).fill(Lane.color(i.lane)).frame(width: 3) }
        .overlay {
            if i.kind == "block" { RoundedRectangle(cornerRadius: 6).strokeBorder(Lane.color(i.lane).opacity(0.5), style: StrokeStyle(lineWidth: 1, dash: [3, 2])) }
        }
        .contentShape(Rectangle())
        .accessibilityLabel("\(i.title), \(Fmt.time(i.startsAt)) to \(Fmt.time(i.endsAt))")
    }

    /// Press, then drag: snaps to 15 minutes and moves it when you let go.
    private func moveGesture(_ i: CalendarDay.Item) -> some Gesture {
        LongPressGesture(minimumDuration: 0.35)
            .sequenced(before: DragGesture())
            .onChanged { v in
                if case .second(true, let d) = v { drag = (i.id, snap(d?.translation.height ?? 0)) }
            }
            .onEnded { v in
                guard case .second(true, let d) = v, let d else { drag = nil; return }
                let minutes = Double(snap(d.translation.height) / hour * 60)
                drag = nil
                guard minutes != 0 else { return }
                let to = i.startsAt.addingTimeInterval(minutes * 60)
                Task {
                    do {
                        let r = try await AppAPI.move(i, to: to)
                        show(r.message)
                    } catch {
                        show("That didn't go through. Try again.")
                    }
                    await load()
                }
            }
    }

    // MARK: Layout helpers

    private func snap(_ y: CGFloat) -> CGFloat { (y / (hour / 4)).rounded() * (hour / 4) }

    private func top(_ d: Date) -> CGFloat {
        let start = Calendar.current.startOfDay(for: date)
        return CGFloat(max(0, min(24 * 3600, d.timeIntervalSince(start))) / 3600) * hour
    }

    private func height(_ i: CalendarDay.Item) -> CGFloat { top(i.endsAt) - top(i.startsAt) }

    /// Side-by-side columns for overlapping entries: (column, columns in its cluster).
    private func columns(_ items: [CalendarDay.Item]) -> [String: (Int, Int)] {
        var out: [String: (Int, Int)] = [:]
        var cluster: [CalendarDay.Item] = []
        var ends: [Date] = []
        var clusterEnd = Date.distantPast
        func flush() {
            for c in cluster { out[c.id] = (out[c.id]!.0, ends.count) }
            cluster = []; ends = []
        }
        for i in items.sorted(by: { $0.startsAt < $1.startsAt }) {
            if i.startsAt >= clusterEnd { flush() }
            if let col = ends.firstIndex(where: { $0 <= i.startsAt }) { ends[col] = i.endsAt; out[i.id] = (col, 1) } else { ends.append(i.endsAt); out[i.id] = (ends.count - 1, 1) }
            cluster.append(i)
            clusterEnd = max(clusterEnd, i.endsAt)
        }
        flush()
        return out
    }

    private func inWork(_ h: Int) -> Bool {
        guard let f = feed else { return h >= 9 && h < 19 }
        return h * 60 >= f.workStart && h * 60 < f.workEnd
    }

    private func label(_ h: Int) -> String {
        var c = DateComponents(); c.hour = h
        return (Calendar.current.date(from: c) ?? Date()).formatted(.dateTime.hour())
    }

    private func ymd(_ d: Date) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = Self.ist
        let c = cal.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    private func load() async {
        loading = true
        defer { loading = false }
        if let f = try? await AppAPI.calendar(day: ymd(date)) { feed = f }
    }

    private func show(_ m: String) {
        toast = m
        Task {
            try? await Task.sleep(for: .seconds(3))
            if toast == m { toast = nil }
        }
    }
}

/// What's behind an entry: time, meeting link, who's coming, recent mail, last notes, or Martha's reason for a block.
private struct EventDetail: View {
    let item: CalendarDay.Item
    @State private var insight: EventInsight?
    @State private var loaded = false
    @Environment(\.openURL) private var openURL
    private let app = AppModel.shared

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text(item.title).font(.headline)
                    Label("\(Fmt.time(item.startsAt)) – \(Fmt.time(item.endsAt))", systemImage: "clock")
                    if let s = item.sub { Label(s, systemImage: "building.2") }
                    if let a = item.account { Label(a, systemImage: "envelope") }
                    if let join = insight?.joinUrl, let u = URL(string: join) {
                        Button { openURL(u) } label: { Label("Join meeting", systemImage: "video.fill") }
                    }
                    if let loc = insight?.location, !loc.isEmpty { Label(loc, systemImage: "mappin") }
                }
                if let p = insight?.plan {
                    Section("Martha's block") {
                        if let r = p.reason { Text(r) }
                        if let m = p.moved { Text(m).foregroundStyle(.secondary) }
                        ForEach(p.tasks, id: \.self) { Label($0, systemImage: "checklist") }
                    }
                }
                if let a = insight?.attendees, !a.isEmpty {
                    Section("Who's coming") {
                        ForEach(a, id: \.self) { p in
                            HStack {
                                Text(p.name ?? p.email ?? "Guest")
                                Spacer()
                                Text(p.response ?? "").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                if let m = insight?.mail, !m.isEmpty {
                    Section("Recent mail with them") {
                        ForEach(m, id: \.self) { x in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(x.subject).font(.subheadline)
                                if let s = x.summary { Text(s).font(.caption).foregroundStyle(.secondary).lineLimit(3) }
                            }
                        }
                    }
                }
                if let n = insight?.notes {
                    Section("Last meeting notes") {
                        Text(n.title).font(.subheadline)
                        if let g = n.gist { Text(g).font(.caption).foregroundStyle(.secondary) }
                    }
                }
                if let d = insight?.description, !d.isEmpty {
                    Section("Invite") { Text(d).font(.caption).foregroundStyle(.secondary).lineLimit(12) }
                }
                Section {
                    Button { app.openMartha(.init(prompt: "Prep me for \"\(item.title)\" at \(Fmt.time(item.startsAt)): who's coming, what's open with them, and what I should decide.", send: true)) } label: {
                        Label("Prep me with Martha", systemImage: "sparkles")
                    }
                }
                if !loaded { HStack { Spacer(); ProgressView(); Spacer() } }
            }
            .navigationBarTitleDisplayMode(.inline)
        }
        .presentationDetents([.medium, .large])
        .task {
            insight = try? await AppAPI.insight(item)
            loaded = true
        }
    }
}
