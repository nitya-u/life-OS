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
