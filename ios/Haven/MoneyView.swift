import SwiftUI

/// The native Money tab (Phase 2): this month for you and Aishu. Spending is logged by telling Martha;
/// a fixed cost is ticked paid with one tap (swipe back to undo).
struct MoneyView: View {
    @EnvironmentObject var app: AppModel
    @StateObject private var model = FeedModel<MoneyFeed>(path: "api/app/money", key: "money")

    var body: some View {
        NavigationStack {
            List {
                Section {
                    AskRow(placeholder: "Tell Martha what you spent or received", lead: "Log this money item (expense or income; pick the category and which account; ask only if it's unclear):")
                }
                if let f = model.feed {
                    totals(f)
                    if f.toReview > 0 {
                        Section {
                            Button { app.page = .init(path: "/money/audit") } label: {
                                Label("\(f.toReview) statement line\(f.toReview == 1 ? "" : "s") waiting for you", systemImage: "doc.text.magnifyingglass")
                            }
                        }
                    }
                    bills(f)
                    categories(f)
                    recent(f)
                    goals(f)
                    Section {
                        Button { app.openMartha(.init(prompt: "How are we doing with money this month? Anything I should change?", send: true)) } label: {
                            Label("How are we doing?", systemImage: "sparkles")
                        }
                        Button { app.page = .init(path: "/money") } label: { Label("Full Money page", systemImage: "rectangle.stack") }
                    }
                } else if model.loading {
                    HStack { Spacer(); ProgressView(); Spacer() }.listRowBackground(Color.clear)
                } else if model.failed {
                    Text("Couldn't load Money. Pull down to try again.").foregroundStyle(.secondary)
                }
            }
            .listStyle(.insetGrouped)
            .refreshable { await model.load() }
            .navigationTitle("Money")
            .overlay(alignment: .bottom) { Toast(text: model.toast).animation(.spring, value: model.toast) }
        }
        .task { await model.load() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in Task { await model.load() } }
    }

    @ViewBuilder private func totals(_ f: MoneyFeed) -> some View {
        Section {
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: 14) {
                tile("Received", f.received, nil)
                tile("Left", f.left, f.left < 0 ? Palette.bad : Palette.good)
                tile("Fixed paid", f.fixedPaid, nil, sub: "\(f.paidCount) of \(f.dueCount) · \(Money.inr(f.fixedLeft, short: true)) to go")
                tile("Other spending", f.variable, nil)
            }
            .padding(.vertical, 4)
        } header: {
            Text(monthTitle(f.month))
        }
    }

    private func tile(_ title: String, _ v: Double, _ color: Color?, sub: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(Money.inr(v, short: true)).font(.title3.weight(.semibold).monospacedDigit()).foregroundStyle(color ?? Color.primary)
            if let sub { Text(sub).font(.caption2).foregroundStyle(.secondary) }
        }
    }

    @ViewBuilder private func bills(_ f: MoneyFeed) -> some View {
        if !f.bills.isEmpty {
            Section("Fixed costs this month") {
                ForEach(f.bills) { b in
                    HStack(spacing: 12) {
                        Button {
                            if let pid = b.paidId {
                                model.run("Marked unpaid.") { try await AppAPI.bill(unpay: pid) }
                            } else {
                                model.run("\(b.name) paid.") { try await AppAPI.bill(paid: b.id) }
                            }
                        } label: {
                            Image(systemName: b.paidId != nil ? "checkmark.circle.fill" : "circle")
                                .font(.system(size: 22))
                                .foregroundStyle(b.paidId != nil ? Palette.good : (b.overdue ? Palette.bad : Color.secondary))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(b.paidId != nil ? "Paid. Tap to undo" : "Mark paid")
                        VStack(alignment: .leading, spacing: 2) {
                            Text(b.name).strikethrough(b.paidId != nil, color: .secondary)
                            Text(billLine(b)).font(.caption).foregroundStyle(b.overdue && b.paidId == nil ? Palette.bad : Color.secondary)
                        }
                        Spacer()
                        Text(Money.inr(b.amount)).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
                    }
                }
            }
        }
    }

    private func billLine(_ b: MoneyFeed.Bill) -> String {
        if let p = b.paidOn { return "Paid \(day(p))" + (b.account.map { " · \($0)" } ?? "") }
        let due = b.due.map { (b.overdue ? "Overdue since " : "Due ") + day($0) } ?? "Due this month"
        return due + (b.account.map { " · \($0)" } ?? "")
    }

    @ViewBuilder private func categories(_ f: MoneyFeed) -> some View {
        if !f.categories.isEmpty {
            let top = f.categories.map(\.amount).max() ?? 1
            Section("Where it went") {
                ForEach(f.categories, id: \.self) { c in
                    Meter(title: c.name, value: Money.inr(c.amount), fraction: c.amount / max(1, top), color: Lane.color("team"))
                }
            }
        }
    }

    @ViewBuilder private func recent(_ f: MoneyFeed) -> some View {
        if !f.recent.isEmpty {
            Section("Recent spending") {
                ForEach(f.recent) { e in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(e.text).lineLimit(1)
                            Text([Fmt.when(e.at), who(e.who)].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Text(Money.inr(e.amount)).font(.subheadline.monospacedDigit())
                    }
                }
            }
        }
    }

    @ViewBuilder private func goals(_ f: MoneyFeed) -> some View {
        if !f.goals.isEmpty {
            Section("Goals") {
                ForEach(f.goals, id: \.self) { g in
                    Meter(title: g.name, value: "\(Money.inr(g.saved, short: true)) / \(Money.inr(g.target, short: true))", fraction: g.saved / max(1, g.target), color: Lane.color("goal"))
                }
            }
        }
    }

    private func who(_ w: String?) -> String? {
        switch w {
        case "partner": return "Aishu"
        case "joint": return "Joint"
        case "nitya": return "You"
        default: return nil
        }
    }

    private func day(_ ymd: String) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: String(ymd.prefix(10))) else { return ymd }
        return d.formatted(.dateTime.day().month(.abbreviated))
    }

    private func monthTitle(_ ym: String) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM"
        return f.date(from: ym)?.formatted(.dateTime.month(.wide).year()) ?? ym
    }
}
