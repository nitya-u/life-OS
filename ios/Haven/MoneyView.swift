import SwiftUI

/// The native Money tab (Phase 2): this month for you and Aishu. Spending is logged by telling Martha;
/// a fixed cost is ticked paid with one tap (swipe back to undo).
struct MoneyView: View {
    @EnvironmentObject var app: AppModel
    @StateObject private var model = FeedModel<MoneyFeed>(path: "api/app/money", key: "money")

    var body: some View {
        HvScreen(title: "Money", refresh: { await model.load() }) { width in
            HvAskBox(placeholder: "Tell Martha what you spent or received", lead: "Log this money item (expense or income; pick the category and which account; ask only if it's unclear):")
            if let f = model.feed {
                if width >= HV.z(760) {
                    HStack(alignment: .top, spacing: HV.z(14)) {
                        VStack(spacing: HV.z(14)) { hero(f); bills(f) }.frame(maxWidth: .infinity)
                        VStack(spacing: HV.z(14)) { categories(f); recent(f); goals(f); askCard }.frame(maxWidth: .infinity)
                    }
                } else {
                    hero(f)
                    bills(f)
                    categories(f)
                    recent(f)
                    goals(f)
                    askCard
                }
            } else if model.loading {
                ProgressView().frame(maxWidth: .infinity).padding(.top, HV.z(80))
            } else if model.failed {
                Text("Couldn't load Money. Pull down to try again.").font(HV.text(14)).foregroundStyle(HV.muted)
            }
        }
        .overlay(alignment: .bottom) { Toast(text: model.toast).animation(.spring, value: model.toast) }
        .task { await model.load() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in Task { await model.load() } }
    }

    // MARK: This month

    private func hero(_ f: MoneyFeed) -> some View {
        let total = max(1, f.received, f.fixedPaid + f.variable)
        return VStack(alignment: .leading, spacing: HV.z(14)) {
            HvLabel(monthTitle(f.month))
            VStack(alignment: .leading, spacing: HV.z(2)) {
                Text("Left this month").font(HV.text(13)).foregroundStyle(HV.muted)
                Text(Money.inr(f.left)).font(HV.big(34)).foregroundStyle(f.left < 0 ? HV.bad : HV.ink)
            }
            // Where the month's money is: fixed paid, other spending, what's left.
            GeometryReader { g in
                HStack(spacing: HV.z(2)) {
                    seg(f.fixedPaid / total, HV.goal, g.size.width)
                    seg(f.variable / total, HV.strain, g.size.width)
                    seg(max(0, f.left) / total, HV.good, g.size.width)
                    Spacer(minLength: HV.z(0))
                }
            }
            .frame(height: HV.z(8))
            .background(HV.line, in: Capsule())
            .clipShape(Capsule())
            LazyVGrid(columns: [GridItem(.flexible(), spacing: HV.z(10)), GridItem(.flexible(), spacing: HV.z(10))], alignment: .leading, spacing: HV.z(10)) {
                stat("Received", f.received, dot: nil)
                stat("Fixed paid", f.fixedPaid, dot: HV.goal, sub: "\(f.paidCount) of \(f.dueCount) · \(Money.inr(f.fixedLeft, short: true)) to go")
                stat("Other spending", f.variable, dot: HV.strain)
                stat("Invested", f.invested, dot: nil)
            }
            if f.toReview > 0 {
                HvPill("\(f.toReview) statement line\(f.toReview == 1 ? "" : "s") to check", icon: "doc.text.magnifyingglass") {
                    app.openMartha(.init(prompt: "Walk me through the \(f.toReview) statement lines waiting for review, one at a time.", send: true))
                }
            }
        }
        .hvCard(padding: 16)
    }

    private func seg(_ fraction: Double, _ color: Color, _ width: CGFloat) -> some View {
        Rectangle().fill(color).frame(width: max(0, min(1, fraction)) * width)
    }

    private func stat(_ title: String, _ v: Double, dot: Color?, sub: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: HV.z(3)) {
            HStack(spacing: HV.z(5)) {
                if let dot { Dot(color: dot, size: HV.z(7)) }
                Text(title).font(HV.text(12)).foregroundStyle(HV.muted)
            }
            Text(Money.inr(v, short: true)).font(HV.big(18)).foregroundStyle(HV.ink)
            if let sub { Text(sub).font(HV.text(11)).foregroundStyle(HV.faint).lineLimit(1) }
        }
        .padding(HV.z(10))
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(HV.surface, in: RoundedRectangle(cornerRadius: HV.z(10)))
    }

    // MARK: Fixed costs

    @ViewBuilder private func bills(_ f: MoneyFeed) -> some View {
        if !f.bills.isEmpty {
            VStack(alignment: .leading, spacing: HV.z(10)) {
                HStack {
                    HvLabel("Fixed costs")
                    Spacer()
                    Text("\(f.paidCount) of \(f.dueCount) paid").font(HV.text(12)).foregroundStyle(HV.muted)
                }
                HvBar(fraction: Double(f.paidCount) / Double(max(1, f.dueCount)), color: HV.good, height: HV.z(4))
                ForEach(f.bills) { b in
                    HStack(spacing: HV.z(12)) {
                        Button {
                            if let pid = b.paidId {
                                model.run("Marked unpaid.") { try await AppAPI.bill(unpay: pid) }
                            } else {
                                model.run("\(b.name) paid.") { try await AppAPI.bill(paid: b.id) }
                            }
                        } label: {
                            Image(systemName: b.paidId != nil ? "checkmark.circle.fill" : "circle")
                                .font(.system(size: HV.z(21)))
                                .foregroundStyle(b.paidId != nil ? HV.good : (b.overdue ? HV.bad : HV.faint))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(b.paidId != nil ? "Paid. Tap to undo" : "Mark paid")
                        VStack(alignment: .leading, spacing: HV.z(2)) {
                            Text(b.name).font(HV.text(14)).foregroundStyle(b.paidId != nil ? HV.muted : HV.ink).strikethrough(b.paidId != nil, color: HV.muted)
                            Text(billLine(b)).font(HV.text(12)).foregroundStyle(b.overdue && b.paidId == nil ? HV.bad : HV.faint)
                        }
                        Spacer()
                        Text(Money.inr(b.amount)).font(HV.text(13).monospacedDigit()).foregroundStyle(HV.muted)
                    }
                    .padding(.vertical, HV.z(2))
                }
            }
            .hvCard()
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
            VStack(alignment: .leading, spacing: HV.z(12)) {
                HvLabel("Where it went")
                ForEach(f.categories, id: \.self) { c in
                    HvMeter(title: c.name, value: Money.inr(c.amount), fraction: c.amount / max(1, top), color: HV.strain)
                }
            }
            .hvCard()
        }
    }

    @ViewBuilder private func recent(_ f: MoneyFeed) -> some View {
        if !f.recent.isEmpty {
            VStack(alignment: .leading, spacing: HV.z(10)) {
                HvLabel("Recent spending")
                ForEach(f.recent) { e in
                    HStack(alignment: .firstTextBaseline) {
                        VStack(alignment: .leading, spacing: HV.z(2)) {
                            Text(e.text).font(HV.text(14)).foregroundStyle(HV.ink).lineLimit(1)
                            Text([Fmt.when(e.at), who(e.who)].compactMap { $0 }.joined(separator: " · ")).font(HV.text(12)).foregroundStyle(HV.faint)
                        }
                        Spacer()
                        Text(Money.inr(e.amount)).font(HV.text(14).monospacedDigit()).foregroundStyle(HV.ink)
                    }
                }
            }
            .hvCard()
        }
    }

    @ViewBuilder private func goals(_ f: MoneyFeed) -> some View {
        if !f.goals.isEmpty {
            VStack(alignment: .leading, spacing: HV.z(12)) {
                HvLabel("Goals")
                ForEach(f.goals, id: \.self) { g in
                    HvMeter(title: g.name, value: "\(Money.inr(g.saved, short: true)) / \(Money.inr(g.target, short: true))", fraction: g.saved / max(1, g.target), color: HV.goal)
                }
            }
            .hvCard()
        }
    }

    private var askCard: some View {
        HStack(spacing: HV.z(8)) {
            HvPill("How are we doing?", icon: "sparkles", filled: true) {
                app.openMartha(.init(prompt: "How are we doing with money this month? Anything I should change?", send: true))
            }
            HvPill("Plan next month") {
                app.openMartha(.init(prompt: "Help me plan next month's money: fixed costs, what's left, and what to put aside.", send: true))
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
