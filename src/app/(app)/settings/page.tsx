import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader, Section } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { ThemeToggle } from "@/components/settings/ThemeToggle";
import { serverClient } from "@/lib/supabase/server";
import { connectionStatus, type ConnectorStatus } from "@/lib/connections/status";
import { addBusiness, addPerson, addSharedMailbox } from "../actions";
import { invitePartner, removePartner } from "../life-actions";
import { PairIphone } from "@/components/settings/PairIphone";
import { TestIphonePush } from "@/components/settings/TestIphonePush";
import { listDevices } from "@/lib/widget/devices";
import { unpairIphone } from "./iphone-actions";

const STATE: Record<ConnectorStatus["state"], { label: string; cls: string }> = {
  connected: { label: "Connected", cls: "text-good" },
  ready_to_connect: { label: "Ready to connect", cls: "text-warn" },
  needs_reauth: { label: "Sign in again", cls: "text-bad" },
  needs_setup: { label: "Needs a key", cls: "text-faint" },
};

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Calcutta", dateStyle: "medium", timeStyle: "short" }) : "never");

async function SettingsContent({ searchParams }: PageProps<"/settings">) {
  const params = await searchParams;
  const db = await serverClient();
  const [{ data: businesses }, { data: accounts }, { data: people }, { data: household }, connectors, iphones] = await Promise.all([
    db.from("businesses").select("id, slug, name, domains").order("name"),
    db.from("connected_accounts").select("id, provider, mailbox_type, external_account_id, status, last_synced_at, last_error, businesses(name)").in("provider", ["google", "microsoft"]).order("created_at"),
    db.from("people").select("id, name, emails, role, businesses(name)").order("name"),
    db.from("household_members").select("id, email, name, role, user_id, active").eq("role", "partner").eq("active", true),
    connectionStatus().catch(() => [] as ConnectorStatus[]),
    listDevices().catch(() => []),
  ]);
  const msUsers = (accounts ?? []).filter((a) => a.provider === "microsoft" && a.mailbox_type === "user");
  const others = connectors.filter((c) => c.key !== "google" && c.key !== "microsoft");

  return (
    <>
      <PageHeader title="Settings" right={<ThemeToggle />} />
      {params.error && <p className="card mb-4 text-sm text-bad">{String(params.error)}</p>}
      {params.connected && <p className="card mb-4 text-sm text-good">Connected. Martha is pulling in the first 14 days now.</p>}
      {params.partner === "invited" && <p className="card mb-4 text-sm text-good">Invited. She can sign in at nityaumat.com with her email and will land in her own Haven view.</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Inboxes and calendars" className="lg:col-span-2">
          <ul className="divide-y divide-line">
            {(accounts ?? []).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm">
                    {a.external_account_id}
                    <span className="ml-2 text-xs text-muted">
                      {a.provider === "microsoft" ? "Outlook" : "Google"}
                      {a.mailbox_type === "shared" ? " · shared" : ""} · {(a.businesses as unknown as { name: string } | null)?.name ?? "No business"}
                    </span>
                  </p>
                  <p className="text-xs text-faint">
                    Last sync {fmt(a.last_synced_at)}
                    {a.last_error ? ` · ${a.last_error}` : ""}
                  </p>
                </div>
                <span className={`text-xs ${a.status === "active" ? "text-good" : "text-bad"}`}>{a.status === "active" ? "Working" : a.status}</span>
              </li>
            ))}
            {!accounts?.length && <li className="py-2 text-sm text-muted">No accounts yet.</li>}
          </ul>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-muted hover:text-ink">Connect another inbox</summary>
            <div className="mt-3 flex flex-wrap gap-2">
              {(businesses ?? []).map((b) => (
                <a key={b.id} href={`/api/google/connect?business=${b.slug}`} className="btn-quiet btn-sm">
                  Google · {b.name}
                </a>
              ))}
              {(businesses ?? []).map((b) => (
                <a key={`ms-${b.id}`} href={`/api/microsoft/connect?business=${b.slug}`} className="btn-quiet btn-sm">
                  Outlook · {b.name}
                </a>
              ))}
            </div>
            {msUsers.length > 0 && (
              <form action={addSharedMailbox} className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                <input name="address" type="email" placeholder="Outlook shared inbox, e.g. contact@" required className="field" />
                <select name="via" className="field">
                  {msUsers.map((a) => (
                    <option key={a.id} value={a.id}>
                      via {a.external_account_id}
                    </option>
                  ))}
                </select>
                <select name="business_id" className="field">
                  {(businesses ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <Submit className="btn">Add</Submit>
              </form>
            )}
          </details>
        </Section>

        <Section title="Connections" className="lg:col-span-2">
          <ul className="divide-y divide-line">
            {others.map((c) => (
              <li key={c.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    {c.name} <span className={`ml-1 text-xs ${STATE[c.state].cls}`}>{STATE[c.state].label}</span>
                  </p>
                  <p className="text-xs text-muted">{c.purpose}</p>
                  {c.accounts.length > 0 && <p className="text-xs text-faint">{c.accounts.map((a) => `${a.label} · last sync ${fmt(a.lastSyncedAt)}${a.error ? ` · ${a.error}` : ""}`).join("; ")}</p>}
                  {c.missingEnv.length > 0 && <p className="text-xs text-faint">Waiting for {c.missingEnv.join(", ")} in Vercel</p>}
                  {c.note && <p className="text-xs text-faint">{c.note}</p>}
                </div>
                {c.connectUrl && c.state !== "connected" && (
                  <a href={c.connectUrl} className="btn btn-sm">
                    {c.state === "needs_reauth" ? "Reconnect" : "Connect"}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </Section>

        <Section title="iPhone app and widgets">
          <p className="text-sm text-muted">Pair the Haven iPhone app to get home-screen and lock-screen widgets: what&apos;s next, who&apos;s waiting on you, recovery, water and a tap to talk to Martha.</p>
          {iphones.length > 0 && (
            <ul className="my-3 divide-y divide-line">
              {iphones.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="text-sm">
                    {d.name}
                    <span className="ml-2 text-xs text-faint">last seen {fmt(d.last_seen_at)}</span>
                  </span>
                  <form action={unpairIphone.bind(null, d.id)}>
                    <button className="btn-quiet btn-sm">Unpair</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          {iphones.length > 0 && <TestIphonePush />}
          <div className="mt-3">
            <PairIphone />
          </div>
        </Section>

        <Section title="Your wife's Haven">
          <div id="partner" />
          {household?.length ? (
            <ul className="space-y-2">
              {household.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>
                    {m.name} <span className="text-xs text-muted">{m.email}</span>
                    <span className="ml-2 text-xs text-faint">{m.user_id ? "can sign in" : "invite pending"}</span>
                  </span>
                  <form action={removePartner.bind(null, m.id)}>
                    <button className="btn-quiet btn-sm">Remove</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <p className="text-sm text-muted">She gets her own simple Haven: leave Martha tasks for you, log her expenses, see shared money and household records. She never sees your work, inboxes or journal.</p>
              <form action={invitePartner} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input name="name" required placeholder="Her name" className="field" />
                <input name="email" type="email" required placeholder="Her email" className="field" />
                <Submit className="btn">Invite</Submit>
              </form>
            </>
          )}
        </Section>

        <Section title="Team (for delegation)">
          <div id="team" />
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {(people ?? []).map((p) => (
              <li key={p.id}>
                {p.name} <span className="text-xs text-muted">{[p.role, (p.businesses as unknown as { name: string } | null)?.name].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
            {!people?.length && <li className="text-muted">The team comes in from ClickUp&apos;s Team Directory once ClickUp is connected.</li>}
          </ul>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-muted hover:text-ink">Add someone by hand</summary>
            <form action={addPerson} className="mt-3 grid gap-2">
              <input name="name" placeholder="Name" required className="field" />
              <input name="email" placeholder="Work email" className="field" />
              <input name="role" placeholder="Role, e.g. Account manager" className="field" />
              <input name="strengths" placeholder="Good for: invoices, scheduling, design tweaks…" className="field" />
              <select name="business_id" className="field">
                {(businesses ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <Submit className="btn">Add person</Submit>
            </form>
          </details>
        </Section>

        <Section title="Businesses">
          <ul className="space-y-1 text-sm">
            {(businesses ?? []).map((b) => (
              <li key={b.id}>
                {b.name} <span className="text-xs text-faint">{b.domains.join(", ")}</span>
              </li>
            ))}
          </ul>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-muted hover:text-ink">Add a business</summary>
            <form action={addBusiness} className="mt-3 grid gap-2">
              <input name="name" placeholder="Business name" required className="field" />
              <input name="domains" placeholder="Email domains, e.g. socialsherpa.com" className="field" />
              <input name="description" placeholder="What it does (helps Martha tag tasks)" className="field" />
              <Submit className="btn">Add business</Submit>
            </form>
          </details>
        </Section>

        <Section title="Documents">
          <p className="text-sm text-muted">Passport, PAN, bank details and scans, kept in Notion and shown here behind Face ID.</p>
          <a href="/vault" className="btn-quiet btn-sm mt-3 inline-flex">Open vault</a>
        </Section>
      </div>
    </>
  );
}

export default function SettingsPage(props: PageProps<"/settings">) {
  return (
    <Suspense fallback={<Loading />}>
      <SettingsContent {...props} />
    </Suspense>
  );
}
