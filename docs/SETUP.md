# Setup

Everything here uses free tiers except the Claude API (pay per use).

## 1. Supabase
1. Create a project (region: Mumbai `ap-south-1` is closest).
2. Authentication → Providers → Email: keep magic links on. Authentication → Settings: **turn off "Allow new users to sign up"**, then Users → Invite your own email. Only `OWNER_EMAIL` can get in either way.
3. Apply the schema: `supabase link --project-ref <ref>` then `supabase db push` (runs `supabase/migrations`).
   The scheduler migration needs two Vault secrets first: `app_base_url` and `cron_secret` (see the comment at the top of the file).
4. Deploy the embedding function: `supabase functions deploy embed`.
5. Authentication → URL configuration: Site URL `https://www.nityaumat.com`; redirect URLs `https://www.nityaumat.com/auth/callback` and `https://www.nityaumat.com/auth/confirm`.
6. Authentication → Emails → **Magic Link** template: make the link `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`. This lets the link work from any device or mail app (the default link only works in the same browser that asked for it).

## 2. Google Cloud (one project covers every Google account)
Everything is set up once, up front, so later features (Drive pick-up, editing Sheets/Docs, contacts, tasks) never need another round.

1. Create a project. APIs & Services → Library → enable: **Gmail API, Google Calendar API, Google Drive API, Google Docs API, Google Sheets API, Google Slides API, People API, Google Tasks API, Cloud Pub/Sub API**.
2. Google Auth Platform:
   - Branding: name "Life OS", logo, support email.
   - Audience: **External**, then **Publish app** (In production). The accounts are on separate Workspaces, so Internal isn't possible; Testing would expire sign-ins every 7 days. Unverified is fine for personal use (under 100 users): on each first connect click Advanced → Go to Life OS.
   - Data Access → scopes: `openid`, `email`, `profile`, `gmail.modify`, `gmail.settings.basic`, `calendar`, `drive`, `documents`, `spreadsheets`, `presentations`, `contacts`, `tasks` (the list in `src/lib/google/oauth.ts`).
3. Clients → Web application. Redirect URI: `https://www.nityaumat.com/api/google/callback` (and `http://localhost:3000/api/google/callback` for local). Client ID/secret → `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
4. Pub/Sub (instant mail capture):
   - Create topic `gmail-push`. Grant `gmail-api-push@system.gserviceaccount.com` the **Pub/Sub Publisher** role on it.
   - Create a service account `gmail-push-invoker` (no roles needed).
   - Create a **push** subscription on the topic to `https://www.nityaumat.com/api/webhooks/gmail`, authentication on, that service account, audience = the same URL.
   - Set `GMAIL_PUBSUB_TOPIC=projects/<project-id>/topics/gmail-push`, `GMAIL_PUSH_SERVICE_ACCOUNT=<service account email>`, `GMAIL_PUSH_AUDIENCE=https://www.nityaumat.com/api/webhooks/gmail`.
5. Optional, per Workspace: in each Workspace's Admin console → Security → API controls → App access control, mark the Life OS client ID as **Trusted**, so admin policies never block it.

Drive changes arrive by Drive's own push channels to the app, so they need no extra Pub/Sub setup.

## 2b. Microsoft 365 (Prospicience)
Done once by whoever is admin of the prospicience.in Microsoft 365 tenant.
1. [Entra admin centre](https://entra.microsoft.com) → App registrations → New registration.
   Name `Life OS`, "Accounts in this organizational directory only", redirect URI (Web): `https://<your-vercel-domain>/api/microsoft/callback`.
2. Copy the **Application (client) ID** → `MS_CLIENT_ID` and **Directory (tenant) ID** → `MS_TENANT_ID`.
3. Certificates & secrets → New client secret → copy the value → `MS_CLIENT_SECRET` (note the expiry date and put a renewal in Life admin).
4. API permissions → Microsoft Graph → **Delegated**: `User.Read`, `offline_access`, `Mail.ReadWrite`, `Mail.ReadWrite.Shared`, `Mail.Send`, `Mail.Send.Shared`, `Calendars.ReadWrite`, `Calendars.Read.Shared`. Then **Grant admin consent**.
5. In the app: Settings → "+ Outlook for Prospicience", sign in as nitya@prospicience.in.
6. Shared inbox: Settings → "Add an Outlook shared inbox" → `contact@prospicience.in`, via nitya@prospicience.in. Your user needs Full Access and Send As on that mailbox (Exchange admin centre → Mailboxes → contact → Delegation), which you likely already have.

## Shared inboxes on Google (contact@sherpa.social)
- If it's a **Google Group / collaborative inbox** you're a member of, its mail already reaches nitya@sherpa.social and is captured there (group mail on your own domains isn't treated as a newsletter). To reply as contact@, add it as a "Send mail as" address in Gmail settings; Life OS will then recognise it as you.
- If it's a **separate Workspace user**, connect it on its own with "+ Google for Social Sherpa" and sign in as contact@.

## 3. Vercel
1. Import the GitHub repo. Framework: Next.js.
2. Add every variable from `.env.example`.
3. Deploy. `vercel.json` adds the daily job.

## 4. First run
1. Open the app on your phone, sign in with the email link, then Share → **Add to Home Screen** (needed for push on iPhone).
2. Settings → add each business with its email domains, and your team members with what to send them.
3. Settings → "+ Google for <business>" for each account. The last 14 days are pulled in and turned into Inbox tasks within a few minutes.

## Local development
```
cp .env.example .env.local   # fill in
npm install
npm run dev
npm test          # unit tests
npm run test:db   # applies the migrations to an in-memory Postgres and checks them
```
