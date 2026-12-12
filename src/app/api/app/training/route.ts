import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyDevice } from "@/lib/widget/devices";
import * as T from "@/lib/health/training";

/**
 * The native training mode (12 Dec): the same steps as /health/train, for the paired device.
 * GET = state. POST {action, ...} = start | pick | begin | end | log | say | edit | remove | finish; returns the new state.
 */
const unauthorized = () => NextResponse.json({ error: "unauthorized" }, { status: 401 });

export async function GET(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return unauthorized();
  return NextResponse.json({ state: await T.trainingState() }, { headers: { "Cache-Control": "no-store" } });
}

const SetNums = z.object({ reps: z.number().nullable(), weight_kg: z.number().nullable(), seconds: z.number().nullable() });
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("pick"), name: z.string().min(1).max(120) }),
  z.object({ action: z.literal("begin") }),
  z.object({ action: z.literal("end") }),
  z.object({ action: z.literal("log"), set: SetNums }),
  z.object({ action: z.literal("say"), text: z.string().min(1).max(500) }),
  z.object({ action: z.literal("edit"), id: z.string().uuid(), set: SetNums }),
  z.object({ action: z.literal("remove"), id: z.string().uuid() }),
  z.object({ action: z.literal("finish") }),
]);

export async function POST(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return unauthorized();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const b = parsed.data;
  let reply: string | undefined;
  let finished: T.Summary | null | undefined;
  try {
    switch (b.action) {
      case "start":
        await T.startSession();
        break;
      case "pick":
        await T.switchExercise(b.name);
        break;
      case "begin":
        await T.beginSet();
        break;
      case "end":
        await T.endSet();
        break;
      case "log": {
        const [set] = await T.logSets([{ ...b.set, exercise: null }]);
        if (set) reply = `Logged ${set.exercise} ${set.seconds ? `${set.seconds}s` : `${set.weight_kg ?? 0} kg × ${set.reps ?? "?"}`}.`;
        break;
      }
      case "say": {
        const r = await T.logFromText(b.text);
        reply = r.text;
        finished = r.finished;
        break;
      }
      case "edit":
        await T.updateSet(b.id, b.set);
        break;
      case "remove":
        await T.deleteSet(b.id);
        break;
      case "finish":
        finished = await T.finishSession();
        break;
    }
    return NextResponse.json({ state: await T.trainingState(), reply, finished: finished ?? null });
  } catch (e) {
    console.error("app training", e);
    return NextResponse.json({ state: await T.trainingState(), error: String((e as Error).message ?? e) });
  }
}
