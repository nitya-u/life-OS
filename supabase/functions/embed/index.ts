// Supabase Edge Function: free text embeddings with gte-small (384 dims).
// Called only by the app's background jobs, with a Supabase secret key (sb_secret_...) on the
// `apikey` header. Deployed with verify_jwt = false because the platform's JWT check doesn't
// understand the new non-JWT keys, so the key is checked here instead.
//   POST { "inputs": ["text", ...] }  ->  { "embeddings": [[...384 floats], ...] }
// Deploy: supabase functions deploy embed --no-verify-jwt
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const session = new Supabase.ai.Session("gte-small");

function allowedKeys(): string[] {
  const keys: string[] = [];
  try {
    keys.push(...Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>));
  } catch {
    // not set
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) keys.push(legacy);
  return keys.filter(Boolean);
}

function sameString(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Only callers holding one of the project's secret keys may use this function. */
function isTrusted(req: Request): boolean {
  const key = req.headers.get("apikey") ?? req.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
  return !!key && allowedKeys().some((k) => sameString(k, key));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  if (!isTrusted(req)) return new Response("forbidden", { status: 403 });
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
