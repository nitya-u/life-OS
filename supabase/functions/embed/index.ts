// Supabase Edge Function: free text embeddings with gte-small (384 dims).
// Called by the app's background jobs with the service role key.
//   POST { "inputs": ["text", ...] }  ->  { "embeddings": [[...384 floats], ...] }
// Deploy: supabase functions deploy embed
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const session = new Supabase.ai.Session("gte-small");

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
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
