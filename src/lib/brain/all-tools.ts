import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { CHAT_TOOLS, runChatTool } from "./chat-tools";
import { CONNECTOR_TOOLS, runConnectorTool } from "./connector-tools";
import { ACTION_TOOLS, runActionTool } from "./action-tools";
import { LIFE_TOOLS, isLifeTool, runLifeTool } from "./life-tools";
import { HEALTH_TOOLS, isHealthTool, runHealthTool } from "./health-tools";
import type { Via } from "../vault/vault";

const toolName = (t: Anthropic.Beta.BetaToolUnion) => ("name" in t ? t.name : "");
const LIFE_NAMES = new Set(LIFE_TOOLS.map(toolName));

const STRICT_KEEP = new Set(["draft_message", "send_draft", "calendar_change", "call_person", "delegate_task", "vault_save"]);

/**
 * Every tool Martha has. Life tools win on a name clash (delegate_task), because they
 * update Haven and ClickUp together. The API allows at most 20 strict tools per request,
 * so only the ones that act on the world stay strict.
 */
const MERGED: Anthropic.Beta.BetaToolUnion[] = [...CHAT_TOOLS, ...CONNECTOR_TOOLS.filter((t) => !LIFE_NAMES.has(toolName(t))), ...LIFE_TOOLS, ...HEALTH_TOOLS, ...ACTION_TOOLS].map((t) =>
  "strict" in t && t.strict && !STRICT_KEEP.has(toolName(t)) ? { ...t, strict: false } : t,
);

/** API limits across all strict tools in one request; going over fails every chat call with a 400. */
export const STRICT_LIMITS = { tools: 20, unionParams: 16 };

/** Properties typed as a union (type: [...] or anyOf), counted the way the API does, nested ones included. */
export function unionParams(schema: unknown): number {
  if (!schema || typeof schema !== "object") return 0;
  const s = schema as Record<string, unknown>;
  let n = 0;
  for (const v of Object.values((s.properties as Record<string, Record<string, unknown>>) ?? {})) {
    if (Array.isArray(v.type) || v.anyOf) n++;
    n += unionParams(v) + unionParams(v.items);
    for (const a of (v.anyOf as unknown[]) ?? []) n += unionParams(a);
  }
  return n;
}

/** Safety net: if the strict tools ever go over a limit, later ones drop to non-strict instead of breaking chat. */
function withinStrictLimits(tools: Anthropic.Beta.BetaToolUnion[]): Anthropic.Beta.BetaToolUnion[] {
  let count = 0;
  let unions = 0;
  return tools.map((t) => {
    if (!("strict" in t) || !t.strict) return t;
    const u = unionParams("input_schema" in t ? t.input_schema : null);
    if (count + 1 > STRICT_LIMITS.tools || unions + u > STRICT_LIMITS.unionParams) {
      console.warn(`tool ${toolName(t)} made non-strict: strict limits reached`);
      return { ...t, strict: false };
    }
    count++;
    unions += u;
    return t;
  });
}

/**
 * The tool list is ~20k tokens and identical on every call, so its last entry carries a one-hour
 * cache point: chat, Slack and voice all reuse it, whatever system prompt follows (audit item 4).
 */
function withCachePoint(tools: Anthropic.Beta.BetaToolUnion[]): Anthropic.Beta.BetaToolUnion[] {
  return tools.map((t, i) => (i === tools.length - 1 ? ({ ...t, cache_control: { type: "ephemeral", ttl: "1h" } } as Anthropic.Beta.BetaToolUnion) : t));
}

export const ALL_TOOLS: Anthropic.Beta.BetaToolUnion[] = withCachePoint(withinStrictLimits(MERGED));

export async function runAnyTool(name: string, input: Record<string, unknown>, via: Via = "chat"): Promise<string> {
  if (isLifeTool(name)) return runLifeTool(name, input);
  if (isHealthTool(name)) return runHealthTool(name, input);
  const acted = await runActionTool(name, input, via);
  if (acted !== null) return acted;
  return (await runConnectorTool(name, input, { via })) ?? (await runChatTool(name, input));
}
export const MERGED_FOR_TEST = MERGED;
