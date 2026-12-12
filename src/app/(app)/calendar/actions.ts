"use server";
import { currentOwner } from "@/lib/supabase/server";
import { insightFor, moveItem, type EventInsight, type MoveResult } from "@/lib/life/calendar-ops";

export type { EventInsight, MoveResult };

async function owner() {
  if (!(await currentOwner())) throw new Error("Not signed in");
}

export async function moveCalendarItem(input: { kind: "event" | "block" | "task"; id: string; starts_at: string; ends_at: string }): Promise<MoveResult> {
  await owner();
  return moveItem(input);
}

export async function eventInsight(kind: "event" | "block" | "task", id: string): Promise<EventInsight | null> {
  await owner();
  return insightFor(kind, id);
}
