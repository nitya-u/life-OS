import "server-only";
import { adminClient } from "../supabase/admin";
import { istInstant, ymdIST } from "../life/format";

/** The native Life tab: Aishu's requests, the house, the journal. Writing is a "journal dump" Martha files. */
export type AppLife = {
  partner: string | null;
  requests: { id: string; body: string; kind: string | null; status: string; due: string | null; at: string }[];
  shared: { you: number; partner: number; joint: number };
  records: { id: string; title: string; provider: string | null; keptIn: string | null; renews: string | null; soon: boolean; shared: boolean }[];
  journal: { id: string; at: string; body: string; mood: number | null }[];
  notes: { id: string; body: string; at: string; business: string | null }[];
};

export async function buildLife(): Promise<AppLife> {
  const d = adminClient();
  const today = ymdIST();
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [requests, items, spent, partner, entries, notes] = await Promise.all([
    d.from("partner_requests").select("id, body, kind, status, due_on, created_at").in("status", ["new", "accepted"]).order("created_at", { ascending: false }).limit(30),
    d.from("life_admin").select("id, title, provider, kept_in, renews_on, shared").order("renews_on", { ascending: true, nullsFirst: false }).limit(30),
    d.from("expenses").select("amount, currency, paid_by").is("business_id", null).eq("household", true).gte("spent_at", istInstant(`${today.slice(0, 8)}01`, "00:00")),
    d.from("household_members").select("name").eq("role", "partner").eq("active", true).maybeSingle(),
    d.from("journal_entries").select("id, written_at, body, mood").gte("written_at", weekAgo).order("written_at", { ascending: false }).limit(20),
    d.from("quick_notes").select("id, body, created_at, businesses(name)").order("created_at", { ascending: false }).limit(15),
  ]);
  const shared = { you: 0, partner: 0, joint: 0 };
  for (const e of spent.data ?? []) {
    if (e.currency !== "INR") continue;
    const k = e.paid_by === "partner" ? "partner" : e.paid_by === "joint" ? "joint" : "you";
    shared[k] += Number(e.amount);
  }
  const soon = Date.now() + 30 * 86_400_000;
  return {
    partner: (partner.data?.name as string | undefined) ?? null,
    requests: (requests.data ?? []).map((r) => ({ id: r.id as string, body: r.body as string, kind: (r.kind as string | null) ?? null, status: r.status as string, due: (r.due_on as string | null) ?? null, at: new Date(r.created_at as string).toISOString() })),
    shared,
    records: (items.data ?? []).map((i) => ({
      id: i.id as string,
      title: i.title as string,
      provider: (i.provider as string | null) ?? null,
      keptIn: (i.kept_in as string | null) ?? null,
      renews: (i.renews_on as string | null) ?? null,
      soon: !!i.renews_on && new Date(i.renews_on as string).getTime() < soon,
      shared: !!i.shared,
    })),
    journal: (entries.data ?? []).map((e) => ({ id: e.id as string, at: new Date(e.written_at as string).toISOString(), body: e.body as string, mood: (e.mood as number | null) ?? null })),
    notes: (notes.data ?? []).map((n) => ({ id: n.id as string, body: n.body as string, at: new Date(n.created_at as string).toISOString(), business: (n.businesses as unknown as { name: string } | null)?.name ?? null })),
  };
}
