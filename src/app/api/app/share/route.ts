import { NextResponse, after } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { runMartha } from "@/lib/brain/martha";
import { sendApns } from "@/lib/app/apns";

export const maxDuration = 300;

/**
 * POST { text, url?, note? }: "Send to Martha" from the iPhone share sheet. Answers at once so the
 * share sheet can close; Martha files it (task, expense, meal, note, reply…) in the background and
 * says what she did in a notification.
 */
export async function POST(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { text?: string; url?: string; note?: string } | null;
  const text = (b?.text ?? "").trim().slice(0, 12_000);
  const url = (b?.url ?? "").trim().slice(0, 2000);
  const note = (b?.note ?? "").trim().slice(0, 2000);
  if (!text && !url) return NextResponse.json({ error: "nothing to send" }, { status: 400 });

  const prompt = [
    "Nitya shared this with you from his iPhone's share sheet. Work out what it is and file it the way you normally would (a task, an expense, a meal, a note to remember, a reply to draft, a calendar item). If it's unclear what he wants, save it to memory and say so in one line.",
    note && `His note: ${note}`,
    url && `Link: ${url}`,
    text && `Shared text:\n${text}`,
    "Finish with one short line saying what you did.",
  ]
    .filter(Boolean)
    .join("\n\n");

  after(async () => {
    try {
      const answer = await runMartha([{ role: "user", content: prompt }], { via: "chat", maxSteps: 8 });
      await sendApns({ title: "Martha", body: (answer || "Got it.").replace(/\s+/g, " ").slice(0, 220), url: "/?martha=1", tag: "share" });
    } catch (e) {
      console.error("app share", e);
      await sendApns({ title: "Martha", body: "I couldn't file what you shared. Try sending it to me in chat.", url: "/?martha=1", tag: "share" }).catch(() => {});
    }
  });
  return NextResponse.json({ ok: true });
}
