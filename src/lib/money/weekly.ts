import "server-only";
import { adminClient } from "../supabase/admin";
import { moneyMonth } from "../life/data";
import { addDays, ymdIST } from "../life/format";
import { money } from "../life/format";
import { notifyNitya } from "../notify";

/**
 * Monday 09:00 IST: ask Nitya to upload last week's statements, and say what's still open.
 * They don't use cash, so the statements are the full picture of what was spent.
 */
export async function weeklyMoneyNudge(now = new Date()) {
  const db = adminClient();
  const today = ymdIST(now);
  const weekAgo = addDays(today, -7);
  const [m, { count: waiting }, { data: recent }, { data: accounts }] = await Promise.all([
    moneyMonth(db as never),
    db.from("statement_lines").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db.from("statement_imports").select("account").gte("created_at", `${weekAgo}T00:00:00+05:30`),
    db.from("money_accounts").select("key, name").eq("active", true).order("sort"),
  ]);
  const uploaded = new Set((recent ?? []).map((r) => r.account));
  const missing = (accounts ?? []).filter((a) => !uploaded.has(a.key)).map((a) => a.name.replace(/ account$/, ""));
  const due = m.checklist.filter((r) => !r.paid && r.personal && r.due && r.due <= today);
  const lines = [
    missing.length ? `Statements to upload: ${missing.join(", ")}.` : "All four statements are in for the week.",
    waiting ? `${waiting} transaction${waiting === 1 ? "" : "s"} waiting for your OK.` : "",
    due.length ? `Due and not ticked: ${due.map((r) => `${r.name} (${money(r.amount)})`).join(", ")}.` : "",
    `This month so far: ${money(m.received)} in, ${money(m.out)} out.`,
  ].filter(Boolean);
  const sent = await notifyNitya({ title: "Weekly money audit", body: lines.join("\n"), url: "/money/audit", tag: "money-audit" });
  return { missing, waiting: waiting ?? 0, due: due.length, sent };
}
