import SwiftUI

/// One task, with everything you can do to it from the phone.
struct TaskSheet: View {
    let task: WorkTask
    var inSort = false
    var handOff: () -> Void
    @EnvironmentObject var app: AppModel
    @StateObject private var work = WorkModel.shared
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    var body: some View {
        NavigationStack {
            List {
                SwiftUI.Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(task.title).font(.headline)
                        if let d = task.details, !d.isEmpty { Text(d).font(.subheadline).foregroundStyle(.secondary) }
                        if let q = task.quote, !q.isEmpty {
                            Text("“\(q)”").font(.footnote).italic().foregroundStyle(.secondary)
                                .padding(.leading, 8)
                                .overlay(alignment: .leading) { Rectangle().fill(.quaternary).frame(width: 2) }
                        }
                        if let u = task.update {
                            Text("\(u.by ?? "Update")\(u.at.map { " · \(ago($0))" } ?? ""): \(u.text)").font(.footnote).foregroundStyle(.secondary)
                        }
                        Text(meta([task.source, task.business, task.account, task.dueAt.map { "due \($0.formatted(.dateTime.weekday(.abbreviated).day().month()))" }, "added \(ago(task.createdAt))"]))
                            .font(.caption).foregroundStyle(.tertiary)
                    }
                    .padding(.vertical, 4)
                }

                SwiftUI.Section {
                    if inSort {
                        action("It's mine", "tray.and.arrow.down", .accentColor) { work.act(.init(kind: "task", id: task.id, action: "accept"), done: "On your plate.") }
                    }
                    action("Done", "checkmark.circle", .green) { work.act(.init(kind: "task", id: task.id, action: "done"), done: "Closed.") }
                    if !inSort {
                        action("Tomorrow", "moon", .orange) { work.act(.init(kind: "task", id: task.id, action: "tomorrow"), done: "Moved to tomorrow.") }
                        action("Make it today", "sun.max", .yellow) { work.act(.init(kind: "task", id: task.id, action: "today"), done: "On today's list.") }
                    }
                    Button {
                        dismiss()
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { handOff() }
                    } label: { Label("Hand off…", systemImage: "person.crop.circle.badge.arrow.forward") }
                    Button {
                        dismiss()
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { app.openMartha(.init(taskId: task.id, taskTitle: task.title)) }
                    } label: { Label("Tell Martha about it", systemImage: "bubble.left.and.text.bubble.right") }
                }

                SwiftUI.Section("Shouldn't be here") {
                    action("Not my task", "person.fill.xmark", .secondary) { clear("not_mine") }
                    action("Not a task", "xmark.circle", .secondary) { clear("not_task") }
                    action("Closed long ago", "clock.badge.checkmark", .secondary) { clear("closed") }
                    action("Delete", "trash", .red) { clear("delete") }
                }

                if let s = task.url, let url = URL(string: s) {
                    SwiftUI.Section {
                        Button { openURL(url) } label: { Label("Open in \(task.source)", systemImage: "arrow.up.right.square") }
                    }
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Close") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }

    private func clear(_ kind: String) {
        work.act(.init(kind: "task", id: task.id, action: "clear", clear: kind), done: "Cleared. Martha will learn from it.")
    }

    private func action(_ title: String, _ icon: String, _ tint: Color, _ run: @escaping () -> Void) -> some View {
        Button {
            run()
            dismiss()
        } label: {
            Label { Text(title).foregroundStyle(tint == .red ? Color.red : Color.primary) } icon: { Image(systemName: icon).foregroundStyle(tint) }
        }
    }
}

/// Hand a task to anyone on the team: they get the brief with the full context on Slack from you,
/// and in ClickUp it stays in your list, assigned to Rahela to track.
struct HandOffSheet: View {
    let task: WorkTask
    @StateObject private var work = WorkModel.shared
    @Environment(\.dismiss) private var dismiss
    @State private var person: String?
    @State private var brief = ""

    var body: some View {
        NavigationStack {
            Form {
                SwiftUI.Section { Text(task.title).font(.subheadline.weight(.semibold)) }
                SwiftUI.Section("To") {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(people) { p in
                                Button(p.first) { person = p.id }
                                    .buttonStyle(.bordered)
                                    .tint(person == p.id ? Color.accentColor : Color.secondary)
                                    .fontWeight(person == p.id ? .semibold : .regular)
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }
                SwiftUI.Section {
                    TextField("Anything to add? (optional)", text: $brief, axis: .vertical).lineLimit(2...5)
                } footer: {
                    Text("Martha sends them the full context from the email or ClickUp, plus anything you add here.")
                }
            }
            .navigationTitle("Hand off")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Send") {
                        guard let person else { return }
                        work.act(.init(kind: "task", id: task.id, action: "handoff", personId: person, brief: brief.isEmpty ? nil : brief), done: "Handed off.")
                        dismiss()
                    }
                    .disabled(person == nil)
                }
            }
            .onAppear { person = person ?? task.suggestedId ?? work.feed?.defaultPersonId }
        }
        .presentationDetents([.medium])
    }

    private var people: [Person] { work.feed?.people ?? [] }
}
