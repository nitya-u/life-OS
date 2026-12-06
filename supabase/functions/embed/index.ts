// Supabase Edge Function: free text embeddings with gte-small (384 dims).
// Called by the app's background jobs with the legacy service_role JWT (anon callers get 403).
//   POST { "inputs": ["text", ...] }  ->  { "embeddings": [[...384 floats], ...] }
// Deploy: supabase functions deploy embed
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const session = new Supabase.ai.Session("gte-small");

/** The gateway has already verified the JWT signature (verify_jwt); only the service role may call. */
function isServiceRole(req: Request): boolean {
  const token = req.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
  try {
    const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), "=")));
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  if (!isServiceRole(req)) return new Response("forbidden", { status: 403 });
  const { inputs } = (await req.json()) as { inputs?: unknown };
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > 64) {
    return Response.json({ error: "inputs must be an array of 1-64 strings" }, { status: 400 });
  }
  const embeddings: number[][] = [];
  for (const text of inputs) {
    // gte-small reads at most 512 tokens; callers chunk long text first.
    const v = await session.run(String(text), { mean_pool: true, normalize: true });
    embeddings.push(v as number[]);
  }
  return Response.json({ embeddings });
});
