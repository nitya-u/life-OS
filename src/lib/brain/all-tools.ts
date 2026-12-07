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
export const ALL_TOOLS: Anthropic.Beta.BetaToolUnion[] = [...CHAT_TOOLS, ...CONNECTOR_TOOLS.filter((t) => !LIFE_NAMES.has(toolName(t))), ...LIFE_TOOLS, ...HEALTH_TOOLS, ...ACTION_TOOLS].map((t) =>
  "strict" in t && t.strict && !STRICT_KEEP.has(toolName(t)) ? { ...t, strict: false } : t,
);

export async function runAnyTool(name: string, input: Record<string, unknown>, via: Via = "chat"): Promise<string> {
  if (isLifeTool(name)) return runLifeTool(name, input);
  if (isHealthTool(name)) return runHealthTool(name, input);
  const acted = await runActionTool(name, input, via);
  if (acted !== null) return acted;
  return (await runConnectorTool(name, input, { via })) ?? (await runChatTool(name, input));
}
