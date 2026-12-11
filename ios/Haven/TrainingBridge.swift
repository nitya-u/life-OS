import AVFoundation
import Combine
import UIKit
import UserNotifications
import WebKit

/// Training mode (/health/train) asks the app for what a web page can't do on an iPhone:
/// a rest bell that rings with Haven in the background, the screen kept on, and dictation.
/// The page sends `{type: ...}` messages to `window.webkit.messageHandlers.haven`.
@MainActor
final class TrainingBridge: NSObject, WKScriptMessageHandler {
    weak var web: WKWebView?
    private let dictation = Dictation()
    private var bag = Set<AnyCancellable>()
    private var dictating = false

    /// Tells the page what the app can do (read by src/components/health/native-bridge.ts).
    static let script = WKUserScript(source: "window.havenNative = { v: 1, rest: true, dictate: true };", injectionTime: .atDocumentStart, forMainFrameOnly: true)

    override init() {
        super.init()
        dictation.$text
            .receive(on: RunLoop.main)
            .sink { [weak self] t in
                guard let self, self.dictating, !t.isEmpty else { return }
                self.sendDictation(t, final: false)
            }
            .store(in: &bag)
        dictation.$listening
            .dropFirst()
            .receive(on: RunLoop.main)
            .sink { [weak self] on in
                guard let self, self.dictating, !on else { return }
                // The final words land a moment after the mic stops.
                Task { @MainActor [weak self] in
                    try? await Task.sleep(for: .milliseconds(600))
                    guard let self, self.dictating else { return }
                    self.dictating = false
                    self.sendDictation(self.dictation.text, final: true, error: self.dictation.problem)
                }
            }
            .store(in: &bag)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "rest":
            let seconds = (body["seconds"] as? NSNumber)?.doubleValue ?? 90
            RestAlarm.schedule(after: seconds, exercise: body["exercise"] as? String)
        case "restCancel":
            RestAlarm.cancel()
        case "awake":
            UIApplication.shared.isIdleTimerDisabled = (body["on"] as? Bool) ?? false
        case "dictate":
            if (body["on"] as? Bool) == true {
                dictating = true
                dictation.text = ""
                Task {
                    await dictation.start()
                    if let p = dictation.problem, dictating {
                        dictating = false
                        sendDictation("", final: true, error: p)
                    }
                }
            } else {
                dictation.stop()
            }
        default:
            break
        }
    }

    private func sendDictation(_ text: String, final: Bool, error: String? = nil) {
        var o: [String: Any] = ["text": text, "final": final]
        if let error { o["error"] = error }
        guard let d = try? JSONSerialization.data(withJSONObject: o), let json = String(data: d, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.havenDictation && window.havenDictation(\(json))")
    }
}

/// WKUserContentController keeps its handlers alive; this breaks the cycle with the coordinator.
@MainActor
final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: (NSObject & WKScriptMessageHandler)?
    init(_ target: NSObject & WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.userContentController(c, didReceive: m) }
}

/// Local notifications for rest between sets: a bell when the rest is up, then again every 30 s
/// and at longer gaps, until the next set starts (which cancels them). Works with Haven minimised.
enum RestAlarm {
    static let prefix = "haven.rest."
    private static let sound = UNNotificationSound(named: UNNotificationSoundName("bell.wav"))

    static func schedule(after seconds: Double, exercise: String?) {
        cancel()
        let c = UNUserNotificationCenter.current()
        let offsets: [Double] = [0, 30, 60, 120, 210]
        for (i, extra) in offsets.enumerated() {
            let total = max(1, seconds + extra)
            let content = UNMutableNotificationContent()
            let mins = Int(total) / 60, secs = Int(total) % 60
            let rested = secs == 0 ? "\(mins) min" : mins > 0 ? "\(mins):\(String(format: "%02d", secs))" : "\(secs)s"
            content.title = i == 0 ? "Rest's up" : "Still resting: \(rested)"
            content.body = i == 0 ? "Next set\(exercise.map { " of \($0)" } ?? ""). Tap to get back in." : "Back to it\(exercise.map { ": \($0)" } ?? ""). Long breaks cool you down."
            content.sound = sound
            content.threadIdentifier = "rest"
            content.interruptionLevel = .active
            content.userInfo = ["url": "/health/train"]
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: total, repeats: false)
            c.add(UNNotificationRequest(identifier: "\(prefix)\(i)", content: content, trigger: trigger))
        }
    }

    static func cancel() {
        let ids = (0..<5).map { "\(prefix)\($0)" }
        let c = UNUserNotificationCenter.current()
        c.removePendingNotificationRequests(withIdentifiers: ids)
        c.removeDeliveredNotifications(withIdentifiers: ids)
    }
}
