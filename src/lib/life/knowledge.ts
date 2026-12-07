import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { ymdIST } from "./format";

/**
 * Everything Martha knows about Nitya, rendered as compact text for prompts:
 * compass, quests, business priorities, ideal week, team, and taught/observed notes.
 */
export async function knowledgeText(opts: { includePeople?: boolean } = {}) {
  const db = adminClient();
  const today = ymdIST();
  const [compass, quests, businesses, notes, ideal, people, areas] = await Promise.all([
    db.from("life_compass").select("values_text, future_sketch, this_year, income_target_monthly, income_currency, onboarding_step").eq("id", 1).maybeSingle(),
    db.from("quests").select("id, title, lane, goal, system, weekly_hours, progress, raises_income, ends_on").eq("status", "active"),
    db.from("businesses").select("slug, name, priority, focus, status").eq("active", true).order("priority", { ascending: true, nullsFirst: false }),
    db.from("martha_notes").select("id, kind, body, example, source, valid_until, people(name), businesses(name)").eq("active", true).order("created_at", { ascending: false }).limit(120),
    db.from("settings").select("value").eq("key", "ideal_week").maybeSingle(),
    opts.includePeople ? db.from("people").select("id, name, role, strengths, is_team, can_delegate_to, businesses(name)").eq("is_team", true).limit(80) : Promise.resolve({ data: null }),
    db.from("life_areas").select("slug, name, status, status_note, target_hours_week").order("sort"),
  ]);
  const c = compass.data;
  const lines: string[] = [];
  if (c && (c.values_text || c.future_sketch || c.this_year)) {
    lines.push("## Compass");
    if (c.values_text) lines.push(`What matters: ${c.values_text}`);
    if (c.this_year) lines.push(`A great year: ${c.this_year}`);
    if (c.future_sketch) lines.push(`5-10 years: ${c.future_sketch}`);
    if (c.income_target_monthly) lines.push(`Monthly personal income target: ${c.income_target_monthly} ${c.income_currency}`);
  } else {
    lines.push("## Compass\nNot set yet: goal discovery hasn't happened. Gently offer it when relevant.");
  }
  if (quests.data?.length) {
    lines.push("## Active quests (90-day goals)");
    for (const q of quests.data) lines.push(`- [${q.id}] ${q.title} (lane ${q.lane}${q.raises_income ? ", raises income" : ""}; ${q.progress}% done${q.weekly_hours ? `; ${q.weekly_hours}h/week` : ""}${q.system ? `; habit: ${q.system}` : ""}${q.ends_on ? `; ends ${q.ends_on}` : ""})`);
  }
  if (areas.data?.some((a) => a.status)) {
    lines.push("## Areas (traffic lights)");
    for (const a of areas.data) if (a.status) lines.push(`- ${a.name}: ${a.status}${a.status_note ? ` (${a.status_note})` : ""}`);
  }
  if (businesses.data?.length) {
    lines.push("## Businesses, in Nitya's priority order");
    for (const b of businesses.data) lines.push(`- ${b.slug} (${b.name})${b.priority ? ` priority ${b.priority}` : ""}${b.status ? `, ${b.status}` : ""}${b.focus ? `: focus "${b.focus}"` : ""}`);
  }
  if (ideal.data?.value) lines.push(`## Ideal week\n${JSON.stringify(ideal.data.value)}`);
  const { data: fit } = await db.from("fitness_profile").select("goal_summary, calories_kcal, protein_g, water_ml, training_days, diet_style, constraints_note, confirmed_at").eq("id", 1).maybeSingle();
  if (fit) {
    lines.push(`## Fitness${fit.confirmed_at ? "" : " (draft from old notes: NOT confirmed by Nitya yet, ask him about his goals)"}`);
    if (fit.goal_summary) lines.push(`Goals: ${fit.goal_summary}`);
    lines.push(`Targets: ${fit.calories_kcal ?? "?"} kcal, ${fit.protein_g ?? "?"} g protein, ${fit.water_ml ?? "?"} ml water; training ${JSON.stringify(fit.training_days)}`);
    if (fit.diet_style) lines.push(`Food: ${fit.diet_style}`);
    if (fit.constraints_note) lines.push(`Constraints: ${fit.constraints_note}`);
  }
  const active = (notes.data ?? []).filter((n) => !n.valid_until || n.valid_until >= today) as unknown as {
    id: string;
    kind: string;
    body: string;
    example: string | null;
    source: string;
    valid_until: string | null;
    people: { name: string } | null;
    businesses: { name: string } | null;
  }[];
  if (active.length) {
    lines.push("## What Martha knows about Nitya (taught by Nitya or observed; follow these)");
    for (const n of active) {
      const about = [n.people?.name, n.businesses?.name].filter(Boolean).join(", ");
      lines.push(`- (${n.kind}${n.source === "observed" ? ", observed" : ""}${about ? `, about ${about}` : ""}${n.valid_until ? `, until ${n.valid_until}` : ""}) ${n.body}${n.example ? ` e.g. "${n.example}"` : ""}`);
    }
  }
  if (people.data?.length) {
    lines.push("## Team Nitya can delegate to");
    for (const p of people.data as unknown as { id: string; name: string; role: string | null; strengths: string | null; can_delegate_to: boolean; businesses: { name: string } | null }[]) {
      lines.push(`- [${p.id}] ${p.name}${p.role ? `, ${p.role}` : ""}${p.businesses ? ` (${p.businesses.name})` : ""}${p.strengths ? `; good for: ${p.strengths}` : ""}${p.can_delegate_to ? "" : " (not for delegation)"}`);
    }
  }
  return lines.join("\n");
}
