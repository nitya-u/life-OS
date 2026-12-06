import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { CHAT_TOOLS, runChatTool } from "./chat-tools";
import { CONNECTOR_TOOLS, runConnectorTool } from "./connector-tools";
import { LIFE_TOOLS, isLifeTool, runLifeTool } from "./life-tools";
import type { Via } from "../vault/vault";

const toolName = (t: Anthropic.Beta.BetaToolUnion) => ("name" in t ? t.name : "");
const LIFE_NAMES = new Set(LIFE_TOOLS.map(toolName));

/**
 * Every tool Martha has. Life tools win on a name clash (delegate_task), because they
 * update Haven and ClickUp together.
 */
export const ALL_TOOLS: Anthropic.Beta.BetaToolUnion[] = [...CHAT_TOOLS, ...CONNECTOR_TOOLS.filter((t) => !LIFE_NAMES.has(toolName(t))), ...LIFE_TOOLS];

export async function runAnyTool(name: string, input: Record<string, unknown>, via: Via = "chat"): Promise<string> {
  if (isLifeTool(name)) return runLifeTool(name, input);
  return (await runConnectorTool(name, input, { via })) ?? (await runChatTool(name, input));
}
