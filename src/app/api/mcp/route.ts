import { NextResponse } from "next/server";
import { ALL_TOOLS, runAnyTool } from "@/lib/brain/all-tools";
import { verifyAccessToken } from "@/lib/mcp/oauth";
import { env } from "@/lib/env";

export const maxDuration = 120;

/**
 * Haven as a remote MCP server (Streamable HTTP, JSON responses) so the Claude app, including
 * voice mode, can reach every inbox, calendar, task and note through Martha's tools.
 */

const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26"];

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

/** Every tool Martha has in the app (tasks, plans, health, money, calls included), in MCP's shape. */
function toolList() {
  return ALL_TOOLS.flatMap((t) => {
    const tool = t as { name?: string; description?: string; input_schema?: Record<string, unknown> };
    return tool.name && tool.input_schema ? [{ name: tool.name, description: tool.description ?? "", inputSchema: tool.input_schema }] : [];
  });
}

const INSTRUCTIONS = `Haven is Nitya's personal system, and these are the tools of Martha, his assistant inside it. Nitya is a man (he/him). It covers all of his email (six Google Workspace accounts and Microsoft for Prospicience, including shared contact@ inboxes), every calendar, Slack, his ClickUp tasks and team, his Notion workspace, Gemini meeting notes, Whoop, his goals and weekly plan, health log and personal money. Times are IST (Asia/Calcutta).
Look things up with the tools before answering. When he directly tells you to do something (add an event, send a message he has described, log a meal), do it and confirm briefly. Messages to other people go through draft_message then send_draft: send straight away only if he told you to send it and what to say; otherwise show him the draft first. Never say something was sent, booked or called unless the tool confirmed it. Never store passwords, PINs, CVVs or OTPs.`;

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
        const text = await runAnyTool(name, args, "mcp");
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


