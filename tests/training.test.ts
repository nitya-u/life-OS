import { describe, expect, it } from "vitest";
import { matchExercise, muscleSets, nextTarget, planForDay, resolveExercise } from "@/lib/health/exercises";
import { quickParse } from "@/lib/health/quick-parse";

const PLAN = `## Weekly split
| Day | Session | Where |
|---|---|---|
| Tue | Back + biceps, traps, forearms | Gym |

## Sessions
**Mon – Chest + shoulders + abs**
- Band shoulder warm-up (external rotations, pull-aparts) 2x15
- Incline DB press (neutral grip) 3x8-10
- Hanging knee raise 3x12, cable crunch 3x12, plank 3x40s

**Tue – Back + biceps + traps + forearms**
- Lat pulldown 3x8-10
- Wrist curls + reverse wrist curls 2x15 each, farmer carry 2x40m

**Thu – Legs**
- Leg press 3x10 (no barbell squats)
- Bulgarian split squat 3x8/leg
`;

describe("exercise matching", () => {
  it("finds catalogue lifts from loose wording", () => {
    expect(matchExercise("incline dumbbell press")?.key).toBe("incline-db-press");
    expect(matchExercise("Reverse wrist curls")?.key).toBe("reverse-wrist-curl");
    expect(matchExercise("hammer curls")?.key).toBe("hammer-curl");
    expect(matchExercise("side plank")?.key).toBe("side-plank");
    expect(matchExercise("lateral raises")?.key).toBe("lateral-raise");
  });
  it("keeps unknown lifts with the muscles given", () => {
    expect(resolveExercise("Zercher thing", ["quads", "nonsense"])).toMatchObject({ key: "zercher-thing", muscles: ["quads"] });
  });
});

describe("planForDay", () => {
  it("reads the day's exercises, splitting comma lists", () => {
    const mon = planForDay(PLAN, "mon");
    expect(mon.title).toBe("Chest + shoulders + abs");
    expect(mon.exercises.map((e) => e.key)).toEqual(["band-warmup", "incline-db-press", "hanging-knee-raise", "cable-crunch", "plank"]);
    expect(mon.exercises[1]).toMatchObject({ sets: 3, reps: "8-10" });
  });
  it("splits 'a + b' lists and stops at the next day", () => {
    const tue = planForDay(PLAN, "tue");
    expect(tue.exercises.map((e) => e.key)).toEqual(["lat-pulldown", "wrist-curl", "reverse-wrist-curl", "farmer-carry"]);
    expect(planForDay(PLAN, "thu").exercises.map((e) => e.key)).toEqual(["leg-press", "bulgarian-split-squat"]);
    expect(planForDay(PLAN, "wed").exercises).toEqual([]);
  });
});

describe("nextTarget", () => {
  it("moves up a step when every set hits the top of the range", () => {
    const t = nextTarget([{ reps: 10, weight_kg: 50, seconds: null }, { reps: 10, weight_kg: 50, seconds: null }], "8-10");
    expect(t?.weight_kg).toBe(52.5);
  });
  it("stays when a set fell short", () => {
    const t = nextTarget([{ reps: 10, weight_kg: 12, seconds: null }, { reps: 8, weight_kg: 12, seconds: null }], "8-10");
    expect(t).toMatchObject({ weight_kg: 12, reps: 10 });
  });
});

describe("muscleSets", () => {
  it("counts secondary muscles as half and skips warm-ups", () => {
    const base = { reps: 10, weight_kg: 20, seconds: null, created_at: "", session_id: null };
    const m = muscleSets([
      { ...base, exercise: "Lat pulldown", exercise_key: "lat-pulldown", muscles: ["back"] },
      { ...base, exercise: "Band", exercise_key: "band-warmup", muscles: ["shoulders"] },
    ]);
    expect(m).toEqual({ back: 1, biceps: 0.5 });
  });
});

describe("quickParse", () => {
  const last = { reps: 10, weight_kg: 50, seconds: null };
  it("reads weight x reps", () => {
    expect(quickParse("50x10", null)).toEqual([{ weight_kg: 50, reps: 10, seconds: null, count: 1 }]);
    expect(quickParse("52.5 kg for 8", null)).toEqual([{ weight_kg: 52.5, reps: 8, seconds: null, count: 1 }]);
    expect(quickParse("3 sets of 40 x 12", null)).toEqual([{ weight_kg: 40, reps: 12, seconds: null, count: 3 }]);
    expect(quickParse("20 lbs x 10", null)?.[0].weight_kg).toBe(9.1);
  });
  it("reuses the last weight for bare reps and 'same'", () => {
    expect(quickParse("9 reps", last)).toEqual([{ weight_kg: 50, reps: 9, seconds: null, count: 1 }]);
    expect(quickParse("same again", last)).toEqual([{ weight_kg: 50, reps: 10, seconds: null, count: 1 }]);
    expect(quickParse("45s", null)).toEqual([{ weight_kg: null, reps: null, seconds: 45, count: 1 }]);
  });
  it("leaves anything with an exercise name to Martha", () => {
    expect(quickParse("lat pulldown 50 x 10", last)).toBeNull();
    expect(quickParse("10 reps", null)).toEqual([{ weight_kg: null, reps: 10, seconds: null, count: 1 }]);
  });
});
