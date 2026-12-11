import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// "Send to Martha" in the iPhone share sheet (Phase 4): text or a link from any app, plus an optional note.
/// Haven answers at once; Martha files it in the background and tells you what she did in a notification.
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let model = ShareModel(context: extensionContext)
        let host = UIHostingController(rootView: ShareView(model: model))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        Task { await model.load() }
    }
}

@MainActor
final class ShareModel: ObservableObject {
    @Published var text = ""
    @Published var url = ""
    @Published var note = ""
    @Published var sending = false
    @Published var error: String?
    private weak var context: NSExtensionContext?

    init(context: NSExtensionContext?) { self.context = context }

    /// Pulls the shared text and link out of the share sheet's items.
    func load() async {
        let providers = (context?.inputItems as? [NSExtensionItem] ?? []).flatMap { item -> [NSItemProvider] in
            if let t = item.attributedContentText?.string, !t.isEmpty, text.isEmpty { text = t }
            return item.attachments ?? []
        }
        for p in providers {
            if url.isEmpty, p.hasItemConformingToTypeIdentifier(UTType.url.identifier),
               let u = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
                url = u.absoluteString
            } else if text.isEmpty, p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                      let t = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                text = t
            }
        }
    }

    func send() {
        guard HavenStore.isPaired else { error = "Open Haven once to pair this iPhone."; return }
        sending = true
        error = nil
        Task {
            do {
                var r = try HavenAPI.request("api/app/share", method: "POST")
                r.setValue("application/json", forHTTPHeaderField: "Content-Type")
                r.httpBody = try JSONSerialization.data(withJSONObject: ["text": text, "url": url, "note": note])
                r.timeoutInterval = 20
                let (_, response) = try await HavenAPI.session.data(for: r)
                try HavenAPI.check(response)
                context?.completeRequest(returningItems: nil)
            } catch {
                sending = false
                self.error = "Couldn't reach Haven. Try again."
            }
        }
    }

    func cancel() {
        context?.cancelRequest(withError: NSError(domain: "Haven", code: 0))
    }
}

struct ShareView: View {
    @ObservedObject var model: ShareModel
    @FocusState private var noteFocused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Anything Martha should know? (optional)", text: $model.note, axis: .vertical)
                        .lineLimit(1...4)
                        .focused($noteFocused)
                }
                if !model.url.isEmpty {
                    Section("Link") { Text(model.url).font(.footnote).lineLimit(3).foregroundStyle(.secondary) }
                }
                if !model.text.isEmpty {
                    Section("Shared") { Text(model.text).font(.footnote).lineLimit(8).foregroundStyle(.secondary) }
                }
                if let e = model.error {
                    Section { Text(e).foregroundStyle(.red) }
                }
            }
            .navigationTitle("Send to Martha")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { model.cancel() } }
                ToolbarItem(placement: .confirmationAction) {
                    if model.sending { ProgressView() } else {
                        Button("Send") { model.send() }.disabled(model.text.isEmpty && model.url.isEmpty && model.note.isEmpty)
                    }
                }
            }
        }
        .onAppear { noteFocused = true }
    }
}
