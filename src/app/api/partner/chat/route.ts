import { NextResponse } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import { currentPartner, serverClient } from "@/lib/supabase/server";
import { claude, FALLBACK } from "@/lib/brain/claude";
import { moneyMonth } from "@/lib/life/data";
import { money } from "@/lib/life/format";
import { env } from "@/lib/env";

export const maxDuration = 120;

const str = { type: "string" } as const;
const nstr = { type: ["string", "null"] } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object" as const, properties, required: Object.keys(properties), additionalProperties: false });

const TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "leave_for_nitya",
    description: "Pass something to Nitya: a task for them to do, a question, a plan to confirm, or a note. It appears on Nitya's Home and Martha follows up.",
    strict: true,
    input_schema: obj({ body: str, kind: { type: "string", enum: ["task", "question", "plan", "note"] }, due_on: { ...nstr, description: "YYYY-MM-DD or null" } }),
  },
  {
    name: "log_expense",
    description: "Log a household expense she paid (or paid from the joint account).",
    strict: true,
    input_schema: obj({ amount: { type: "number" }, currency: str, merchant: nstr, category: { ...nstr, description: "Groceries, Eating out, Home, Kids, Health, Travel, Shopping, Bills, Transport, Gifts, Other" }, joint: { type: "boolean" } }),
  },
  { name: "money_summary", description: "This month's household spending, fixed costs, shared income, savings and goals.", strict: true, input_schema: obj({}) },
  { name: "household_records", description: "Shared household records: insurance, home, car, school, subscriptions, renewal dates.", strict: true, input_schema: obj({ query: nstr }) },
  { name: "my_requests", description: "What she has asked Nitya for and where each stands.", strict: true, input_schema: obj({}) },
];

type Turn = { role: "user" | "assistant"; text: string };

async function run(name: string, input: Record<string, unknown>, userId: string) {
  const d = await serverClient(); // her own session: row-level security limits her to household data
  switch (name) {
    case "leave_for_nitya": {
      const { error } = await d.from("partner_requests").insert({ from_user: userId, body: String(input.body), kind: String(input.kind), due_on: (input.due_on as string | null) || null });
      if (error) throw error;
      return "Passed to Nitya.";
    }
    case "log_expense": {
      const { error } = await d.from("expenses").insert({
        amount: Number(input.amount),
        currency: String(input.currency || "INR").toUpperCase(),
        merchant: (input.merchant as string | null) ?? null,
        category: (input.category as string | null) ?? null,
        paid_by: input.joint ? "joint" : "partner",
        household: true,
        logged_by: userId,
        source: "chat",
      });
      if (error) throw error;
      return "Logged.";
    }
    case "money_summary": {
      const m = await moneyMonth(d);
      return JSON.stringify({
        spent_this_month: money(m.variable),
        fixed_paid_this_month: `${money(m.fixedPaid)} (${m.paidCount} of ${m.dueCount} ticked; ${money(m.fixedLeft)} still to pay)`,
        income_received_this_month: m.received ? money(m.received) : null,
        left: m.received ? money(m.left) : null,
        by_category: m.byCategory.slice(0, 8).map(([c, v]) => `${c}: ${money(v)}`),
        fixed_costs: m.checklist.map((r) => `${r.name} ${money(r.paid ? Number(r.paid.amount) : r.amount, r.currency)} ${r.paid ? "paid" : "not paid yet"}`),
        investments: m.investments.map((i) => `${i.name}: ${money(Number(i.value), i.currency)}`),
        goals: m.goals.map((g) => `${g.name}: ${money(Number(g.saved ?? 0), g.currency)} of ${money(Number(g.target), g.currency)}`),
      });
    }
    case "household_records": {
      let q = d.from("life_admin").select("title, category, provider, renews_on, notes").order("renews_on", { ascending: true, nullsFirst: false });
      const s = String(input.query ?? "").replace(/[%,()]/g, " ").trim();
      if (s) q = q.or(`title.ilike.%${s}%,category.ilike.%${s}%,provider.ilike.%${s}%`);
      const { data } = await q.limit(20);
      return data?.length ? JSON.stringify(data) : "No shared records match.";
    }
    case "my_requests": {
      const { data } = await d.from("partner_requests").select("body, kind, status, due_on, response, created_at").order("created_at", { ascending: false }).limit(10);
      return data?.length ? JSON.stringify(data) : "Nothing asked yet.";
    }
  }
  return "Unknown tool.";
}

export async function POST(req: Request) {
  const p = await currentPartner();
  if (!p) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { history } = (await req.json()) as { history: Turn[] };
  if (!Array.isArray(history) || !history.length) return NextResponse.json({ error: "empty" }, { status: 400 });

  const first = p.member.name.split(" ")[0];
  const system = `You are Martha, the household assistant in Haven, talking with ${first}, Nitya's wife. Speak as Martha in the first person: warm, brief and natural, like a trusted person who helps run their home. One to three short sentences.
You help ${first} with the household she shares with Nitya: pass tasks, questions and plans to Nitya (leave_for_nitya), log her expenses, and answer questions about shared money and household records. Act without asking when the intent is clear, then confirm in a few words.
You only see household data. You don't share Nitya's work, inboxes, calendar details, health or journal; if asked, say kindly that's Nitya's to share and offer to pass the question on.
Never store passwords, PINs, CVVs or OTPs. ID and account numbers belong in Nitya's Documents (in Notion), not in notes or records.`;
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: env.timezone, dateStyle: "full", timeStyle: "short" }).format(new Date());
  const messages: Anthropic.Beta.BetaMessageParam[] = history.slice(-20).map((t) => ({ role: t.role, content: t.text }));
  const last = messages[messages.length - 1];
  last.content = `<context>Now: ${now} (IST)</context>\n\n${last.content}`;

  for (let i = 0; i < 5; i++) {
    const response = await claude("partner-chat").beta.messages.create({ model: env.claudeModel(), max_tokens: 1500, ...FALLBACK, output_config: { effort: "low" }, system, tools: TOOLS, messages });
    if (response.stop_reason === "refusal") return NextResponse.json({ reply: "I can't help with that one." });
    messages.push({ role: "assistant", content: response.content });
    const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || !calls.length) {
      const reply = response.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.Beta.BetaTextBlock).text).join("\n").trim();
      return NextResponse.json({ reply: reply || "Done." });
    }
    const results = await Promise.all(
      calls.map(async (c): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
        try {
          return { type: "tool_result", tool_use_id: c.id, content: await run(c.name, c.input as Record<string, unknown>, p.user.id) };
        } catch (err) {
          return { type: "tool_result", tool_use_id: c.id, content: String((err as Error).message ?? err), is_error: true };
        }
      }),
    );
    messages.push({ role: "user", content: results });
  }
  return NextResponse.json({ reply: "That took too many steps. Try asking more simply." });
}
