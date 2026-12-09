# Haven for iPhone

A small native app plus WidgetKit widgets. The app is Haven itself (the same pages as nityaumat.com, shown inside the app and signed in automatically), so tapping a widget lands in Haven, not in Safari. The widgets read one feed, `GET /api/widget`, with a per-device token. No Supabase keys or passwords live on the phone.

## Widgets

| Widget | Sizes | Shows | Tap opens |
|---|---|---|---|
| Today | small, medium, large | next event (with countdown), who's waiting, recovery ring, water, Martha's brief, this week's balance | Today / Inbox / Health |
| Next up | lock screen: rectangular, inline, circular | the next meeting or planned block | Today |
| Waiting on you | small, lock screen: circular, rectangular | count and the oldest items | Inbox |
| Recovery | small, lock screen: circular, rectangular | Whoop recovery, sleep, strain, HRV, water | Health |
| Water | lock screen: circular | litres today against your target | Health |
| Ask Martha | small, lock screen: circular | one tap to talk | Martha opens |
| This week | medium | hours per lane: Team, Goals, Fitness, Family, Admin | Week |

Widgets refresh about every 15 minutes (iOS sets the exact budget), whenever you leave the app, and at the start and end of each event.

## One-time setup on your Mac (about 10 minutes)

1. Install XcodeGen once: `brew install xcodegen` (needs [Homebrew](https://brew.sh)).
2. Get the code: `git clone https://github.com/nitya-u/life-os.git && cd life-os/ios` (or `git pull` if you already have it).
3. Open `Signing.xcconfig` and set `DEVELOPMENT_TEAM` to your Team ID. It's the 10-character code at developer.apple.com → Account → Membership details. Leave `APP_BUNDLE_ID` as is unless that id is taken.
4. Run `xcodegen`. It creates `Haven.xcodeproj`. Open it: `open Haven.xcodeproj`.
5. In Xcode, click the Haven project → each target (Haven, HavenWidgets) → Signing & Capabilities. "Automatically manage signing" should be on and your team selected. Under App Groups, `group.com.nityaumat.haven` should be ticked. If it shows red, click the refresh button next to it so Xcode registers it.
6. Plug in your iPhone (or pick it over Wi-Fi), choose it as the run destination at the top, and press Run (⌘R). The first time, iPhone asks you to trust the developer: Settings → General → VPN & Device Management → your Apple ID → Trust. If Developer Mode is off, iPhone will ask you to turn it on (Settings → Privacy & Security → Developer Mode) and restart.

## Pair the app with Haven

1. On the iPhone, open Haven (Safari or your home-screen icon) → Settings → **iPhone app and widgets** → name it (e.g. "Fold") → **Pair iPhone**.
2. Tap **Open in the Haven app**. Done. (On a computer instead: copy the code and paste it into the app.)
3. Long-press the home screen → Edit → Add Widget → Haven. For the lock screen: long-press the lock screen → Customize → Lock Screen → tap the widget area → Haven.

To unpair, tap **Unpair** next to the device in Haven's Settings. Its widgets go blank and the app asks to pair again.

## How it works

- `Shared/` (both targets): the feed model, the Keychain/App Group store, and API calls.
- `Haven/`: the app. `HavenWebView` shows Haven; when Haven sends it to `/login` it trades the device token for a one-time sign-in link (`POST /api/widget/session`), so no email is needed. Other sites (Google sign-in, mail links) open in Safari.
- `HavenWidgets/`: the widget extension. One timeline provider for all widgets; the last good feed is cached so widgets still show something offline (a small cloud icon marks stale data).
- Deep links: `haven://open?path=/today`, `haven://martha`, `haven://pair?token=…&base=…`.

Server side: `src/lib/widget/` and `src/app/api/widget/` in the web app, plus the `widget_devices` table (migration `20261207300000_widget_devices.sql`).

## Updating

`git pull`, then `xcodegen` again if files were added, then Run. Builds signed with a paid developer account stay installed for a year.


## Xcode Cloud (no Mac needed for updates)

`ci_scripts/ci_post_clone.sh` generates the Xcode project in Apple's cloud (XcodeGen) and gives each cloud build
its own build number (Xcode Cloud's number + 100). The Xcode Cloud workflow archives on changes to `main` under `ios/`
and sends the build to TestFlight internal testing, so the phone just offers an update.
