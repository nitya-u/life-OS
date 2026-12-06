import type { MarthaTurn } from "../brain/martha";

export type OaiMessage = { role: "system" | "user" | "assistant" | "tool"; content: string | { type: string; text?: string }[] | null };

const flat = (c: OaiMessage["content"]) => (typeof c === "string" ? c : (c ?? []).map((p) => p.text ?? "").join(""));

/** OpenAI-style messages (from ElevenLabs) to alternating Claude turns; system/tool messages dropped. */
export function toMarthaHistory(messages: OaiMessage[]): MarthaTurn[] {
  const out: MarthaTurn[] = [];
  for (const m of messages) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    const text = flat(m.content).trim();
    if (!text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === m.role) prev.content = `${prev.content}\n${text}`;
    else out.push({ role: m.role, content: text });
  }
  if (out[0]?.role === "assistant") out.unshift({ role: "user", content: "(call connected)" });
  return out;
}

