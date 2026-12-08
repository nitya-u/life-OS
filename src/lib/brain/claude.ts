import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { FEATURE_HEADER, meteredFetch } from "../spend/meter";

let client: Anthropic | null = null;
const tagged = new Map<string, Anthropic>();

/**
 * Reads ANTHROPIC_API_KEY from the environment. Pass the feature making the call
 * ("chat", "triage", ...) so the daily spend alert can say where the money went.
 */
export function claude(feature?: string) {
  client ??= new Anthropic({ fetch: meteredFetch });
  if (!feature) return client;
  let c = tagged.get(feature);
  if (!c) {
    c = client.withOptions({ defaultHeaders: { [FEATURE_HEADER]: feature } });
    tagged.set(feature, c);
  }
  return c;
}

/**
 * Server-side refusal fallback: if the main model declines a request on safety grounds,
 * the API re-runs it on a suitable fallback model inside the same call.
 */
export const FALLBACK = {
  betas: ["server-side-fallback-2026-07-01"] as Anthropic.Beta.AnthropicBeta[],
  fallbacks: "default" as const,
};
