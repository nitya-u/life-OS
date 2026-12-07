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


/** Last 10 digits of a phone number, the key used to match numbers across formats. */
export const last10 = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").slice(-10);

/** The Caller:/Called: numbers the ElevenLabs agent put in its system prompt ("" when absent). */
export function phoneLines(messages: OaiMessage[]): { caller: string; called: string } {
  const sys = messages.filter((m) => m.role === "system").map((m) => flat(m.content)).join("\n");
  return { caller: last10(sys.match(/^\s*Caller:\s*(.*)$/im)?.[1]), called: last10(sys.match(/^\s*Called:\s*(.*)$/im)?.[1]) };
}

const digits = (s: string | undefined) => {
  const d = (s ?? "").replace(/\D/g, "");
  return d.length >= 7 ? d : "";
};

/**
 * Who may talk to Martha by voice. The ElevenLabs agent's system prompt must carry
 *   Caller: {{system__caller_id}}
 *   Called: {{system__called_number}}
 * Phone calls are allowed only when one side is Nitya's own number (her calling in, or Martha
 * calling her). In-app voice has no phone numbers and is already behind her login.
 * If the lines are missing we refuse, so a misconfigured agent can't leak anything.
 */
export function voiceCallerAllowed(messages: OaiMessage[], nityaPhone: string | undefined): boolean {
  const sys = messages.filter((m) => m.role === "system").map((m) => flat(m.content)).join("\n");
  const caller = sys.match(/^\s*Caller:\s*(.*)$/im);
  const called = sys.match(/^\s*Called:\s*(.*)$/im);
  // At least one line must be there; ElevenLabs agents sometimes lose one of the two.
  if (!caller && !called) return false;
  const a = digits(caller?.[1]);
  const b = digits(called?.[1]);
  if (!a && !b) return true;
  const me = digits(nityaPhone);
  if (!me) return false;
  const same = (x: string) => !!x && (x.endsWith(me.slice(-10)) || me.endsWith(x.slice(-10)));
  return same(a) || same(b);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Calls from a number that isn't Nitya's: if VOICE_PASSPHRASE is set, Martha asks for it before
 * anything else. Returns "ok" once a user turn contains the phrase, "ask" while waiting, or
 * "refuse" after 3 wrong answers. Spoken, so compared on words only (case and punctuation ignored).
 */
export function passphraseState(messages: OaiMessage[], passphrase: string | undefined): "ok" | "ask" | "refuse" {
  // Several phrases may be set, separated by "|". Each matches as whole words, or spelled out
  // letter by letter ("H A V E N" matches "haven").
  const wants = (passphrase ?? "").split("|").map(norm).filter(Boolean);
  if (!wants.length) return "refuse";
  const heard = (said: string) => {
    const words = said.split(" ");
    return wants.some((w) => {
      if (` ${said} `.includes(` ${w} `)) return true;
      const target = w.replace(/ /g, "");
      for (let i = 0; i < words.length; i++) {
        let joined = "";
        for (let j = i; j < words.length && joined.length < target.length; j++) {
          joined += words[j];
          if (joined === target && j > i) return true;
        }
      }
      return false;
    });
  };
  let wrong = 0;
  for (const m of messages) {
    if (m.role !== "user") continue;
    const said = norm(flat(m.content));
    if (!said) continue;
    if (heard(said)) return "ok";
    wrong++;
  }
  return wrong >= 3 ? "refuse" : "ask";
}
