"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { serverClient, currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { draftWeekPlan } from "@/lib/life/planner";
import { triageTasks, writeBrief } from "@/lib/life/triage";
import { pushPlanToCalendar } from "@/lib/life/calendar-push";
import { removeTaskBlocks, scheduleTasks, type ScheduleResult } from "@/lib/life/timeblock-run";
import { isLane } from "@/lib/life/lanes";
import { delegateTaskTo, dismissTask, type DismissKind } from "@/lib/life/delegate";
import { after } from "next/server";
import { pushTaskNow } from "@/lib/clickup/sync";

async function db() {
  if (!(await currentOwner())) throw new Error("Not signed in");
  return serverClient();
}
const str = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v || null;
};
const num = (f: FormData, k: string) => {
  const v = Number(String(f.get(k) ?? "").replace(/[,₹$\s]/g, ""));
  return Number.isFinite(v) && String(f.get(k) ?? "").trim() !== "" ? v : null;
};
const done = (...paths: string[]) => {
  for (const p of paths) revalidatePath(p);
  revalidatePath("/", "layout");
};

// ---------- Quick capture (mobile) ----------
export async function captureTask(form: FormData) {
  const title = str(form, "title");
  if (!title) return;
  const due = str(form, "due");
  await (await db()).from("tasks").insert({
    title,
    business_id: str(form, "business_id"),
    lane: isLane(str(form, "lane")) ? str(form, "lane") : null,
    priority: Number(str(form, "priority") ?? 3),
    due_at: due ? new Date(`${due}T18:00:00+05:30`).toISOString() : null,
    status: "todo",
    created_by: "me",
  });
  done("/today");
}

export async function captureExpense(form: FormData) {
  const amount = num(form, "amount");
  if (!amount || amount <= 0) return;
  await (await db()).from("expenses").insert({
    amount,
    currency: str(form, "currency") ?? "INR",
    merchant: str(form, "merchant"),
    category: str(form, "category"),
    paid_by: str(form, "paid_by") ?? "nitya",
    account: str(form, "account"),
    household: true,
    source: "manual",
  });
  done("/money");
}

export async function captureNote(form: FormData) {
  const body = str(form, "body");
  if (!body) return;
  await (await db()).from("quick_notes").insert({ body, business_id: str(form, "business_id"), source: "app" });
  done("/journal");
}

export async function captureJournal(form: FormData) {
  const body = str(form, "body");
  if (!body) return;
  const mood = num(form, "mood");
  await (await db()).from("journal_entries").insert({ body, mood: mood && mood >= 1 && mood <= 5 ? mood : null, source: "manual" });
  done("/journal");
}

export async function captureMeal(form: FormData) {
  const description = str(form, "description");
  if (!description) return;
  await (await db()).from("meals").insert({ description, protein_g: num(form, "protein_g"), est_calories: num(form, "calories"), source: "manual" });
  done("/health");
}

export async function captureWorkout(form: FormData) {
  const kind = str(form, "kind");
  if (!kind) return;
  await (await db()).from("workouts").insert({ kind, duration_min: num(form, "minutes"), started_at: new Date().toISOString(), source: "manual" });
  done("/health");
}

// ---------- Tasks ----------
export async function setTaskLane(id: string, lane: string) {
  if (!isLane(lane)) return;
  await (await db()).from("tasks").update({ lane, classified_at: new Date().toISOString() }).eq("id", id);
  done("/today");
}

export async function snoozeTask(id: string) {
  const d = new Date(Date.now() + 86_400_000);
  await (await db()).from("tasks").update({ due_at: d.toISOString() }).eq("id", id);
  done("/today");
}

// ---------- Delegation ----------
export async function acceptSuggestion(id: string) {
  const d = await db();
  const { data: s } = await d.from("delegation_suggestions").select("task_id, person_id").eq("id", id).single();
  if (!s) return;
  await delegateTaskTo(s.task_id, s.person_id);
  done("/delegate");
}

export async function dismissSuggestion(id: string) {
  await (await db()).from("delegation_suggestions").update({ status: "dismissed", decided_at: new Date().toISOString() }).eq("id", id);
  done("/delegate");
}

export async function refreshSuggestions() {
  await db();
  await triageTasks(60);
  done("/delegate");
}

export async function delegateTo(taskId: string, form: FormData) {
  const personId = str(form, "person_id");
  if (!personId) return;
  await db();
  await delegateTaskTo(taskId, personId, str(form, "brief"));
  done("/delegate");
}

/** Delete / not mine / not a task / closed long ago, with an optional "why" that teaches Martha. */
export async function clearTask(taskId: string, kind: DismissKind, form: FormData) {
  await db();
  await dismissTask(taskId, kind, str(form, "why"));
  after(() => pushTaskNow(taskId));
  done("/delegate", "/tasks", "/today");
}

export async function takeBack(taskId: string) {
  await (await db()).from("tasks").update({ owner: "me", status: "todo", assignee_id: null }).eq("id", taskId);
  after(() => pushTaskNow(taskId));
  done("/delegate");
}

// ---------- Week plan ----------
export async function draftPlan(form: FormData) {
  await db();
  const weekStart = str(form, "week_start") ?? undefined;
  await draftWeekPlan({ weekStart, instruction: str(form, "instruction") ?? undefined, createdBy: "me" });
  done("/week");
}

export async function approvePlan(planId: string) {
  const d = await db();
  const { data: plan } = await d.from("week_plans").select("week_start").eq("id", planId).single();
  if (!plan) return;
  await d.from("week_plans").update({ status: "superseded" }).eq("week_start", plan.week_start).eq("status", "approved");
  await d.from("week_plans").update({ status: "approved", approved_at: new Date().toISOString() }).eq("id", planId);
  done("/week");
}

export async function addPlanToCalendar(planId: string) {
  await db();
  await pushPlanToCalendar(planId);
  done("/week");
}

// ---------- Time-blocking tasks ----------
export async function scheduleTaskBlocks(items: { id: string; minutes: number }[], weekends: boolean): Promise<ScheduleResult> {
  await db();
  const clean = (Array.isArray(items) ? items : []).filter((i) => typeof i?.id === "string" && Number.isFinite(i.minutes)).slice(0, 60);
  const out = await scheduleTasks(clean, { weekends: !!weekends });
  done("/week", "/today");
  return out;
}

export async function unscheduleTask(taskId: string) {
  await db();
  await removeTaskBlocks({ taskId });
  done("/week", "/today");
}

export async function undoTaskBatch(batchId: string) {
  await db();
  await removeTaskBlocks({ batchId });
  done("/week", "/today");
}

export async function removeBlock(blockId: string) {
  await (await db()).from("plan_blocks").delete().eq("id", blockId);
  done("/week");
}

export async function markBlock(blockId: string, outcome: "kept" | "moved" | "skipped") {
  await (await db()).from("plan_blocks").update({ outcome }).eq("id", blockId);
  done("/week");
}

export async function refreshBrief() {
  await db();
  await writeBrief();
  done("/");
}

// ---------- Goals ----------
export async function saveCompass(form: FormData) {
  await (await db()).from("life_compass").upsert({
    id: 1,
    values_text: str(form, "values_text"),
    this_year: str(form, "this_year"),
    future_sketch: str(form, "future_sketch"),
    income_target_monthly: num(form, "income_target_monthly"),
    updated_at: new Date().toISOString(),
  });
  done("/goals");
}

export async function saveQuest(form: FormData) {
  const title = str(form, "title");
  if (!title) return;
  const lane = str(form, "lane");
  const row = {
    title,
    lane: isLane(lane) ? lane : "goal",
    goal: str(form, "goal"),
    why: str(form, "why"),
    system: str(form, "system"),
    weekly_hours: num(form, "weekly_hours"),
    raises_income: form.get("raises_income") === "on",
    ends_on: str(form, "ends_on") ?? new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10),
    plan: (str(form, "plan") ?? "")
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean)
      .map((step) => ({ step, done: false })),
  };
  const id = str(form, "id");
  const d = await db();
  if (id) await d.from("quests").update(row).eq("id", id);
  else await d.from("quests").insert(row);
  done("/goals");
}

export async function setQuestProgress(id: string, form: FormData) {
  const p = num(form, "progress");
  if (p == null) return;
  await (await db()).from("quests").update({ progress: Math.max(0, Math.min(100, Math.round(p))) }).eq("id", id);
  done("/goals");
}

export async function toggleQuestStep(id: string, index: number) {
  const d = await db();
  const { data } = await d.from("quests").select("plan").eq("id", id).single();
  const plan = (data?.plan ?? []) as { step: string; done?: boolean }[];
  if (!plan[index]) return;
  plan[index].done = !plan[index].done;
  const progress = Math.round((plan.filter((p) => p.done).length / plan.length) * 100);
  await d.from("quests").update({ plan, progress }).eq("id", id);
  done("/goals");
}

export async function setQuestStatus(id: string, status: "active" | "paused" | "done" | "dropped") {
  await (await db()).from("quests").update({ status }).eq("id", id);
  done("/goals");
}

export async function setAreaStatus(slug: string, status: "green" | "amber" | "red") {
  const d = await db();
  await d.from("life_areas").update({ status }).eq("slug", slug);
  await d.from("businesses").update({ status }).eq("slug", slug);
  done("/goals");
}

// ---------- Businesses / priorities ----------
export async function saveBusinessFocus(slug: string, form: FormData) {
  await (await db()).from("businesses").update({ focus: str(form, "focus"), priority: num(form, "priority") }).eq("slug", slug);
  done(`/b/${slug}`, "/priorities");
}

export async function movePriority(slug: string, dir: -1 | 1) {
  const d = await db();
  const { data } = await d.from("businesses").select("slug, priority, name").eq("active", true).neq("slug", "personal").order("priority", { ascending: true, nullsFirst: false }).order("name");
  const list = (data ?? []).map((b) => b.slug);
  const i = list.indexOf(slug);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await Promise.all(list.map((s, k) => d.from("businesses").update({ priority: k + 1 }).eq("slug", s)));
  done("/priorities");
}

export async function addScenario(form: FormData) {
  const body = str(form, "body");
  if (!body) return;
  await (await db()).from("martha_notes").insert({ kind: "context", body, business_id: str(form, "business_id"), valid_until: str(form, "valid_until"), source: "taught" });
  if (form.get("replan") === "on") await draftWeekPlan({ instruction: `Nitya just told me: ${body}`, createdBy: "me" }).catch((e) => console.error(e));
  done("/priorities", "/week");
}

// ---------- What Martha knows ----------
export async function teachMartha(form: FormData) {
  const body = str(form, "body");
  if (!body) return;
  await (await db()).from("martha_notes").insert({ kind: str(form, "kind") ?? "habit", body, example: str(form, "example"), source: "taught", valid_until: str(form, "valid_until") });
  done("/martha");
}

export async function toggleNote(id: string, active: boolean) {
  await (await db()).from("martha_notes").update({ active }).eq("id", id);
  done("/martha");
}

export async function editNote(id: string, form: FormData) {
  const body = str(form, "body");
  if (!body) return;
  await (await db()).from("martha_notes").update({ body, confidence: 1 }).eq("id", id);
  done("/martha");
}

export async function deleteNote(id: string) {
  await (await db()).from("martha_notes").delete().eq("id", id);
  done("/martha");
}

// ---------- Money ----------
export async function addRecurring(form: FormData) {
  const name = str(form, "name");
  const amount = num(form, "amount");
  if (!name || amount == null) return;
  await (await db()).from("recurring_items").insert({
    name,
    amount,
    kind: str(form, "kind") ?? "expense",
    currency: str(form, "currency") ?? "INR",
    cadence: str(form, "cadence") ?? "monthly",
    category: str(form, "category"),
    owner: str(form, "owner") ?? "joint",
    next_due: str(form, "next_due"),
    account: str(form, "account"),
    due_day: (() => {
      const d = num(form, "due_day");
      return d != null && d >= 1 && d <= 31 ? Math.round(d) : null;
    })(),
    personal: form.get("personal") !== "no",
  });
  done("/money");
}

export async function removeRecurring(id: string) {
  await (await db()).from("recurring_items").update({ active: false }).eq("id", id);
  done("/money");
}

export async function addInvestment(form: FormData) {
  const name = str(form, "name");
  const value = num(form, "value");
  if (!name || value == null) return;
  await (await db()).from("investments").insert({
    name,
    value,
    kind: str(form, "kind") ?? "other",
    institution: str(form, "institution"),
    monthly_contribution: num(form, "monthly_contribution"),
    owner: str(form, "owner") ?? "joint",
    currency: str(form, "currency") ?? "INR",
  });
  done("/money");
}

export async function addMoneyGoal(form: FormData) {
  const name = str(form, "name");
  const target = num(form, "target");
  if (!name || target == null) return;
  await (await db()).from("money_goals").insert({ name, target, saved: num(form, "saved") ?? 0, target_date: str(form, "target_date"), owner: str(form, "owner") ?? "joint" });
  done("/money");
}

// ---------- Household ----------
export async function addHouseholdItem(form: FormData) {
  const title = str(form, "title");
  if (!title) return;
  await (await db()).from("life_admin").insert({
    title,
    category: str(form, "category") ?? "home",
    provider: str(form, "provider"),
    kept_in: str(form, "kept_in"),
    renews_on: str(form, "renews_on"),
    premium: num(form, "premium"),
    shared: form.get("shared") === "on",
    notes: str(form, "notes"),
  });
  done("/household");
}

export async function answerRequest(id: string, status: "accepted" | "done" | "declined", form: FormData) {
  const d = await db();
  const response = str(form, "response");
  const { data: req } = await d.from("partner_requests").select("body, kind, task_id, due_on").eq("id", id).single();
  let taskId = req?.task_id ?? null;
  if (status === "accepted" && req && !taskId && req.kind === "task") {
    const { data: t } = await d
      .from("tasks")
      .insert({ title: req.body.slice(0, 120), details: "Asked by your wife in Haven", lane: "family", status: "todo", requested_by_partner: true, due_at: req.due_on ? new Date(`${req.due_on}T18:00:00+05:30`).toISOString() : null, created_by: "me" })
      .select("id")
      .single();
    taskId = t?.id ?? null;
  }
  await d.from("partner_requests").update({ status, response, task_id: taskId }).eq("id", id);
  done("/household");
}

/** Invites Nitya's wife: creates her login (magic link, no password) and household membership. */
export async function invitePartner(form: FormData) {
  await db();
  const email = (str(form, "email") ?? "").toLowerCase();
  const name = str(form, "name") ?? "Partner";
  if (!email.includes("@")) return;
  const admin = adminClient();
  let userId: string | null = null;
  const { data: created, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (created?.user) userId = created.user.id;
  else if (error) {
    const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
    userId = list?.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
  }
  await admin.from("household_members").upsert({ email, name, role: "partner", user_id: userId, active: true }, { onConflict: "email" });
  done("/settings");
  redirect("/settings?partner=invited");
}

export async function removePartner(id: string) {
  await db();
  await adminClient().from("household_members").update({ active: false }).eq("id", id);
  done("/settings");
}

// ---------- Task horizon (Today / This week / Long run, and what it's stuck on) ----------
export async function setTaskHorizon(taskId: string, horizon: string, form?: FormData) {
  const h = horizon === "auto" ? null : (["today", "week", "long"] as const).find((x) => x === horizon) ?? null;
  const blocked = form ? str(form, "blocked_on") : undefined;
  const patch: Record<string, unknown> = { horizon: h, horizon_set_at: new Date().toISOString() };
  if (blocked !== undefined) patch.blocked_on = blocked;
  if (h !== "long" && blocked === undefined) patch.blocked_on = null;
  await (await db()).from("tasks").update(patch).eq("id", taskId);
  done("/", "/tasks", "/today");
}

/** "Not today": due tomorrow evening (IST), and drop a manual Today ranking so it falls back to This week. */
export async function pushToTomorrow(taskId: string) {
  const d = await db();
  const tomorrow = new Date(Date.now() + 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const { data } = await d.from("tasks").select("horizon").eq("id", taskId).maybeSingle();
  await d
    .from("tasks")
    .update({ due_at: new Date(`${tomorrow}T18:00:00+05:30`).toISOString(), ...(data?.horizon === "today" ? { horizon: null, horizon_set_at: new Date().toISOString() } : {}) })
    .eq("id", taskId);
  done("/", "/tasks", "/today");
}

export async function refreshBriefNow() {
  await db();
  await writeBrief({ syncWhoop: false });
  done("/");
}
