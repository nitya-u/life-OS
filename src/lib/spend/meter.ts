import "server-only";
import { after } from "next/server";
import { adminClient } from "../supabase/admin";
import { meter, usageFromSSE, type Usage } from "./pricing";

/** Header Haven sets on each Claude request to say which feature made it. Removed before sending. */
export const FEATURE_HEADER = "x-haven-feature";

async function record(feature: string, model: string, usage: Usage, requestId: string | null) {
  const row = { feature, request_id: requestId, ...meter(model, usage) };
  const { error } = await adminClient().from("ai_usage").insert(row);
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
  const res = await fetch(input, { ...init, headers });
  if (!res.ok || !/\/v1\/messages(\?|$)/.test(urlOf(input))) return res;
  const requestId = res.headers.get("request-id");

  try {
    if ((res.headers.get("content-type") ?? "").includes("text/event-stream") && res.body) {
      const [forCaller, forMeter] = res.body.tee();
      later(async () => {
        const text = await new Response(forMeter).text();
        const got = usageFromSSE(text);
        if (got) await record(feature, got.model, got.usage, requestId);
      });
      return new Response(forCaller, { status: res.status, statusText: res.statusText, headers: res.headers });
    }
    const copy = res.clone();
    later(async () => {
      const body = (await copy.json()) as { model?: string; usage?: Usage };
      if (body.model && body.usage) await record(feature, body.model, body.usage, requestId);
    });
  } catch (e) {
    console.error("ai_usage meter failed", String(e));
  }
  return res;
};
