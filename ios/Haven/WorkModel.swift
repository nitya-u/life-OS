import SwiftUI

@MainActor
final class WorkModel: ObservableObject {
    static let shared = WorkModel()

    @Published var feed: WorkFeed? = AppAPI.cachedWork
    @Published var loading = false
    @Published var offline = false
    @Published var toast: String?
    private var pendingRefresh: Task<Void, Never>?

    func load() async {
        loading = true
        defer { loading = false }
        do {
            feed = try await AppAPI.work()
            offline = false
        } catch HavenAPIError.unauthorized {
            NotificationCenter.default.post(name: .havenUnpaired, object: nil)
        } catch {
            offline = true
        }
    }

    /// After Martha does something, pick it up without a pull-to-refresh.
    func refreshSoon() {
        pendingRefresh?.cancel()
        pendingRefresh = Task {
            try? await Task.sleep(for: .seconds(1))
            await load()
        }
    }

    /// Takes the item off the list at once, then tells Haven. Puts it back if Haven says no.
    func act(_ a: AppAPI.Act, done message: String? = nil) {
        let before = feed
        withAnimation { remove(a.id, kind: a.kind) }
        Task {
            do {
                let note = try await AppAPI.act(a)
                show([message, note.isEmpty ? nil : note].compactMap { $0 }.joined(separator: " "))
                await load()
            } catch HavenAPIError.unauthorized {
                NotificationCenter.default.post(name: .havenUnpaired, object: nil)
            } catch {
                withAnimation { feed = before }
                show("That didn't go through. Check your connection and try again.")
            }
        }
    }

    private func remove(_ id: String, kind: String) {
        guard var f = feed else { return }
        switch kind {
        case "reply": f.replies.removeAll { $0.id == id }
        case "suggestion":
            if let s = f.suggestions.first(where: { $0.id == id }) {
                f.suggestions.removeAll { $0.id == id }
                f.today.removeAll { $0.id == s.taskId }
                f.later.removeAll { $0.id == s.taskId }
                f.sort.removeAll { $0.id == s.taskId }
            }
        default:
            f.today.removeAll { $0.id == id }
            f.later.removeAll { $0.id == id }
            f.sort.removeAll { $0.id == id }
            f.team.removeAll { $0.id == id }
        }
        feed = f
    }

    func show(_ text: String) {
        guard !text.isEmpty else { return }
        withAnimation { toast = text }
        Task {
            try? await Task.sleep(for: .seconds(4))
            if toast == text { withAnimation { toast = nil } }
        }
    }
}
