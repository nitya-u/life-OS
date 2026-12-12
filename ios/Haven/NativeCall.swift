import AVFoundation
import SwiftUI
#if canImport(WebRTC) && !targetEnvironment(macCatalyst)
import CallKit
import WebRTC

/// A native call with Martha (12 Dec): OpenAI Realtime over WebRTC, run through CallKit so it behaves
/// like a phone call: it keeps going with the screen locked, uses AirPods and the car, and shows in the
/// green call pill. The server only swaps SDP (POST /api/app/voice), so the OpenAI key never reaches the phone.
@MainActor
final class MarthaCall: NSObject, ObservableObject {
    static let shared = MarthaCall()
    static var available: Bool { true }

    enum Phase: Equatable { case idle, connecting, live, failed(String) }
    @Published var phase: Phase = .idle
    @Published var muted = false
    @Published var speaker = true
    @Published var speaking = false
    @Published var caption = ""
    @Published var since: Date?

    private let provider: CXProvider
    private let controller = CXCallController()
    private var callId: UUID?

    private var factory: RTCPeerConnectionFactory?
    private var pc: RTCPeerConnection?
    private var mic: RTCAudioTrack?
    private var events: RTCDataChannel?
    private var followUp = ToolFollowUp()

    override init() {
        let config = CXProviderConfiguration()
        config.supportsVideo = false
        config.maximumCallsPerCallGroup = 1
        config.maximumCallGroups = 1
        config.supportedHandleTypes = [.generic]
        config.includesCallsInRecents = false
        if let logo = UIImage(named: "TabLogo")?.pngData() { config.iconTemplateImageData = logo }
        provider = CXProvider(configuration: config)
        super.init()
        provider.setDelegate(self, queue: nil)
        RTCInitializeSSL()
        let rtc = RTCAudioSession.sharedInstance()
        rtc.useManualAudio = true // CallKit hands us the audio session
        rtc.isAudioEnabled = false
    }

    // MARK: Start and end

    func start() {
        guard phase == .idle || isFailed else { return }
        let id = UUID()
        callId = id
        phase = .connecting
        caption = ""
        let action = CXStartCallAction(call: id, handle: CXHandle(type: .generic, value: "Martha"))
        controller.request(CXTransaction(action: action)) { [weak self] error in
            guard let error else { return }
            // CallKit unavailable (e.g. a call already going): connect without it.
            Task { @MainActor in
                print("CallKit start failed", error)
                self?.callId = nil
                self?.activateAudioWithoutCallKit()
                await self?.connect()
            }
        }
    }

    func hangUp() {
        if let id = callId {
            controller.request(CXTransaction(action: CXEndCallAction(call: id))) { [weak self] error in
                if error != nil { Task { @MainActor in self?.teardown() } }
            }
        } else {
            teardown()
        }
    }

    func toggleMute() {
        if let id = callId {
            controller.request(CXTransaction(action: CXSetMutedCallAction(call: id, muted: !muted))) { _ in }
        } else {
            setMuted(!muted)
        }
    }

    func toggleSpeaker() {
        speaker.toggle()
        let rtc = RTCAudioSession.sharedInstance()
        rtc.lockForConfiguration()
        try? rtc.overrideOutputAudioPort(speaker ? .speaker : .none)
        rtc.unlockForConfiguration()
    }

    private var isFailed: Bool { if case .failed = phase { return true } else { return false } }

    private func setMuted(_ on: Bool) {
        muted = on
        mic?.isEnabled = !on
    }

    // MARK: WebRTC

    private func connect() async {
        let factory = RTCPeerConnectionFactory()
        self.factory = factory
        let config = RTCConfiguration()
        config.sdpSemantics = .unifiedPlan
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        guard let pc = factory.peerConnection(with: config, constraints: constraints, delegate: self) else {
            return fail("Couldn't start the call.")
        }
        self.pc = pc
        let source = factory.audioSource(with: RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil))
        let track = factory.audioTrack(with: source, trackId: "mic")
        mic = track
        pc.add(track, streamIds: ["haven"])
        let dc = pc.dataChannel(forLabel: "oai-events", configuration: RTCDataChannelConfiguration())
        dc?.delegate = self
        events = dc
        do {
            let offer = try await pc.offer(for: RTCMediaConstraints(mandatoryConstraints: ["OfferToReceiveAudio": "true"], optionalConstraints: nil))
            try await pc.setLocalDescription(offer)
            var r = try HavenAPI.request("api/app/voice", method: "POST")
            r.setValue("application/sdp", forHTTPHeaderField: "Content-Type")
            r.httpBody = Data(offer.sdp.utf8)
            r.timeoutInterval = 30
            let (data, response) = try await HavenAPI.session.data(for: r)
            if let http = response as? HTTPURLResponse, http.statusCode == 503 { return fail("Calls aren't set up yet.") }
            try HavenAPI.check(response)
            let answer = RTCSessionDescription(type: .answer, sdp: String(decoding: data, as: UTF8.self))
            try await pc.setRemoteDescription(answer)
            since = Date()
            phase = .live
            if let id = callId { provider.reportOutgoingCall(with: id, connectedAt: Date()) }
            CallLive.start()
        } catch {
            fail("Martha couldn't pick up just now. Try again in a moment.")
        }
    }

    private func fail(_ message: String) {
        teardown()
        phase = .failed(message)
        speaker = true
    }

    private func teardown() {
        events?.close()
        pc?.close()
        events = nil
        pc = nil
        mic = nil
        factory = nil
        if let id = callId { provider.reportCall(with: id, endedAt: Date(), reason: .remoteEnded) }
        callId = nil
        followUp = ToolFollowUp()
        speaking = false
        since = nil
        muted = false
        speaker = true
        if phase != .idle { phase = .idle }
        CallLive.end()
        let rtc = RTCAudioSession.sharedInstance()
        rtc.isAudioEnabled = false
    }

    private func activateAudioWithoutCallKit() {
        let rtc = RTCAudioSession.sharedInstance()
        rtc.lockForConfiguration()
        Self.configure(rtc)
        try? rtc.setActive(true)
        rtc.unlockForConfiguration()
        rtc.isAudioEnabled = true
    }

    nonisolated static func configure(_ rtc: RTCAudioSession) {
        let c = RTCAudioSessionConfiguration.webRTC()
        c.category = AVAudioSession.Category.playAndRecord.rawValue
        c.mode = AVAudioSession.Mode.voiceChat.rawValue
        c.categoryOptions = [.allowBluetooth, .allowBluetoothA2DP, .defaultToSpeaker]
        try? rtc.setConfiguration(c)
    }

    // MARK: Server events

    fileprivate func handle(_ e: [String: Any]) {
        let type = e["type"] as? String ?? ""
        if followUp.onEvent(e) { send(["type": "response.create"]) }
        switch type {
        case "response.created": caption = ""
        case "response.output_audio_transcript.delta": caption = String((caption + (e["delta"] as? String ?? "")).suffix(400))
        case "response.output_audio_transcript.done": if let t = e["transcript"] as? String { caption = String(t.suffix(400)) }
        case "output_audio_buffer.started": speaking = true
        case "output_audio_buffer.stopped", "output_audio_buffer.cleared": speaking = false
        default: break
        }
    }

    private func send(_ o: [String: Any]) {
        guard let dc = events, dc.readyState == .open, let d = try? JSONSerialization.data(withJSONObject: o) else { return }
        dc.sendData(RTCDataBuffer(data: d, isBinary: false))
    }
}

// MARK: CallKit

extension MarthaCall: CXProviderDelegate {
    nonisolated func providerDidReset(_ provider: CXProvider) {
        Task { @MainActor in self.teardown() }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        provider.reportOutgoingCall(with: action.callUUID, startedConnectingAt: Date())
        let update = CXCallUpdate()
        update.localizedCallerName = "Martha"
        update.hasVideo = false
        provider.reportCall(with: action.callUUID, updated: update)
        action.fulfill()
        Task { @MainActor in await self.connect() }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        action.fulfill()
        Task { @MainActor in
            self.callId = nil
            self.teardown()
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        let on = action.isMuted
        action.fulfill()
        Task { @MainActor in self.setMuted(on) }
    }

    nonisolated func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        let rtc = RTCAudioSession.sharedInstance()
        rtc.audioSessionDidActivate(audioSession)
        rtc.lockForConfiguration()
        Self.configure(rtc)
        try? rtc.overrideOutputAudioPort(.speaker) // starts on speaker; the Speaker button switches
        rtc.unlockForConfiguration()
        rtc.isAudioEnabled = true
    }

    nonisolated func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        let rtc = RTCAudioSession.sharedInstance()
        rtc.audioSessionDidDeactivate(audioSession)
        rtc.isAudioEnabled = false
    }
}

// MARK: WebRTC delegates (called off the main thread)

extension MarthaCall: RTCPeerConnectionDelegate, RTCDataChannelDelegate {
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
    nonisolated func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {
        if newState == .failed || newState == .disconnected || newState == .closed {
            Task { @MainActor in if self.phase == .live { self.hangUp() } }
        }
    }

    nonisolated func dataChannelDidChangeState(_ dataChannel: RTCDataChannel) {}
    nonisolated func dataChannel(_ dataChannel: RTCDataChannel, didReceiveMessageWith buffer: RTCDataBuffer) {
        guard let o = try? JSONSerialization.jsonObject(with: buffer.data) as? [String: Any] else { return }
        let box = EventBox(o)
        Task { @MainActor in self.handle(box.value) }
    }
}

/// Lets a parsed event cross to the main actor.
private struct EventBox: @unchecked Sendable {
    let value: [String: Any]
    init(_ v: [String: Any]) { value = v }
}
#else
/// Mac: calls use the in-app web call page (WebRTC in the web view).
@MainActor
final class MarthaCall: ObservableObject {
    static let shared = MarthaCall()
    static var available: Bool { false }
    enum Phase: Equatable { case idle, connecting, live, failed(String) }
    @Published var phase: Phase = .idle
    @Published var muted = false
    @Published var speaker = true
    @Published var speaking = false
    @Published var caption = ""
    @Published var since: Date?
    func start() {}
    func hangUp() {}
    func toggleMute() {}
    func toggleSpeaker() {}
}
#endif

/// Realtime stays silent after a tool call unless asked to carry on (same rule as src/lib/voice/followup.ts):
/// once the reply that started the call is done and every tool call in it has finished, send response.create.
struct ToolFollowUp {
    private var pending = Set<String>()
    private var owed = false
    private var active = false

    mutating func onEvent(_ e: [String: Any]) -> Bool {
        let type = e["type"] as? String ?? ""
        let item = e["item"] as? [String: Any]
        let isCall = (item?["type"] as? String) == "mcp_call"
        let itemId = item?["id"] as? String
        switch type {
        case "response.created": active = true
        case "response.done": active = false
        case "response.output_item.added" where isCall && itemId != nil:
            pending.insert(itemId!)
            owed = true
        case "response.mcp_call.completed", "response.mcp_call.failed":
            if let id = e["item_id"] as? String { pending.remove(id) }
        case "response.output_item.done", "conversation.item.done":
            if isCall, let id = itemId { pending.remove(id) }
        case "input_audio_buffer.speech_started":
            owed = false
            pending.removeAll()
        default: break
        }
        if owed && !active && pending.isEmpty {
            owed = false
            return true
        }
        return false
    }
}

/// The call screen: Martha's words as she speaks, a timer, mute, speaker and end.
struct CallScreen: View {
    @ObservedObject var call = MarthaCall.shared
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            ZStack {
                Circle().fill(Color.green.opacity(call.speaking ? 0.35 : 0.15)).frame(width: 180, height: 180)
                    .scaleEffect(call.speaking ? 1.08 : 1)
                    .animation(.easeInOut(duration: 0.6).repeatForever(autoreverses: true), value: call.speaking)
                Image("TabLogo").renderingMode(.template).resizable().scaledToFit().frame(width: 64, height: 64)
            }
            Text("Martha").font(.title.weight(.semibold))
            Group {
                switch call.phase {
                case .connecting: Text("Connecting…")
                case .live: if let s = call.since { Text(timerInterval: s...Date.distantFuture, countsDown: false).monospacedDigit() }
                case .failed(let m): Text(m).multilineTextAlignment(.center)
                case .idle: Text("Call ended")
                }
            }
            .foregroundStyle(.secondary)
            ScrollView {
                Text(call.caption).font(.title3).multilineTextAlignment(.center).frame(maxWidth: .infinity)
            }
            .frame(maxHeight: 180)
            .padding(.horizontal)
            Spacer()
            HStack(spacing: 36) {
                round(call.muted ? "mic.slash.fill" : "mic.fill", call.muted ? "Unmute" : "Mute", on: call.muted) { call.toggleMute() }
                round("phone.down.fill", "End", tint: .red) { call.hangUp(); dismiss() }
                round(call.speaker ? "speaker.wave.3.fill" : "iphone", "Speaker", on: call.speaker) { call.toggleSpeaker() }
            }
            .padding(.bottom, 40)
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(uiColor: .systemBackground))
        .onChange(of: call.phase) { _, p in if p == .idle { dismiss() } }
    }

    private func round(_ icon: String, _ label: String, on: Bool = false, tint: Color? = nil, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: icon).font(.title2)
                    .foregroundStyle(tint != nil ? .white : on ? Color.black : .primary)
                    .frame(width: 68, height: 68)
                    .background(tint ?? (on ? Color.white : Color.primary.opacity(0.12)), in: Circle())
                Text(label).font(.caption).foregroundStyle(.secondary)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}
