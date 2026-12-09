# Haven connectors

Every connector is switched on by adding its keys in Vercel (Project > Settings > Environment
Variables), then connecting from Haven's Settings page where it needs a sign-in. Until then it
skips itself quietly. `GET /api/connections` reports what's connected, what's waiting for a key,
and what needs signing in again.

Background work: mail and calendars every 5 minutes (`/api/jobs/sync`), everything below every
10 minutes (`/api/jobs/connectors`, scheduled by `supabase/migrations/*_connectors_scheduler.sql`),
plus webhooks for near-instant updates.

| Connector | Keys | Connect | Webhook |
|---|---|---|---|
| ClickUp | `CLICKUP_API_TOKEN` | automatic | registered automatically on Nitya's Tasks → `/api/webhooks/clickup` |
| Slack (Sherpa) | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_SIGNING_SECRET` | `/api/slack/connect` | `/api/webhooks/slack` (in the manifest) |
| Notion | `NOTION_TOKEN` | share a page named **Haven** with the integration | `/api/webhooks/notion` |
| Whoop | `WHOOP_CLIENT_ID`, `WHOOP_CLIENT_SECRET` | `/api/whoop/connect` | `/api/webhooks/whoop` |
| Gemini meeting notes | none (uses the Google accounts' Drive scope) | automatic | none (polled) |
| Voice (in the app only) | `OPENAI_API_KEY`, `VOICE_LLM_SECRET` (optional `OPENAI_REALTIME_MODEL`, `OPENAI_REALTIME_VOICE`) | app: `/api/voice/openai/session` | OpenAI calls `/api/voice/mcp` for tools |
| Claude app | none | add `https://www.nityaumat.com/api/mcp` as a custom connector | none |

## ClickUp
- Tasks: two-way with list **Nitya's Tasks**. Tasks Martha finds in email/Slack/meetings that are
  Nitya's (or to delegate) are filed there with Company and Category set and a link back.
  Changes in ClickUp (status, due date, assignee) flow back within seconds.
- People: Team Directory (name, email, title, department only; never salary, emergency contacts
  or HR notes) and Clients become people Martha knows.
- Delegation: "give this to Rahela" assigns the task in ClickUp.

## Slack (Sherpa)
1. api.slack.com/apps > Create New App > From a manifest > Sherpa workspace > paste `slack/manifest.json`.
2. Copy Client ID, Client Secret, Signing Secret into Vercel. Redeploy.
3. Haven Settings > Connect Slack (approve as Nitya; this grants the user token that posts as her).
4. Event Subscriptions should show the request URL verified.
Martha keeps DMs, group DMs, mentions of Nitya and replies in those threads. Messages go out as
Nitya only after she taps Send.

## Notion
1. notion.so/profile/integrations > New integration (Internal) in Nitya's new workspace. Copy the secret into `NOTION_TOKEN`.
2. Share the six space pages (Haven, Compass & Goals, Businesses, Personal Life, Health, Money) with the integration: ••• > Connections.
3. The workspace already has Journal, Family & friends, Life admin, Meeting notes and Weekly reviews (built 7 Dec). Their ids are seeded into `connector_state` key `notion.dbs` (see /mnt/project-files/life-os/notion/notion-workspace.md); without that seed Martha would create new ones under the "Haven" page.
4. Optional (instant sync): integration > Webhooks > URL `https://www.nityaumat.com/api/webhooks/notion`;
   the verification token appears on Haven's connections status; paste it back into Notion.
Government numbers never go to Notion.

## Whoop
developer.whoop.com > Create app. Redirect URL `https://www.nityaumat.com/api/whoop/callback`,
webhook URL `https://www.nityaumat.com/api/webhooks/whoop` (v2), all read scopes plus offline.
Copy Client ID/Secret into Vercel, then Settings > Connect Whoop. 30 days are backfilled.

## Voice (in the app)
Martha talks through OpenAI's Realtime API from the Talk page and the "Call" buttons (WebRTC in the
browser). Add `OPENAI_API_KEY` and `VOICE_LLM_SECRET` (`openssl rand -base64 32`) in Vercel. There is no
phone calling: the Twilio and ElevenLabs paths were removed on 9 Dec 2026.
Martha never reads vault numbers aloud.

## Personal documents
Passport, PAN, bank details and scans are saved in the **Documents** database in Notion (Nitya, 7 Dec
2026); Haven creates it under Personal Life on first use. Passwords stay in Apple Passwords; passwords,
PINs, CVVs and OTPs are refused. Numbers are not read out on calls or returned over the Claude app
connector. API: `GET/POST /api/vault`, `GET/DELETE /api/vault/:id`, `GET /api/vault/:id/file`.

## Approving outgoing messages
Martha's drafts live in `outbound_messages`. `POST /api/outbound/:id {action: "send" | "discard", body?}`
sends email from the account the thread arrived on (Gmail or Outlook), Slack as Nitya, a ClickUp
comment, or returns a WhatsApp link with the text filled in.
