import { NextResponse } from "next/server";
import { CHAT_TOOLS, runChatTool } from "@/lib/brain/chat-tools";
import { CONNECTOR_TOOLS, runConnectorTool } from "@/lib/brain/connector-tools";
import { verifyAccessToken } from "@/lib/mcp/oauth";
import { env } from "@/lib/env";

export const maxDuration = 120;

/**
 * Haven as a remote MCP server (Streamable HTTP, JSON responses) so the Claude app, including
 * voice mode, can reach every inbox, calendar, task and note through Martha's tools.
 */

const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26"];

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

function toolList() {
  return [...CONNECTOR_TOOLS, ...CHAT_TOOLS].map((t) => {
    const tool = t as { name: string; description?: string; input_schema: Record<string, unknown> };
    return { name: tool.name, description: tool.description ?? "", inputSchema: tool.input_schema };
  });
}

const INSTRUCTIONS = `Haven is Nitya's personal system. It covers ALL of his email accounts (six Google Workspace accounts and two Outlook mailboxes, including shared contact@ inboxes), every calendar, his ClickUp "Nitya's Tasks" list, Gemini meeting notes, Whoop health data and a private documents vault. Times are IST (Asia/Calcutta). Anything sent on her behalf is drafted with draft_message and waits for his one-tap approval in Haven; never say a message was sent.`;

async function handle(msg: Rpc): Promise<object | null> {
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id ?? null, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "Haven", title: "Haven (Martha)", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: toolList() });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const text = (await runConnectorTool(name, args, { via: "mcp" })) ?? (await runChatTool(name, args));
        return reply({ content: [{ type: "text", text }], isError: false });
      } catch (e) {
        return reply({ content: [{ type: "text", text: `Error: ${(e as Error).message}` }], isError: true });
      }
    }
    default:
      if (msg.method?.startsWith("notifications/")) return null;
      return msg.id === undefined ? null : fail(-32601, `Method not found: ${msg.method}`);
  }
}

function unauthorized() {
  return new NextResponse(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer resource_metadata="${env.appBaseUrl()}/.well-known/oauth-protected-resource/api/mcp", scope="haven"`,
    },
  });
}

export async function POST(req: Request) {
  if (!(await verifyAccessToken(req.headers.get("authorization")))) return unauthorized();
  const body = (await req.json()) as Rpc | Rpc[];
  const batch = Array.isArray(body) ? body : [body];
  const results = (await Promise.all(batch.map(handle))).filter((r): r is object => r !== null);
  if (!results.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? results : results[0], { headers: { "MCP-Protocol-Version": PROTOCOLS[1] } });
}

/** No server-initiated stream; clients fall back to plain POST. */
export async function GET(req: Request) {
  if (!(await verifyAccessToken(req.headers.get("authorization")))) return unauthorized();
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new NextResponse(null, { status: 204 });
}


