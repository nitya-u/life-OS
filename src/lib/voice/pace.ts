/**
 * Keeps a phone call feeling like a conversation while Martha works.
 *
 * - If she hasn't said anything after `fillerMs`, the line says a short "one moment".
 * - If she's still busy (silent, mid tool call) after `handoffMs`, the line says she'll
 *   carry on and message him, the call turn ends, and the rest runs in the background
 *   (`onLate` gets the unfinished run). Before this, a slow turn made the call service
 *   time out and retry, and the work was lost.
 * Pure timing logic with no I/O, so it is tested on its own.
 */
export type PaceOptions = {
  fillerMs: number;
  handoffMs: number;
  /** Never cut her off mid-sentence: hand off only after this long without new text. */
  quietMs: number;
  /** Hard stop even if she keeps talking in bursts. */
  maxMs: number;
  filler: () => string;
  handoff: string;
  onLate: (finished: Promise<string>) => void;
};

export async function pacedTurn(run: (onText: (t: string) => void) => Promise<string>, emit: (t: string) => void, o: PaceOptions): Promise<"done" | "handed_off"> {
  const t0 = Date.now();
  let lastText = 0;
  let spoke = false;
  let closed = false;
  const finished = run((t) => {
    if (closed) return;
    spoke = true;
    lastText = Date.now();
    emit(t);
  });
  const filler = setTimeout(() => {
    if (!spoke && !closed) {
      emit(o.filler() + " ");
      lastText = Date.now();
    }
  }, o.fillerMs);
  try {
    const outcome = await new Promise<"done" | "handed_off">((resolve, reject) => {
      finished.then(() => resolve("done"), reject);
      const tick = () => {
        const now = Date.now();
        const quiet = now - (lastText || t0) >= o.quietMs;
        if ((now - t0 >= o.handoffMs && quiet) || now - t0 >= o.maxMs) return resolve("handed_off");
        timer = setTimeout(tick, 250);
      };
      let timer = setTimeout(tick, o.handoffMs);
      finished.finally(() => clearTimeout(timer)).catch(() => {});
    });
    if (outcome === "handed_off") {
      closed = true;
      emit(" " + o.handoff);
      o.onLate(finished);
    }
    return outcome;
  } finally {
    clearTimeout(filler);
  }
}

const FILLERS = ["One moment.", "Mm, one sec.", "Sure, give me a second.", "Okay, one moment."];
export const pickFiller = () => FILLERS[Math.floor(Math.random() * FILLERS.length)];
export const HANDOFF = "This is taking me a little longer. I'll keep going and message you the moment it's done.";
