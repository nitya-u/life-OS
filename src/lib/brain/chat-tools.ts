import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { adminClient } from "../supabase/admin";
import { indexItem, searchEverything } from "../search-index";
import { dueToTimestamp } from "./extract-prompt";
import { parseEatenAt, istLabel } from "../health/eaten-at";
import { findNotionPages, readNotionPage } from "../notion/index-all";
import { splitTasks, type TaskListRow } from "../life/task-list";

const str = { type: "string" } as const;
const nstr = { type: ["string", "null"] } as const;
const nnum = { type: ["number", "null"] } as const;

function obj(properties: Record<string, unknown>) {
  return { type: "object" as const, properties, required: Object.keys(properties), additionalProperties: false };
}

export const CHAT_TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "create_task",
    description: "Add a task Nitya mentions. Use the business slug from the context. Pick the lane: team (someone waits on it), goal (moves a quest), fitness, family, admin.",
    strict: true,
    input_schema: obj({
      title: str,
      business_slug: nstr,
      due_date: { ...nstr, description: "YYYY-MM-DD in IST, or null" },
      priority: { type: "integer", enum: [1, 2, 3, 4] },
      lane: { anyOf: [{ type: "string", enum: ["team", "goal", "fitness", "family", "admin"] }, { type: "null" }] },
    }),
  },
  {
    name: "list_tasks",
    description:
      "List open tasks, optionally for one business slug. Returns mine (Nitya's own: the only ones to plan into his day), with_team (handed off: Rahela or a teammate is doing it; don't schedule these, only chase if asked) and tracking (other people's work he's keeping an eye on). Due dates are IST days.",
    strict: true,
    input_schema: obj({ business_slug: nstr }),
  },
  {
    name: "log_meal",
    description: "Log something Nitya ate. Estimate calories and macros when he doesn't give them. Set eaten_at whenever he ate it earlier than now, so it counts on the right day: he often logs late at night after midnight, and \"yesterday at 11pm\" or \"dinner last night\" belongs to the previous date.",
    strict: true,
    input_schema: obj({
      description: { ...str, description: "What he ate, without the time (eaten_at holds that)" },
      est_calories: nnum,
      protein_g: nnum,
      carbs_g: nnum,
      fat_g: nnum,
      eaten_at: { ...nstr, description: "When he ate it, IST local time as YYYY-MM-DDTHH:MM (e.g. at 1 AM on 10 Dec, \"yesterday 11pm\" = 2026-12-09T23:00). Null if he's eating it now or just ate." },
    }),
  },
  {
    name: "log_workout",
    description: "Log a workout Nitya did.",
    strict: true,
    input_schema: obj({ kind: str, duration_min: nnum, notes: nstr }),
  },
  {
    name: "log_journal",
    description: "Save a thought, reflection or journal entry in Nitya's words.",
    strict: true,
    input_schema: obj({ body: str, mood: { anyOf: [{ type: "integer", enum: [1, 2, 3, 4, 5] }, { type: "null" }] } }),
  },
  {
    name: "log_expense",
    description: "Log a personal or household expense that has actually been paid (Haven tracks Nitya's and Aishu's money, not company books). For EMIs, staff, insurance, SIPs and other fixed costs use mark_fixed_paid instead. Guess a short category like Groceries, Eating out, Travel, Home, Kids, Health, Shopping, Bills.",
    strict: true,
    input_schema: obj({ amount: { type: "number" }, currency: { type: "string", enum: ["INR", "USD"] }, merchant: nstr, category: nstr, paid_by: { type: "string", enum: ["nitya", "partner", "joint"] }, account: { anyOf: [{ type: "string", enum: ["nitya", "aishu", "huf", "joint"] }, { type: "null" }], description: "Bank account it came out of, if known" } }),
  },
  {
    name: "search_memory",
    description: "Search everything captured (emails, tasks, journal, meals, and every page of Nitya's Notion including his old Obsidian notes) by meaning and keywords.",
    strict: true,
    input_schema: obj({ query: str }),
  },
  {
    name: "search_notion",
    description: "Search only Nitya's Notion workspace (businesses, goals, health, money, personal life, his imported Obsidian notes). Returns matching pages with snippets and ids for read_notion_page.",
    input_schema: obj({ query: str }),
  },
  {
    name: "read_notion_page",
    description: "Read the full text of one Notion page, by the id from search_notion or by its exact title.",
    input_schema: obj({ page: str }),
  },
];

type Input = Record<string, unknown>;

async function businessId(slug: unknown): Promise<string | null> {
  if (typeof slug !== "string" || !slug) return null;
  const { data } = await adminClient().from("businesses").select("id").eq("slug", slug).maybeSingle();
  return data?.id ?? null;
}

/** Runs one tool call. Returns text for the tool_result. */
export async function runChatTool(name: string, input: Input): Promise<string> {
  const db = adminClient();
  switch (name) {
    case "create_task": {
      const { data, error } = await db
        .from("tasks")
        .insert({
          title: String(input.title),
          business_id: await businessId(input.business_slug),
          due_at: dueToTimestamp((input.due_date as string) ?? null, null),
          priority: Number(input.priority ?? 3),
          lane: (input.lane as string) ?? null,
          status: "todo",
          created_by: "me",
        })
        .select("id, title, created_at, business_id")
        .single();
      if (error) throw error;
      await indexItem({ source: "tasks", sourceId: data.id, text: `Task: ${data.title}`, businessId: data.business_id, occurredAt: data.created_at });
      return `Created task "${data.title}".`;
    }
    case "list_tasks": {
      let q = db
        .from("tasks")
        .select("id, title, priority, due_at, status, owner, horizon, blocked_on, businesses(slug), assignee:people!tasks_assignee_id_fkey(name)")
        .in("status", ["inbox", "todo", "doing", "waiting"])
        .order("priority")
        .order("due_at", { nullsFirst: false })
        .limit(120);
      const id = await businessId(input.business_slug);
      if (id) q = q.eq("business_id", id);
      const { data } = await q;
      return JSON.stringify(splitTasks((data ?? []) as unknown as TaskListRow[]));
    }
    case "log_meal": {
      const when = parseEatenAt(input.eaten_at);
      if (!when.ok) return `Not logged: ${when.error}`;
      const { data, error } = await db
        .from("meals")
        .insert({
          description: String(input.description),
          est_calories: input.est_calories,
          protein_g: input.protein_g,
          carbs_g: input.carbs_g,
          fat_g: input.fat_g,
          source: "chat",
          ...(when.at ? { eaten_at: when.at.toISOString() } : {}),
        })
        .select("id, eaten_at")
        .single();
      if (error) throw error;
      await indexItem({ source: "meals", sourceId: data.id, text: `Meal: ${input.description}`, occurredAt: data.eaten_at });
      return when.at ? `Meal logged for ${istLabel(when.at)} IST (counts toward that day).` : "Meal logged.";
    }
    case "log_workout": {
      const { data, error } = await db
        .from("workouts")
        .insert({ started_at: new Date().toISOString(), kind: String(input.kind), duration_min: input.duration_min, notes: input.notes, source: "chat" })
        .select("id, started_at")
        .single();
      if (error) throw error;
      await indexItem({ source: "workouts", sourceId: data.id, text: `Workout: ${input.kind} ${input.notes ?? ""}`, occurredAt: data.started_at });
      return "Workout logged.";
    }
    case "log_journal": {
      const { data, error } = await db.from("journal_entries").insert({ body: String(input.body), mood: input.mood, source: "chat" }).select("id, written_at").single();
      if (error) throw error;
      await indexItem({ source: "journal_entries", sourceId: data.id, text: String(input.body), occurredAt: data.written_at });
      return "Saved to journal.";
    }
    case "log_expense": {
      const { error } = await db.from("expenses").insert({
        amount: Number(input.amount),
        currency: String(input.currency ?? "INR"),
        merchant: (input.merchant as string) ?? null,
        category: (input.category as string) ?? null,
        paid_by: (input.paid_by as string) ?? "nitya",
        account: (input.account as string) ?? null,
        household: true,
        source: "chat",
      });
      if (error) throw error;
      return "Expense logged.";
    }
    case "search_memory": {
      const hits = await searchEverything(String(input.query), { limit: 8 });
      return JSON.stringify(hits.map((h) => ({ type: h.source_table, when: h.occurred_at, text: h.content.slice(0, 800) })));
    }
    case "search_notion": {
      const q = String(input.query ?? "");
      const hits = await searchEverything(q, { limit: 8, tables: ["notion_pages"] });
      const ids = [...new Set(hits.map((h) => h.source_id))];
      const { data: pages } = ids.length ? await adminClient().from("notion_pages").select("id, notion_id, title, url").in("id", ids) : { data: [] };
      const byId = new Map((pages ?? []).map((p) => [p.id, p]));
      const out = hits.map((h) => ({ id: byId.get(h.source_id)?.notion_id, title: byId.get(h.source_id)?.title, url: byId.get(h.source_id)?.url, snippet: h.content.slice(0, 600) }));
      if (out.length) return JSON.stringify(out);
      const titles = await findNotionPages(q, 8);
      return titles.length ? JSON.stringify(titles.map((t) => ({ id: t.notion_id, title: t.title, url: t.url }))) : "No Notion pages matched.";
    }
    case "read_notion_page": {
      const page = await readNotionPage(String(input.page ?? ""));
      return page ? JSON.stringify({ title: page.title, url: page.url, content: page.content.slice(0, 15_000) }) : "I couldn't find that Notion page.";
    }
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}
