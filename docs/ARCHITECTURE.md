# Life OS: how it fits together (Week 1)

```
 Gmail (per account) ──push──► Pub/Sub ──► /api/webhooks/gmail ─┐
 Outlook (Graph)     ──push──────────────► /api/webhooks/outlook ┤
 Gmail + Calendar  ◄──every 5 min── Supabase pg_cron ──► /api/jobs/sync ─┤
 Daily (Vercel cron) ─► /api/jobs/daily (renew Gmail watch + full pass) ─┘
                                                                          │
                     ┌────────────────────────────────────────────────────┘
                     ▼
   capture ─► redact ─► threads/messages ─► Claude extraction ─► tasks (Inbox)
                                     └──► search_chunks ─► embed fn (gte-small) ─► hybrid search
                                                                          │
   PWA (Today · Inbox→Tasks · Health · Money · chat/voice) ◄──────────────┘
```

## Pieces

| Piece | Where | Notes |
|---|---|---|
| Database | `supabase/migrations` | Single owner. RLS on every table; `account_tokens` has no policies so only the service role reads it. |
| Security rule | `src/lib/redact.ts` + `20261206000002_guardrails.sql` | ID numbers, policy/account numbers, card numbers, passwords and OTPs are stripped before insert, and again by a DB trigger. Same test cases run against both. |
| Search | `20261206000003_search.sql`, `supabase/functions/embed` | One `search_chunks` table, 384-dim gte-small embeddings (free, runs in Supabase) + Postgres full-text, fused by reciprocal rank. |
| Google sign-in | `src/lib/google/oauth.ts` | One OAuth grant per Google account, tagged to a business. Refresh tokens encrypted with AES-256-GCM before they reach the DB. |
| Gmail capture | `src/lib/google/gmail-sync.ts`, `gmail-parse.ts` | First run: last 14 days (no promotions/social). Then Gmail history ids, so only changes are fetched. Full threads are stored, including your own replies, so the brain sees both sides. Newsletters are kept for search but never sent to Claude. |
| Calendar capture | `src/lib/google/calendar-sync.ts` | Every owned calendar on every account, incremental via sync tokens. Events are tagged meeting / workout / focus / personal. |
| Outlook capture | `src/lib/microsoft/*` | For prospicience.in (Microsoft 365). Graph delta queries on Inbox + Sent Items, Outlook's `uniqueBody` for just the new text, Graph push subscriptions renewed daily. Shared mailboxes (contact@) are read through Nitya's own login (`token_account_id`). Calendar via `calendarView/delta`. Both providers write through the same `src/lib/capture/store.ts`. |
| Task extraction | `src/lib/brain/extract.ts`, `extract-prompt.ts` | One Claude call per thread with new mail. Structured output: tasks with business, due date (IST), priority, owner (me / delegate / someone else), suggested delegate, and the quote it came from. Existing open tasks are passed in so it doesn't duplicate. |
| Chat | `src/app/api/chat`, `src/lib/brain/chat-tools.ts` | Claude with tools to create tasks, log meals/workouts/journal/expenses, and search memory. |
| PWA | `src/app/(app)` | Installable (manifest + service worker). Push handler is in place; nudges come in Week 3. |

## Why replies will go out from the right address
Each thread row keeps the `account_id` it arrived on, and the token for that account is the one used to read it. Week 2's one-tap reply sends through the same account's Gmail API, so the reply comes from the address the client wrote to, in the same thread.

## Why not Vercel cron for the 5-minute sync
Vercel's Hobby plan allows cron jobs once a day only. Supabase `pg_cron` + `pg_net` call `/api/jobs/sync` every 5 minutes for free, and Gmail push makes new mail show up within seconds anyway. If you move to Vercel Pro later, the schedule can move there.

## Model and cost
Chat and background jobs use `claude-sonnet-5-5` (`MARTHA_MODEL`). The chat has an Opus toggle for strategic conversations; it, email extraction (`EMAIL_MODEL` to override), the week plan and statement audits use `claude-opus-5-5` (`CLAUDE_DEEP_MODEL`, else `CLAUDE_MODEL`). Extraction skips CC-only mail that never names Nitya and Promotions/Social mail, strips quoted reply history, and caches the shared context (rules, lessons, team, open tasks) across threads. Server-side refusal fallback is on, so a rare safety decline is retried on a fallback model instead of failing.
