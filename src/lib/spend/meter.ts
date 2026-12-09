import "server-only";
import { after } from "next/server";
import { adminClient } from "../supabase/admin";
import { meter, usageFromSSE, type Usage } from "./pricing";

/** Header Haven sets on each Claude request to say which feature made it. Removed before sending. */
export const FEATURE_HEADER = "x-haven-feature";

/** How long a call took: to the first byte of the answer, and in all. */
type Timing = { ttfb_ms: number; duration_ms: number };

async function record(feature: string, model: string, usage: Usage, requestId: string | null, timing?: Timing) {
  const base = { feature, request_id: requestId, ...meter(model, usage) };
  const db = adminClient();
  let { error } = await db.from("ai_usage").insert(timing ? { ...base, ...timing } : base);
  // The timing columns arrive with a migration; until it is applied, still log the cost.
  if (error && timing && /ttfb_ms|duration_ms/.test(error.message)) ({ error } = await db.from("ai_usage").insert(base));
  if (error) console.error("ai_usage insert failed", error.message);
}

/** Keep the serverless function alive until the row is written, wherever we are. */
function later(p: () => Promise<void>) {
  const run = () => p().catch((e) => console.error("ai_usage record failed", String(e)));
  try {
    after(run);
  } catch {
    void run(); // outside a request (scripts, tests)
  }
}

function urlOf(input: RequestInfo | URL) {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

/**
 * fetch for the Anthropic client: passes every request through unchanged and, for successful
 * Messages API calls, logs tokens and cost to ai_usage. Logging never blocks or breaks a call.
 */
export const meteredFetch: typeof fetch = async (input, init) => {
  const headers = new Headers(init?.headers);
  const feature = headers.get(FEATURE_HEADER) || "other";
  headers.delete(FEATURE_HEADER);
  const t0 = Date.now();
  const res = await fetch(input, { ...init, headers });
  const ttfb = Date.now() - t0;
  if (!res.ok || !/\/v1\/messages(\?|$)/.test(urlOf(input))) return res;
  const requestId = res.headers.get("request-id");

  try {
    if ((res.headers.get("content-type") ?? "").includes("text/event-stream") && res.body) {
      const [forCaller, forMeter] = res.body.tee();
      later(async () => {
        const text = await new Response(forMeter).text();
        const got = usageFromSSE(text);
        if (got) await record(feature, got.model, got.usage, requestId, { ttfb_ms: ttfb, duration_ms: Date.now() - t0 });
      });
      return new Response(forCaller, { status: res.status, statusText: res.statusText, headers: res.headers });
    }
    const copy = res.clone();
    later(async () => {
      const body = (await copy.json()) as { model?: string; usage?: Usage };
      if (body.model && body.usage) await record(feature, body.model, body.usage, requestId, { ttfb_ms: ttfb, duration_ms: Date.now() - t0 });
    });
  } catch (e) {
    console.error("ai_usage meter failed", String(e));
  }
  return res;
};
