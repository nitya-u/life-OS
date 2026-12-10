import "server-only";
import { pushTaskNow } from "@/lib/clickup/sync";
import type Anthropic from "@anthropic-ai/sdk";
import { adminClient } from "../supabase/admin";
import { draftWeekPlan, nextPlanningWeek } from "../life/planner";
import { triageTasks } from "../life/triage";
import { weekStartIST, ymdIST } from "../life/format";
import { LANES } from "../life/lanes";
import { delegateTaskTo } from "../life/delegate";
import { scheduleTasks } from "../life/timeblock-run";
import { logAction } from "./recent-actions";
import { moneyMonth } from "../life/data";
import { logIncome, markFixedPaid, type IncomeKind } from "../money/book";

const str = { type: "string" } as const;
const nstr = { type: ["string", "null"] } as const;
const nnum = { type: ["number", "null"] } as const;
const lane = { type: "string", enum: [...LANES] } as const;
const owner = { type: "string", enum: ["nitya", "partner", "joint"] } as const;
const account = { anyOf: [{ type: "string", enum: ["nitya", "aishu", "huf", "joint"] }, { type: "null" }], description: "Which bank account: nitya, aishu, huf or joint" } as const;

function obj(properties: Record<string, unknown>) {
  return { type: "object" as const, properties, required: Object.keys(properties), additionalProperties: false };
}

/** Tools for goals, planning, delegation, teaching Martha, and personal money. */
export const LIFE_TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "remember",
    description:
      "Save something Nitya teaches you or that you learn about them: a habit, the real meaning behind something they say (e.g. on calls), a preference, something about a person, or temporary context (a changing scenario like 'investor week' or travel). Use it whenever Nitya says 'remember', 'when I say X I mean Y', 'I usually…', or describes a change in circumstances.",
    strict: true,
    input_schema: obj({
      kind: { type: "string", enum: ["habit", "meaning", "preference", "person", "pattern", "context", "goal"] },
      body: { ...str, description: "The lesson in one or two sentences, phrased so future-you can act on it" },
      example: { ...nstr, description: "What Nitya actually says/does, if relevant" },
      person_name: nstr,
      business_slug: nstr,
      valid_until: { ...nstr, description: "YYYY-MM-DD for temporary context, else null" },
    }),
  },
  {
    name: "forget",
    description: "Turn off a note Martha remembered (by id from knowledge, or matching text).",
    strict: true,
    input_schema: obj({ id_or_text: str }),
  },
  {
    name: "save_compass",
    description: "Save Nitya's compass from goal discovery. Pass null for parts not discussed. onboarding_step: in_progress or done.",
    strict: true,
    input_schema: obj({ values_text: nstr, this_year: nstr, future_sketch: nstr, income_target_monthly: nnum, onboarding_step: { anyOf: [{ type: "string", enum: ["in_progress", "done"] }, { type: "null" }] } }),
  },
  {
    name: "set_area_status",
    description: "Traffic-light an area of life: business slug, or health, family, money, personal.",
    strict: true,
    input_schema: obj({ area_slug: str, status: { type: "string", enum: ["green", "amber", "red"] }, note: nstr }),
  },
  {
    name: "save_quest",
    description: "Create or update a 90-day quest (goal). Each has a measurable goal, plan steps and a weekly system (habit). Keep to 3-5 active quests; push back if more.",
    strict: true,
    input_schema: obj({
      id: { ...nstr, description: "Existing quest id to update, or null to create" },
      title: str,
      lane,
      area_slug: nstr,
      why: nstr,
      goal: nstr,
      plan_steps: { type: "array", items: str },
      system: nstr,
      weekly_hours: nnum,
      raises_income: { type: "boolean" },
      ends_on: { ...nstr, description: "YYYY-MM-DD, default ~90 days out" },
      progress: { type: ["integer", "null"], description: "0-100 or null to leave" },
    }),
  },
  {
    name: "set_ideal_week",
    description: "Save Nitya's ideal week: working hours, when they train, protected family time, no-meeting time, and target hours per lane.",
    strict: true,
    input_schema: obj({
      work_start: nstr,
      work_end: nstr,
      training: { ...nstr, description: "e.g. 'Mon/Wed/Fri 7am strength, Sat run'" },
      family: { ...nstr, description: "e.g. 'evenings after 8pm, all of Sunday'" },
      focus: { ...nstr, description: "best time for deep work" },
      no_meetings: nstr,
      lane_hours: obj({ team: nnum, goal: nnum, fitness: nnum, family: nnum, admin: nnum }),
    }),
  },
  {
    name: "set_business_priority",
    description: "Recalibrate a business: its priority rank (1 = top), current focus, and status. Use when Nitya explains a changing scenario.",
    strict: true,
    input_schema: obj({ business_slug: str, priority: { type: ["integer", "null"] }, focus: nstr, status: { anyOf: [{ type: "string", enum: ["green", "amber", "red"] }, { type: "null" }] } }),
  },
  {
    name: "draft_week_plan",
    description: "Draft (or redraft) the week plan. Takes about a minute. Pass Nitya's instruction if they asked for something specific.",
    strict: true,
    input_schema: obj({ instruction: nstr, which: { type: "string", enum: ["this", "next", "auto"] } }),
  },
  {
    name: "get_week_plan",
    description: "Read the current week plan (draft or approved) with its blocks.",
    strict: true,
    input_schema: obj({ which: { type: "string", enum: ["this", "next"] } }),
  },
  {
    name: "whats_waiting",
    description: "List who is waiting on Nitya (replies owed, blocking tasks) and what Nitya is waiting on from others.",
    strict: true,
    input_schema: obj({}),
  },
  {
    name: "suggest_delegations",
    description: "Run triage on new tasks and list current delegation suggestions (task, person, why).",
    strict: true,
    input_schema: obj({}),
  },
  {
    name: "delegate_task",
    description: "Hand a task to a team member: marks it waiting on them and assigns it in ClickUp when the task is there. Tasks from Nitya's ClickUp list (Nitya's Tasks) only go to Rahela with a brief; she passes them on and reports back, so naming someone else routes it to her for them.",
    strict: true,
    input_schema: obj({ task: { ...str, description: "Task id or words from its title" }, person_name: str, brief: { ...nstr, description: "A short brief for the person (what done looks like, deadline), or null" } }),
  },
  {
    name: "schedule_tasks",
    description:
      "Block time on Nitya's calendar for his own tasks (from list_tasks 'mine'). Use this, not calendar_change, whenever he asks to put tasks on his calendar or plan them into his day. Haven's scheduler finds the earliest free slots from now around every calendar (meetings, lunch, gym, family, other blocks) inside his working hours, puts each on that business's calendar, and moves the blocks by itself if a meeting later lands on them. Tasks handed off to Rahela or the team are refused. Say back the times it returns; if something didn't fit, say so.",
    strict: true,
    input_schema: obj({
      items: {
        type: "array",
        items: obj({ task: { ...str, description: "Task id from list_tasks" }, minutes: { type: "integer", description: "How long to block, 15 to 240" } }),
      },
    }),
  },
  {
    name: "complete_task",
    description: "Mark a task done (Nitya did it, or it's already handled).",
    strict: true,
    input_schema: obj({ task: { ...str, description: "Task id or words from its title" }, note: { ...nstr, description: "How it got done, e.g. 'paid on 3 Dec', or null" } }),
  },
  {
    name: "not_a_task",
    description: "Nitya says something isn't really a task. Drop it, and save the general lesson so similar emails don't become tasks again.",
    strict: true,
    input_schema: obj({
      task: { ...str, description: "Task id or words from its title" },
      lesson: { ...nstr, description: "The general rule to remember, phrased for future emails, e.g. 'Anthropic subscription notices are auto-renewed; not tasks'. Null if it was a one-off." },
    }),
  },
  {
    name: "set_task_horizon",
    description:
      "Rank a task by how far out it lives. today = must go out today (e.g. a client proposal); week = normal; long = runs over days or is stuck on something outside Nitya's control (e.g. tax waiting on funds); auto = let Haven decide again. waiting_on says what it's stuck on ('funds', 'Sahil's numbers'), or an empty string.",
    strict: true,
    input_schema: obj({ task: { ...str, description: "Task id or words from its title" }, horizon: { type: "string", enum: ["today", "week", "long", "auto"] }, waiting_on: { ...str, description: "What it's blocked on, or empty string" } }),
  },
  {
    name: "reopen_task",
    description: "Reopen a task that was closed by mistake (e.g. Martha closed it from a later email but it isn't actually done).",
    strict: true,
    input_schema: obj({ task: { ...str, description: "Task id" }, lesson: { ...nstr, description: "What to watch for next time, or null" } }),
  },
  {
    name: "quick_note",
    description: "Save a quick note (idea, thought from a call) that isn't a task or journal entry.",
    strict: true,
    input_schema: obj({ body: str, business_slug: nstr }),
  },
  {
    name: "add_recurring",
    description:
      "Add a fixed household cost (EMI, staff, school fees, insurance, SIP) or an expected income. Fixed costs only count as spent once ticked paid (mark_fixed_paid); expected income never counts until it lands (log_income). Set personal false for money that passes through but isn't the family's own cost, like Rahela's salary (paid by the HUF, repaid by the businesses).",
    strict: true,
    input_schema: obj({ name: str, kind: { type: "string", enum: ["expense", "income"] }, amount: { type: "number" }, currency: { type: "string", enum: ["INR", "USD"] }, cadence: { type: "string", enum: ["monthly", "quarterly", "yearly"] }, category: nstr, owner, next_due: nstr, due_day: { type: ["integer", "null"], description: "Day of month for monthly costs" }, account, personal: { type: "boolean" } }),
  },
  {
    name: "mark_fixed_paid",
    description: "Tick a fixed cost as paid for this month, only when Nitya or Aishu says it has actually gone out. Never assume a fixed cost was paid.",
    strict: true,
    input_schema: obj({ fixed_cost: { ...str, description: "Name (or id) of the fixed cost, e.g. 'Home loan EMI'" }, amount: { ...nnum, description: "Only if a different amount was paid" }, paid_on: { ...nstr, description: "YYYY-MM-DD, default today" }, account }),
  },
  {
    name: "log_income",
    description:
      "Record money that actually landed in an account. kind: income for new money into the family (a business paying the HUF, Aishu's business paying her); transfer for moves between their own accounts (HUF paying Nitya's or Aishu's salary, savings into joint); reimbursement for businesses repaying the HUF for Rahela. Never log expected or planned income.",
    strict: true,
    input_schema: obj({ amount: { type: "number" }, from_name: nstr, account, kind: { type: "string", enum: ["income", "transfer", "reimbursement", "refund", "interest", "other"] }, received_on: { ...nstr, description: "YYYY-MM-DD, default today" } }),
  },
  {
    name: "add_investment",
    description: "Record or update an investment holding (never account numbers).",
    strict: true,
    input_schema: obj({ name: str, kind: { type: "string", enum: ["equity", "mutual_fund", "fixed_income", "real_estate", "gold", "cash", "retirement", "crypto", "other"] }, institution: nstr, value: { type: "number" }, monthly_contribution: nnum, owner }),
  },
  {
    name: "money_summary",
    description: "This month's personal money: income actually received, which fixed costs are paid and which are still due, other spending by category, statement lines waiting for approval, investments, goals.",
    strict: true,
    input_schema: obj({}),
  },
  {
    name: "partner_requests",
    description: "List open requests from Nitya's wife (tasks she asked Martha to give Nitya, notes, questions).",
    strict: true,
    input_schema: obj({}),
  },
  {
    name: "answer_partner",
    description: "Reply to a request from Nitya's wife and update its status.",
    strict: true,
    input_schema: obj({ request_id: str, response: str, status: { type: "string", enum: ["accepted", "done", "declined"] } }),
  },
];

const LIFE_NAMES = new Set(LIFE_TOOLS.map((t) => ("name" in t ? t.name : "")));
export const isLifeTool = (name: string) => LIFE_NAMES.has(name);

type Input = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

async function idBySlug(table: "businesses" | "life_areas", slug: unknown) {
  const v = s(slug);
  if (!v) return null;
  const { data } = await adminClient().from(table).select("id").eq("slug", v).maybeSingle();
  return data?.id ?? null;
}

async function findTask(ref: string) {
  const db = adminClient();
  if (/^[0-9a-f-]{36}$/.test(ref)) {
    const { data } = await db.from("tasks").select("id, title").eq("id", ref).maybeSingle();
    return data;
  }
  const { data } = await db.from("tasks").select("id, title").in("status", ["inbox", "todo", "doing", "waiting"]).ilike("title", `%${ref.replace(/[%_]/g, "")}%`).limit(2);
  if ((data?.length ?? 0) > 1) throw new Error(`More than one task matches "${ref}": ${data!.map((t) => t.title).join(" / ")}. Ask which.`);
  return data?.[0] ?? null;
}

export async function runLifeTool(name: string, input: Input): Promise<string> {
  const db = adminClient();
  switch (name) {
    case "set_task_horizon": {
      const t = await findTask(String(input.task));
      if (!t) return "No open task matches that.";
      const h = String(input.horizon);
      const waiting = s(input.waiting_on);
      const { error } = await db
        .from("tasks")
        .update({ horizon: h === "auto" ? null : h, blocked_on: waiting ?? (h === "long" ? undefined : null), horizon_set_at: new Date().toISOString() })
        .eq("id", t.id);
      if (error) throw error;
      return `"${t.title}" is now ${h === "auto" ? "ranked automatically" : h === "long" ? "a long-run item" : h === "today" ? "a today item" : "this week's work"}${waiting ? `, waiting on ${waiting}` : ""}.`;
    }
    case "remember": {
      let personId: string | null = null;
      if (s(input.person_name)) {
        const { data } = await db.from("people").select("id").ilike("name", `%${s(input.person_name)}%`).limit(1).maybeSingle();
        personId = data?.id ?? null;
      }
      const { error } = await db.from("martha_notes").insert({
        kind: String(input.kind),
        body: String(input.body),
        example: s(input.example),
        person_id: personId,
        business_id: await idBySlug("businesses", input.business_slug),
        valid_until: s(input.valid_until),
        source: "taught",
      });
      if (error) throw error;
      return "Remembered.";
    }
    case "forget": {
      const ref = String(input.id_or_text);
      const q = /^[0-9a-f-]{36}$/.test(ref) ? db.from("martha_notes").update({ active: false }).eq("id", ref) : db.from("martha_notes").update({ active: false }).ilike("body", `%${ref.replace(/[%_]/g, "")}%`);
      const { error } = await q;
      if (error) throw error;
      return "Forgotten.";
    }
    case "save_compass": {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const k of ["values_text", "this_year", "future_sketch", "onboarding_step"]) if (s(input[k])) patch[k] = s(input[k]);
      if (typeof input.income_target_monthly === "number") patch.income_target_monthly = input.income_target_monthly;
      const { error } = await db.from("life_compass").upsert({ id: 1, ...patch });
      if (error) throw error;
      return "Compass saved.";
    }
    case "set_area_status": {
      const { error, count } = await db.from("life_areas").update({ status: String(input.status), status_note: s(input.note), updated_at: new Date().toISOString() }, { count: "exact" }).eq("slug", String(input.area_slug));
      if (error) throw error;
      await db.from("businesses").update({ status: String(input.status) }).eq("slug", String(input.area_slug));
      return count ? "Saved." : `No area called ${input.area_slug}.`;
    }
    case "save_quest": {
      const row = {
        title: String(input.title),
        lane: String(input.lane),
        area_id: await idBySlug("life_areas", input.area_slug),
        why: s(input.why),
        goal: s(input.goal),
        plan: (Array.isArray(input.plan_steps) ? input.plan_steps : []).map((step) => ({ step: String(step), done: false })),
        system: s(input.system),
        weekly_hours: typeof input.weekly_hours === "number" ? input.weekly_hours : null,
        raises_income: !!input.raises_income,
        ends_on: s(input.ends_on) ?? new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10),
        starts_on: ymdIST(),
        quarter: quarterOf(new Date()),
        ...(typeof input.progress === "number" ? { progress: Math.max(0, Math.min(100, Math.round(input.progress))) } : {}),
      };
      const id = s(input.id);
      const { data, error } = id ? await db.from("quests").update(row).eq("id", id).select("id").single() : await db.from("quests").insert(row).select("id").single();
      if (error) throw error;
      return `Quest saved (id ${data.id}).`;
    }
    case "set_ideal_week": {
      const lanes = (input.lane_hours ?? {}) as Record<string, number | null>;
      const value = { ...input, lanes: Object.fromEntries(Object.entries(lanes).filter(([, v]) => typeof v === "number")) };
      delete (value as Record<string, unknown>).lane_hours;
      const { error } = await db.from("settings").upsert({ key: "ideal_week", value, updated_at: new Date().toISOString() });
      if (error) throw error;
      return "Ideal week saved.";
    }
    case "set_business_priority": {
      const patch: Record<string, unknown> = {};
      if (typeof input.priority === "number") patch.priority = input.priority;
      if (s(input.focus)) patch.focus = s(input.focus);
      if (s(input.status)) patch.status = s(input.status);
      const { error, count } = await db.from("businesses").update(patch, { count: "exact" }).eq("slug", String(input.business_slug));
      if (error) throw error;
      return count ? "Updated." : `No business ${input.business_slug}.`;
    }
    case "draft_week_plan": {
      const which = String(input.which);
      const weekStart = which === "this" ? weekStartIST() : which === "next" ? nextMonday() : nextPlanningWeek();
      await draftWeekPlan({ weekStart, instruction: s(input.instruction) ?? undefined, createdBy: "me" });
      const { data } = await db.from("week_plans").select("summary, balance").eq("week_start", weekStart).eq("status", "draft").order("version", { ascending: false }).limit(1).maybeSingle();
      return `Draft ready for week of ${weekStart}. Nitya can review and approve it on the Week page. Summary: ${data?.summary}. Hours by lane: ${JSON.stringify(data?.balance)}`;
    }
    case "get_week_plan": {
      const weekStart = String(input.which) === "next" ? nextMonday() : weekStartIST();
      const { data: plan } = await db.from("week_plans").select("id, status, summary, balance").eq("week_start", weekStart).neq("status", "superseded").order("version", { ascending: false }).limit(1).maybeSingle();
      if (!plan) return "No plan for that week yet.";
      const { data: blocks } = await db.from("plan_blocks").select("starts_at, ends_at, lane, title").eq("plan_id", plan.id).eq("parked", false).order("starts_at");
      return JSON.stringify({ ...plan, blocks });
    }
    case "whats_waiting": {
      const [{ data: replies }, { data: blocking }, { data: waiting }] = await Promise.all([
        db.from("threads").select("subject, summary, last_message_at, businesses(name)").eq("status", "needs_reply").order("last_message_at").limit(20),
        db.from("tasks").select("title, due_at, businesses(name)").in("status", ["todo", "doing", "inbox"]).eq("owner", "me").eq("blocking_others", true).limit(20),
        db.from("tasks").select("title, updated_at, people:people!tasks_assignee_id_fkey(name)").eq("status", "waiting").limit(20),
      ]);
      return JSON.stringify({ replies_owed: replies, blocking_tasks: blocking, nitya_is_waiting_on: waiting });
    }
    case "suggest_delegations": {
      await triageTasks().catch(() => null);
      const { data } = await db.from("delegation_suggestions").select("id, reason, tasks(title), people(name)").eq("status", "suggested").limit(15);
      return JSON.stringify(data ?? []);
    }
    case "delegate_task": {
      const task = await findTask(String(input.task));
      if (!task) return "I couldn't find that task.";
      const { data: person } = await db.from("people").select("id, name").ilike("name", `%${String(input.person_name)}%`).limit(1).maybeSingle();
      if (!person) return `I don't have ${input.person_name} in the team list yet.`;
      const note = await delegateTaskTo(task.id, person.id, (input.brief as string | null) ?? null);
      return note.includes("Sent to Rahela") ? `"${task.title}" is with Rahela.${note}` : `"${task.title}" is now with ${person.name}.${note}`;
    }
    case "schedule_tasks": {
      const items = (Array.isArray(input.items) ? input.items : []) as { task: string; minutes: number }[];
      const found = await Promise.all(items.map(async (i) => ({ i, t: await findTask(String(i.task)).catch(() => null) })));
      const ids = found.filter((f) => f.t).map((f) => f.t!.id);
      const { data: rows } = ids.length
        ? await db.from("tasks").select("id, title, owner, status, assignee:people!tasks_assignee_id_fkey(name)").in("id", ids)
        : { data: [] };
      const byId = new Map((rows ?? []).map((r) => [r.id, r as unknown as { id: string; title: string; owner: string | null; status: string; assignee: { name: string } | null }]));
      const refused: string[] = [];
      const missing: string[] = [];
      const go: { id: string; minutes: number }[] = [];
      for (const { i, t } of found) {
        const r = t ? byId.get(t.id) : undefined;
        if (!r) missing.push(String(i.task));
        else if (r.owner === "someone_else") refused.push(`${r.title} (someone else's work he's tracking)`);
        else if (r.owner === "delegate" || r.status === "waiting" || (r.assignee?.name && !/\bnitya\b/i.test(r.assignee.name)))
          refused.push(`${r.title} (handed off to ${r.assignee?.name ?? "the team"})`);
        else go.push({ id: r.id, minutes: Math.max(15, Math.min(240, Number(i.minutes) || 30)) });
      }
      const res = go.length ? await scheduleTasks(go) : null;
      const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
      for (const p of res?.placed ?? []) await logAction(`Calendar: Blocked "${p.title}" on ${when(p.starts_at)} (${p.calendar}).`);
      return JSON.stringify({
        placed: (res?.placed ?? []).map((p) => ({ title: p.title, start: when(p.starts_at), end: when(p.ends_at), calendar: p.calendar, ...(p.late ? { after_due_date: true } : {}) })),
        did_not_fit: (res?.unplaced ?? []).map((u) => ({ title: u.title, minutes: u.minutes, why: u.reason })),
        failed: (res?.failed ?? []).map((f) => ({ title: f.title, error: f.error })),
        not_scheduled_handed_off: refused,
        not_found: missing,
      });
    }
    case "complete_task": {
      const task = await findTask(String(input.task));
      if (!task) return "I couldn't find that task.";
      await db.from("tasks").update({ status: "done", completed_at: new Date().toISOString(), closed_by: "chat", closed_reason: (input.note as string | null) ?? null }).eq("id", task.id);
      await pushTaskNow(task.id);
      return `Done: ${task.title}.`;
    }
    case "not_a_task": {
      const task = await findTask(String(input.task));
      if (!task) return "I couldn't find that task.";
      await db.from("tasks").update({ status: "dropped", closed_by: "chat", closed_reason: "Not a task" }).eq("id", task.id);
      await pushTaskNow(task.id);
      if (input.lesson) await db.from("martha_notes").insert({ kind: "preference", body: String(input.lesson), example: task.title, source: "taught", confidence: 0.9 });
      return input.lesson ? `Dropped "${task.title}" and I'll remember: ${input.lesson}` : `Dropped "${task.title}".`;
    }
    case "reopen_task": {
      const task = await findTask(String(input.task));
      if (!task) return "I couldn't find that task.";
      await db.from("tasks").update({ status: "todo", completed_at: null, closed_by: null, closed_reason: null }).eq("id", task.id);
      await pushTaskNow(task.id);
      if (input.lesson) await db.from("martha_notes").insert({ kind: "preference", body: String(input.lesson), example: task.title, source: "taught", confidence: 0.9 });
      return `Reopened "${task.title}".`;
    }
    case "quick_note": {
      const { error } = await db.from("quick_notes").insert({ body: String(input.body), business_id: await idBySlug("businesses", input.business_slug), source: "chat" });
      if (error) throw error;
      return "Noted.";
    }
    case "add_recurring": {
      const { error } = await db.from("recurring_items").insert({
        name: String(input.name),
        kind: String(input.kind),
        amount: Number(input.amount),
        currency: String(input.currency ?? "INR"),
        cadence: String(input.cadence ?? "monthly"),
        category: s(input.category),
        owner: String(input.owner ?? "joint"),
        next_due: s(input.next_due),
        due_day: typeof input.due_day === "number" ? input.due_day : null,
        account: s(input.account),
        personal: input.personal !== false,
      });
      if (error) throw error;
      return input.kind === "income" ? "Added as expected income. It counts only when it actually lands." : "Added. It shows on the monthly checklist and counts once it's ticked paid.";
    }
    case "mark_fixed_paid": {
      const q = String(input.fixed_cost).trim();
      const { data: items } = await db.from("recurring_items").select("id, name").eq("active", true).eq("kind", "expense");
      const hit = (items ?? []).find((i) => i.id === q) ?? (items ?? []).find((i) => i.name.toLowerCase() === q.toLowerCase()) ?? (items ?? []).filter((i) => i.name.toLowerCase().includes(q.toLowerCase()))[0];
      if (!hit) return `No fixed cost matches "${q}". Fixed costs: ${(items ?? []).map((i) => i.name).join(", ")}`;
      const p = await markFixedPaid(db, hit.id, { amount: typeof input.amount === "number" ? input.amount : null, paidOn: s(input.paid_on), account: s(input.account), source: "chat" });
      return `Ticked "${p.name}" as paid.${p.next_due ? ` Next due ${p.next_due}.` : ""}`;
    }
    case "log_income": {
      await logIncome(db, { amount: Number(input.amount), fromName: s(input.from_name), account: s(input.account), kind: String(input.kind ?? "income") as IncomeKind, receivedOn: s(input.received_on), source: "chat" });
      return input.kind === "income" || input.kind === "interest" ? "Logged as income received." : "Logged. It isn't counted as new income.";
    }
    case "add_investment": {
      const { error } = await db.from("investments").insert({
        name: String(input.name),
        kind: String(input.kind),
        institution: s(input.institution),
        value: Number(input.value),
        monthly_contribution: typeof input.monthly_contribution === "number" ? input.monthly_contribution : null,
        owner: String(input.owner ?? "joint"),
      });
      if (error) throw error;
      return "Investment recorded.";
    }
    case "money_summary": {
      const m = await moneyMonth(db as never);
      const { count } = await db.from("statement_lines").select("id", { count: "exact", head: true }).eq("status", "pending");
      return JSON.stringify({
        received_this_month: m.received,
        receipts: m.receipts,
        expected_income_not_counted: m.expectedIncome.map((r) => ({ name: r.name, up_to: r.amount })),
        fixed_costs_this_month: m.checklist.map((r) => ({ name: r.name, amount: r.amount, due: r.due, paid: r.paid ? { amount: r.paid.amount, on: r.paid.paid_on, account: r.paid.account } : null, account: r.account, personal: r.personal })),
        fixed_paid: m.fixedPaid,
        fixed_still_to_pay: m.fixedLeft,
        coming_later: m.later.map((r) => ({ name: r.name, amount: r.amount, next_due: r.next_due })),
        other_spending: m.variable,
        by_category: m.byCategory,
        left: m.left,
        statement_lines_waiting: count ?? 0,
        accounts: m.accounts,
        investments: m.investments,
        goals: m.goals,
      });
    }
    case "partner_requests": {
      const { data } = await db.from("partner_requests").select("id, body, kind, status, due_on, created_at, response").in("status", ["new", "accepted"]).order("created_at", { ascending: false }).limit(20);
      return JSON.stringify(data ?? []);
    }
    case "answer_partner": {
      const { error } = await db.from("partner_requests").update({ response: String(input.response), status: String(input.status) }).eq("id", String(input.request_id));
      if (error) throw error;
      return "Replied.";
    }
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}

function nextMonday() {
  const ws = weekStartIST();
  const d = new Date(`${ws}T12:00:00+05:30`);
  return ymdIST(new Date(d.getTime() + 7 * 86_400_000));
}

function quarterOf(d: Date) {
  const ymd = ymdIST(d);
  return `${ymd.slice(0, 4)}-Q${Math.floor((Number(ymd.slice(5, 7)) - 1) / 3) + 1}`;
}
