import SwiftUI

struct PairView: View {
    @EnvironmentObject var model: AppModel
    @State private var code = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Image("Logo")
                    .resizable()
                    .renderingMode(.template)
                    .scaledToFit()
                    .frame(width: 56, height: 56)
                    .padding(.top, 48)

                VStack(alignment: .leading, spacing: 8) {
                    Text("Pair with Haven").font(.largeTitle.bold())
                    Text("One step, once. After this your widgets fill in and Haven opens here, already signed in.")
                        .foregroundStyle(.secondary)
                }

                VStack(alignment: .leading, spacing: 12) {
                    step(1, "Open Haven in Safari or from your home screen.")
                    step(2, "Go to Settings → iPhone app and widgets and tap Pair iPhone.")
                    step(3, "Tap Open in the Haven app. Or copy the code and paste it below.")
                }

                TextField("hv_…", text: $code)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .font(.body.monospaced())
                    .padding(12)
                    .background(.quaternary, in: RoundedRectangle(cornerRadius: 10))

                HStack {
                    Button {
                        model.pair(with: code)
                    } label: {
                        Text(model.pairing ? "Pairing…" : "Pair").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(model.pairing || code.isEmpty)

                    PasteButton(payloadType: String.self) { strings in
                        guard let s = strings.first else { return }
                        Task { @MainActor in
                            code = s
                            model.pair(with: s)
                        }
                    }
                    .labelStyle(.iconOnly)
                    .controlSize(.large)
                }

                if let e = model.pairError {
                    Text(e).font(.footnote).foregroundStyle(Palette.bad)
                }

                Link("Open Haven", destination: HavenStore.baseURL.appendingPathComponent("settings"))
                    .font(.callout)
            }
            .padding(24)
            .frame(maxWidth: 520, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
    }

    private func step(_ n: Int, _ text: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text("\(n)").font(.footnote.bold()).frame(width: 22, height: 22).background(.quaternary, in: Circle())
            Text(text)
        }
    }
}
