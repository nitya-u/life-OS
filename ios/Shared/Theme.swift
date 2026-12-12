import SwiftUI

/// Haven's lane colours (globals.css), tuned for light and dark.
enum Lane {
    static func color(_ lane: String) -> Color {
        switch lane {
        case "team": return Color(light: 0x3B82D6, dark: 0x6AA6EE)
        case "goal": return Color(light: 0xC98A1B, dark: 0xE0AB52)
        case "fitness": return Color(light: 0x2F9E62, dark: 0x5CC489)
        case "family": return Color(light: 0xC8566C, dark: 0xE38297)
        default: return Color(light: 0x8B8A86, dark: 0x8F8E8A)
        }
    }
}

enum Palette {
    static let good = Color(light: 0x14A85A, dark: 0x2FE08A)
    static let warn = Color(light: 0xD29B06, dark: 0xE8B931)
    static let bad = Color(light: 0xDC3D3D, dark: 0xF06464)
    static let water = Color(light: 0x2F7DE1, dark: 0x5B9DF0)

    /// Whoop-style recovery colour.
    static func recovery(_ pct: Double?) -> Color {
        guard let p = pct else { return .secondary }
        return p >= 67 ? good : p >= 34 ? warn : bad
    }
}

extension Color {
    init(light: UInt32, dark: UInt32) {
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}

enum Fmt {
    static func time(_ d: Date) -> String {
        d.formatted(.dateTime.hour().minute())
    }

    /// "10:30" today, "Tue 10:30" otherwise.
    static func when(_ d: Date, now: Date = Date()) -> String {
        Calendar.current.isDate(d, inSameDayAs: now) ? time(d) : d.formatted(.dateTime.weekday(.abbreviated).hour().minute())
    }

    static func litres(_ ml: Double) -> String {
        String(format: "%.1f", ml / 1000)
    }
}

/// Haven's web design tokens (globals.css), so the native screens look like the pages Nitya knows:
/// quiet greys and hairlines like Notion Calendar, Whoop-style colour only on the numbers that matter.
enum HV {
    static let bg = Color(light: 0xFFFFFF, dark: 0x191919)
    static let surface = Color(light: 0xF7F7F5, dark: 0x202020)
    static let raised = Color(light: 0xFFFFFF, dark: 0x252525)
    static let hover = Color(light: 0xEFEFED, dark: 0x2C2C2C)
    static let line = Color(light: 0xE9E9E7, dark: 0x2F2F2F)
    static let ink = Color(light: 0x2F2E2A, dark: 0xE8E7E4)
    static let muted = Color(light: 0x73726E, dark: 0x9B9A97)
    static let faint = Color(light: 0xA3A29E, dark: 0x6A6966)
    static let accent = Color(light: 0x2F7DE1, dark: 0x5B9DF0)
    static let good = Color(light: 0x14A85A, dark: 0x2FE08A)
    static let warn = Color(light: 0xD29B06, dark: 0xF3C544)
    static let bad = Color(light: 0xDC3D3D, dark: 0xFF5A5A)
    static let strain = Color(light: 0x2F7FD6, dark: 0x4EA3FF)
    static let sleep = Color(light: 0x7468E0, dark: 0x9D93FF)
    static let goal = Color(light: 0xC98A1B, dark: 0xE0AB52)

    /// How much bigger than web px everything is drawn. 1 on iPhone and iPad; on the Mac it grows with
    /// the window (Nitya, 12 Dec: too small on the 16" MacBook Pro) and with ⌘+ / ⌘-. Set by MacShell.
    nonisolated(unsafe) static var scale: CGFloat = 1
    /// A web size (px) at the current scale.
    static func z(_ v: CGFloat) -> CGFloat { v * scale }
    static func setScale(_ s: CGFloat) { scale = s }

    /// Web sizes in points (CSS px), the same on iPhone, iPad and Mac (times `scale`).
    static func text(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: z(size), weight: weight) }
    /// The web's `.big` figures: semibold, tight, tabular.
    static func big(_ size: CGFloat) -> Font { .system(size: z(size), weight: .semibold).monospacedDigit() }

    static func recoveryBand(_ v: Double?) -> (word: String, color: Color) {
        guard let v else { return ("Not scored", faint) }
        if v >= 67 { return ("Ready to push", good) }
        if v >= 34 { return ("Steady", warn) }
        return ("Take it easy", bad)
    }
    static func sleepBand(_ v: Double?) -> (word: String, color: Color) {
        guard let v else { return ("—", faint) }
        if v >= 85 { return ("Well rested", good) }
        if v >= 70 { return ("Enough", warn) }
        return ("Short", bad)
    }
    static func strainWord(_ v: Double?) -> String {
        guard let v else { return "—" }
        if v < 10 { return "Light" }
        if v < 14 { return "Moderate" }
        if v < 18 { return "High" }
        return "All out"
    }
}
