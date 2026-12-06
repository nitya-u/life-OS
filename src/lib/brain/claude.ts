import "server-only";
import Anthropic from "@anthropic-ai/sdk";

let client: Anthropic | null = null;
/** Reads ANTHROPIC_API_KEY from the environment. */
export function claude() {
  client ??= new Anthropic();
  return client;
}

/**
 * Server-side refusal fallback: if the main model declines a request on safety grounds,
 * the API re-runs it on a suitable fallback model inside the same call.
 */
export const FALLBACK = {
  betas: ["server-side-fallback-2026-07-01"] as Anthropic.Beta.AnthropicBeta[],
  fallbacks: "default" as const,
};
