import { describe, expect, it } from "vitest";
import { freshHistory, STALE_MS } from "@/lib/brain/chat-memory";
import { splitTasks, type TaskListRow } from "@/lib/life/task-list";

const NOW = Date.parse("2026-12-10T09:00:00Z"); // Thu 10 Dec, 14:30 IST

describe("freshHistory", () => {
  it("drops another day's turns by their own time and dates the ones kept", () => {
    const out = freshHistory(
      [
        { role: "user", text: "Cancel gym today", at: NOW - 2 * 86_400_000 },
        { role: "assistant", text: "Done", at: NOW - 2 * 86_400_000 },
        { role: "user", text: "Earlier today", at: NOW - 3600_000 },
        { role: "assistant", text: "ok", at: NOW - 3500_000 },
        { role: "user", text: "Plan the rest of my day", at: NOW },
      ],
      null,
      NOW,
    );
    expect(out.map((t) => t.text.replace(/^\[[^\]]+\] /, ""))).toEqual(["Earlier today", "ok", "Plan the rest of my day"]);
    expect(out[0].text).toMatch(/^\[Thu 10 Dec/);
    expect(out[2].text).toBe("Plan the rest of my day");
  });

  it("drops undated turns when the conversation was last active long ago", () => {
    const turns = [
      { role: "user" as const, text: "Cancel gym today" },
      { role: "assistant" as const, text: "Done" },
      { role: "user" as const, text: "Plan my day" },
    ];
    expect(freshHistory(turns, NOW - STALE_MS - 1, NOW)).toEqual([{ role: "user", text: "Plan my day" }]);
    expect(freshHistory(turns, NOW - 60_000, NOW)).toHaveLength(3);
  });
});

describe("splitTasks", () => {
  const row = (p: Partial<TaskListRow>): TaskListRow => ({ id: "x", title: "t", priority: 1, due_at: null, status: "todo", owner: "me", horizon: null, blocked_on: null, businesses: null, assignee: null, ...p });

  it("keeps handed-off and tracked tasks out of Nitya's own list", () => {
    const out = splitTasks(
      [
        row({ id: "a", title: "Alvaro B2G Proposal", assignee: { name: "Nitya Umat" } }),
        row({ id: "b", title: "HDFC disposal", owner: "delegate", status: "doing", assignee: { name: "Rahela Narmawala" } }),
        row({ id: "c", title: "Track Anmol's concepts", owner: "someone_else", status: "inbox" }),
      ],
      new Date(NOW),
    );
    expect(out.mine.map((t) => t.id)).toEqual(["a"]);
    expect(out.with_team).toMatchObject([{ id: "b", with: "Rahela Narmawala" }]);
    expect(out.tracking.map((t) => t.id)).toEqual(["c"]);
  });

  it("gives due dates as IST days", () => {
    // ClickUp stores a Friday 11 Dec due date as 22:30 UTC on Thursday.
    const out = splitTasks([row({ due_at: "2026-12-10T22:30:00+00:00" }), row({ due_at: "2026-12-07T22:30:00+00:00" })], new Date(NOW));
    expect(out.today).toBe("Thu 10 Dec");
    expect(out.mine[0]).toMatchObject({ due: "Fri 11 Dec", due_in_days: 1 });
    expect(out.mine[1]).toMatchObject({ due: "Tue 8 Dec", overdue_days: 2 });
  });
});
