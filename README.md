# Life OS

Nitya's personal operating system: one place that captures what comes in from every inbox and calendar, turns asks into tasks, and keeps health, money and life admin in view. Chat and voice first, installed on the phone as a PWA.

- **Stack:** Next.js 16 on Vercel · Supabase (Postgres, pgvector, Auth, Storage, Edge Functions) · Claude API
- **Read:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/SETUP.md](docs/SETUP.md)

## Security rule
Government ID numbers, insurance policy numbers, account/card numbers and passwords never go in this database. They live in the password manager; Life OS records only *where* each one is kept and when it renews. This is enforced in code and by a database trigger.

## Roadmap
1. **Week 1 (this):** schema, PWA skeleton, multi-account Gmail + Calendar capture, task extraction, chat logging
2. **Week 2:** Slack + ClickUp capture, delegation flow, one-tap reply drafts sent from the right account
3. **Week 3:** Whoop, meal photos, daily planner that protects the workout block, nudges
4. **Later:** Mercury + Zoho Books, cross-business priority dashboard, life admin vault, voice polish
