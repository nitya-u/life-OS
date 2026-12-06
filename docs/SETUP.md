# Setup

Everything here uses free tiers except the Claude API (pay per use).

## 1. Supabase
1. Create a project (region: Mumbai `ap-south-1` is closest).
2. Authentication → Providers → Email: keep magic links on. Authentication → Settings: **turn off "Allow new users to sign up"**, then Users → Invite your own email. Only `OWNER_EMAIL` can get in either way.
3. Apply the schema: `supabase link --project-ref <ref>` then `supabase db push` (runs `supabase/migrations`).
   The scheduler migration needs two Vault secrets first: `app_base_url` and `cron_secret` (see the comment at the top of the file).
4. Deploy the embedding function: `supabase functions deploy embed`.
5. Authentication → URL configuration: add `https://<your-vercel-domain>/auth/callback` as a redirect URL.

## 2. Google Cloud (one project covers every Google account)
1. Create a project, enable **Gmail API**, **Google Calendar API** and **Cloud Pub/Sub API**.
2. OAuth consent screen:
   - If every account is on Google Workspace under one organization, choose **Internal**: no Google review needed.
   - Otherwise choose **External** and leave it in **Testing**, adding each of your addresses as a test user. That works for a single user but Google expires the sign-in every 7 days, so you'd reconnect weekly. Publishing removes that but Gmail scopes then need Google's security review.
   - Scopes: `gmail.modify`, `calendar.readonly`, `calendar.events`, `openid`, `email`, `profile`.
3. Credentials → OAuth client ID → Web application. Redirect URI: `https://<your-vercel-domain>/api/google/callback` (and `http://localhost:3000/api/google/callback` for local).
4. Pub/Sub (instant mail capture):
   - Create topic `gmail-push`. Grant `gmail-api-push@system.gserviceaccount.com` the **Pub/Sub Publisher** role on it.
   - Create a service account (e.g. `gmail-push-invoker`).
   - Create a **push** subscription to `https://<your-vercel-domain>/api/webhooks/gmail`, with authentication on, using that service account, audience = the same URL.
   - Set `GMAIL_PUBSUB_TOPIC=projects/<project>/topics/gmail-push`, `GMAIL_PUSH_SERVICE_ACCOUNT=<that service account email>`, `GMAIL_PUSH_AUDIENCE=<the push URL>`.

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
