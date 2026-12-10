import type Anthropic from "@anthropic-ai/sdk";

/**
 * What Martha keeps of a chat between messages (audit item 5): the real turns, including what she
 * looked up and what came back, so she doesn't repeat look-ups or actions. The pure rules live here;
 * the chat route reads and writes the chat_sessions table.
 */
export type Msg = Anthropic.Beta.BetaMessageParam;
type Block = { type: string; [k: string]: unknown };

/** A conversation left alone this long starts fresh: old look-ups would be stale. */
export const IDLE_MS = 30 * 60 * 1000;
/** Longest look-up result kept once the reply is written. */
export const RESULT_CHARS = 3000;
/** Size cap for the stored conversation (about 15k tokens). */
export const STORE_CHARS = 60_000;

const blocks = (m: Msg): Block[] => (Array.isArray(m.content) ? (m.content as unknown as Block[]) : []);
/** A turn Nitya typed (not a set of look-up results): the only safe place to cut. */
const typedTurn = (m: Msg) => m.role === "user" && (typeof m.content === "string" || blocks(m).every((b) => b.type === "text"));

/**
 * True when the API will accept these turns as history: starts with something Nitya typed, roles
 * alternate, every look-up has its result in the very next turn (and nothing else claims one),
 * and it ends on Martha's finished reply.
 */
export function validConversation(messages: unknown): messages is Msg[] {
  if (!Array.isArray(messages) || !messages.length) return false;
  const ms = messages as Msg[];
  if (!typedTurn(ms[0])) return false;
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    if (!m || (m.role !== "user" && m.role !== "assistant")) return false;
    if (m.role !== (i % 2 === 0 ? "user" : "assistant")) return false;
    if (typeof m.content !== "string" && !Array.isArray(m.content)) return false;
    if (typeof m.content !== "string" && !m.content.length) return false;
    const asked = m.role === "assistant" ? blocks(m).filter((b) => b.type === "tool_use").map((b) => String(b.id)) : [];
    const answered = m.role === "user" ? blocks(m).filter((b) => b.type === "tool_result").map((b) => String(b.tool_use_id)) : [];
    if (m.role === "assistant") {
      const next = ms[i + 1];
      const got = next ? blocks(next).filter((b) => b.type === "tool_result").map((b) => String(b.tool_use_id)) : [];
      if (asked.length !== got.length || asked.some((id) => !got.includes(id))) return false;
    } else if (answered.length) {
      const prev = ms[i - 1];
      const want = prev ? blocks(prev).filter((b) => b.type === "tool_use").map((b) => String(b.id)) : [];
      if (answered.some((id) => !want.includes(id))) return false;
    }
  }
  const last = ms[ms.length - 1];
  return last.role === "assistant";
}

const clip = (s: string) => (s.length > RESULT_CHARS ? `${s.slice(0, RESULT_CHARS)}\n[shortened: look it up again for the rest]` : s);

/**
 * The form a finished exchange is stored in: private reasoning dropped, long look-up results
 * shortened, and the oldest exchanges removed (only at a turn Nitya typed) until it fits.
 * Returns null when what's left isn't a conversation the API would accept.
 */
export function forStore(messages: Msg[]): Msg[] | null {
  let out: Msg[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      out.push(m);
      continue;
    }
    const kept = (m.content as unknown as Block[])
      .filter((b) => b.type === "text" || b.type === "tool_use" || b.type === "tool_result")
      .map((b) => {
        if (b.type === "text") return { type: "text", text: b.text };
        if (b.type === "tool_use") return { type: "tool_use", id: b.id, name: b.name, input: b.input };
        const content = typeof b.content === "string" ? clip(b.content) : clip(JSON.stringify(b.content ?? ""));
        return { type: "tool_result", tool_use_id: b.tool_use_id, content, ...(b.is_error ? { is_error: true } : {}) };
      })
      .filter((b) => b.type !== "text" || String(b.text ?? "").trim());
    // A reply that was only reasoning leaves nothing to keep; say so rather than store an empty turn.
    out.push({ role: m.role, content: kept.length ? kept : [{ type: "text", text: "(no reply)" }] } as unknown as Msg);
  }
  while (out.length > 2 && JSON.stringify(out).length > STORE_CHARS) {
    const cut = out.findIndex((m, i) => i > 0 && typedTurn(m));
    if (cut < 0) return null;
    out = out.slice(cut);
  }
  if (JSON.stringify(out).length > STORE_CHARS * 2) return null;
  return validConversation(out) ? out : null;
}

/** Stored turns to continue from, or null to start fresh (missing, idle too long, or not valid). */
export function resumable(row: { messages: unknown; updated_at: string } | null | undefined, now: number): Msg[] | null {
  if (!row) return null;
  if (now - new Date(row.updated_at).getTime() > IDLE_MS) return null;
  return validConversation(row.messages) ? row.messages : null;
}

/** Turns on screen older than this are left out when the chat is rebuilt: they belong to another day's conversation. */
export const STALE_MS = 6 * 60 * 60 * 1000;

export type ScreenTurn = { role: "user" | "assistant"; text: string; at?: number };

const stamp = (ms: number) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

/**
 * The on-screen turns Martha may rebuild a chat from (used when the stored conversation has gone
 * idle). A chat tab left open for days kept sending Tuesday's "cancel gym today" as if it were
 * new, with no date on it. Here, turns older than STALE_MS are dropped (by their own time when
 * the app sends one, else by when the conversation was last active), and every earlier turn
 * kept that has a time says when it was written. The latest turn (what Nitya just typed) is always kept.
 */
export function freshHistory(turns: ScreenTurn[], lastActive: number | null, now: number): ScreenTurn[] {
  if (!turns.length) return [];
  const latest = turns[turns.length - 1];
  const when = (t: ScreenTurn) => (typeof t.at === "number" && Number.isFinite(t.at) ? t.at : lastActive);
  const earlier = turns.slice(0, -1).filter((t) => {
    const w = when(t);
    return w === null || now - w <= STALE_MS;
  });
  const out = earlier.map((t) => (typeof t.at === "number" && Number.isFinite(t.at) ? { ...t, text: `[${stamp(t.at)}] ${t.text}` } : t));
  return [...out, latest];
}
