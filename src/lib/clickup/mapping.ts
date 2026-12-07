/** Pure mappings between ClickUp tasks and Haven's tasks table (unit-tested). */

export type HavenStatus = "inbox" | "todo" | "doing" | "waiting" | "done" | "dropped";

export function statusFromClickUp(s: { status: string; type: string }): HavenStatus {
  const name = s.status.toLowerCase();
  if (s.type === "closed" || s.type === "done" || /complete|done|closed/.test(name)) return "done";
  if (/wait|block|hold/.test(name)) return "waiting";
  if (/progress|doing|review/.test(name)) return "doing";
  return "todo";
}

/** ClickUp status names in "Nitya's Tasks": to do, in progress, complete. */
export function statusToClickUp(s: HavenStatus, available: string[] = ["to do", "in progress", "complete"]): string {
  const pick = (re: RegExp, fallback: string) => available.find((a) => re.test(a.toLowerCase())) ?? fallback;
  if (s === "done" || s === "dropped") return pick(/complete|done|closed/, "complete");
  if (s === "doing" || s === "waiting") return pick(/progress|doing/, "in progress");
  return pick(/to ?do|open/, "to do");
}

/** Both use 1 = urgent … 4 = low. ClickUp's "no priority" becomes Haven's normal (3). */
export function priorityFromClickUp(p: { id: string } | null): 1 | 2 | 3 | 4 {
  const n = Number(p?.id);
  return n >= 1 && n <= 4 ? (n as 1 | 2 | 3 | 4) : 3;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Matches the Company dropdown option ("Aeries") to a business ("aeries-studio" / "Aeries Studio"). */
export function businessForCompany(company: string | null, businesses: { id: string; slug: string; name: string }[]): string | null {
  if (!company) return null;
  const c = norm(company);
  const exact = businesses.find((b) => norm(b.name) === c || norm(b.slug) === c);
  if (exact) return exact.id;
  const partial = businesses.find((b) => norm(b.name).startsWith(c) || c.startsWith(norm(b.name)) || norm(b.slug).startsWith(c));
  return partial?.id ?? null;
}

/** The reverse: a business name to the dropdown option id. */
export function companyOptionFor(
  business: { slug: string; name: string } | null,
  options: { id: string; name?: string }[],
): string | null {
  if (!business) return null;
  const targets = [norm(business.name), norm(business.slug)];
  const hit =
    options.find((o) => o.name && targets.includes(norm(o.name))) ??
    options.find((o) => o.name && targets.some((t) => t.startsWith(norm(o.name!)) || norm(o.name!).startsWith(t)));
  return hit?.id ?? null;
}

/** Epoch-ms string from ClickUp → ISO, or null. */
export function msToIso(ms: string | number | null | undefined): string | null {
  if (ms === null || ms === undefined || ms === "") return null;
  const n = Number(ms);
  return Number.isFinite(n) ? new Date(n).toISOString() : null;
}
