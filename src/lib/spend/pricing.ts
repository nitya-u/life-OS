/**
 * Claude API list prices, USD per million tokens (checked 8 Dec 2026).
 * Cache writes: 1.25x input for the 5-minute cache, 2x for the 1-hour cache.
 * Update this table when Anthropic changes prices or Haven starts using a new model.
 */
type Rate = { input: number; output: number; cacheRead: number };

const RATES: Record<string, Rate> = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-fable-5-1": { input: 10, output: 50, cacheRead: 0.25 },
  "claude-fable-5": { input: 10, output: 50, cacheRead: 1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-7": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-6": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-sonnet-4-6": { input: 3, output: 15, cacheRead: 0.3 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1 },
};
const DEFAULT_MODEL = "claude-opus-5-5";
const WEB_SEARCH_USD = 0.01; // $10 per 1,000 searches

export function rateFor(model: string): Rate {
  if (RATES[model]) return RATES[model];
  // Dated or prefixed ids (e.g. "claude-opus-5-5-20260401"): longest known id it starts with.
  const key = Object.keys(RATES).sort((a, b) => b.length - a.length).find((k) => model.includes(k));
  return RATES[key ?? DEFAULT_MODEL];
}

/** The usage object of a Messages API response (the fields Haven reads). */
export type Usage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
  speed?: string | null;
  iterations?: Array<Usage & { type?: string; model?: string }> | null;
};

export type Metered = {
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_5m_tokens: number;
  cache_write_1h_tokens: number;
  web_searches: number;
  cost_usd: number;
};

const n = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function tokensOf(u: Usage) {
  const w1h = n(u.cache_creation?.ephemeral_1h_input_tokens);
  const w5m = u.cache_creation ? n(u.cache_creation.ephemeral_5m_input_tokens) : n(u.cache_creation_input_tokens);
  return { input: n(u.input_tokens), output: n(u.output_tokens), read: n(u.cache_read_input_tokens), w5m, w1h };
}

function priced(model: string, t: ReturnType<typeof tokensOf>, fast: boolean) {
  const r = rateFor(model);
  const usd = (t.input * r.input + t.w5m * r.input * 1.25 + t.w1h * r.input * 2 + t.read * r.cacheRead + t.output * r.output) / 1_000_000;
  return fast ? usd * 2 : usd;
}

/**
 * Cost of one response. When the API ran more than one attempt in a call (a refusal that fell
 * back to another model, or server-side compaction), usage.iterations lists each attempt and is
 * the billing source of truth; otherwise the top-level counts are.
 */
export function meter(model: string, usage: Usage): Metered {
  const fast = usage.speed === "fast";
  const its = Array.isArray(usage.iterations) ? usage.iterations.filter((i) => i && typeof i.input_tokens === "number") : [];
  const parts = its.length ? its.map((i) => ({ model: i.model || model, t: tokensOf(i) })) : [{ model, t: tokensOf(usage) }];
  const searches = n(usage.server_tool_use?.web_search_requests);
  const sum = (k: keyof ReturnType<typeof tokensOf>) => parts.reduce((s, p) => s + p.t[k], 0);
  const cost = parts.reduce((s, p) => s + priced(p.model, p.t, fast), 0) + searches * WEB_SEARCH_USD;
  return {
    model,
    input_tokens: sum("input"),
    output_tokens: sum("output"),
    cache_read_tokens: sum("read"),
    cache_write_5m_tokens: sum("w5m"),
    cache_write_1h_tokens: sum("w1h"),
    web_searches: searches,
    cost_usd: Math.round(cost * 1e6) / 1e6,
  };
}

/**
 * Reads model + usage out of a streamed (SSE) Messages response: message_start carries the
 * model and input counts, each message_delta the running output count.
 */
export function usageFromSSE(text: string): { model: string; usage: Usage } | null {
  let model = "";
  let usage: Usage = {};
  for (const line of text.split("\n")) {
    if (!line.startsWith("data:")) continue;
    let ev: { type?: string; message?: { model?: string; usage?: Usage }; usage?: Usage };
    try {
      ev = JSON.parse(line.slice(5));
    } catch {
      continue;
    }
    if (ev.type === "message_start" && ev.message) {
      model = ev.message.model ?? model;
      usage = { ...usage, ...(ev.message.usage ?? {}) };
    } else if (ev.type === "message_delta" && ev.usage) {
      for (const [k, v] of Object.entries(ev.usage)) if (v !== null && v !== undefined) (usage as Record<string, unknown>)[k] = v;
    }
  }
  return model ? { model, usage } : null;
}
