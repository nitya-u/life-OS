import { NextResponse } from "next/server";
import { ALL_TOOLS, runAnyTool } from "@/lib/brain/all-tools";
import { safeEqual } from "@/lib/connectors/store";

export const maxDuration = 120;

/**
 * Martha's full tool set as an MCP server for her OpenAI Realtime voice (phone and in-app
 * calls). Same tools and rules as chat; runs with via "voice". Bearer VOICE_LLM_SECRET only.
 */

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

function authorized(req: Request) {
  const secret = process.env.VOICE_LLM_SECRET;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!secret && !!got && safeEqual(got, secret);
}

const tools = () =>
  ALL_TOOLS.flatMap((t) => {
    const tool = t as { name?: string; description?: string; input_schema?: Record<string, unknown> };
    return tool.name && tool.input_schema ? [{ name: tool.name, description: tool.description ?? "", inputSchema: tool.input_schema }] : [];
  });

async function handle(msg: Rpc): Promise<object | null> {
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id ?? null, result });
  switch (msg.method) {
    case "initialize":
      return reply({
        protocolVersion: String(msg.params?.protocolVersion ?? "2025-06-18"),
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "Haven voice", version: "1.0.0" },
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: tools() });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      const t0 = Date.now();
      try {
        const text = await runAnyTool(name, args, "voice");
        console.log("voice-mcp", JSON.stringify({ tool: name, ms: Date.now() - t0 }));
        return reply({ content: [{ type: "text", text }], isError: false });
      } catch (e) {
        console.error("voice-mcp failed", name, e);
        return reply({ content: [{ type: "text", text: `Error: ${(e as Error).message}` }], isError: true });
      }
    }
    default:
      if (msg.method?.startsWith("notifications/")) return null;
      return msg.id === undefined ? null : { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
  }
}

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json()) as Rpc | Rpc[];
  const batch = Array.isArray(body) ? body : [body];
  const results = (await Promise.all(batch.map(handle))).filter((r): r is object => r !== null);
  if (!results.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? results : results[0]);
}

export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
