import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { claude, FALLBACK } from "../brain/claude";
import { env } from "../env";

/**
 * ClickUp "Category" for tasks Martha files in Nitya's Tasks, from the nature of the work:
 *  - Strategic: direction-setting (strategy, partnerships, hiring, contracts, structure, big decisions),
 *  - Growth: brings in income (proposals, pitches, sales, leads, client acquisition, upsells),
 *  - Operational: running the business day to day (delivery, payments, admin, reviews, follow-ups).
 */
export const CATEGORIES = ["Strategic", "Operational", "Growth"] as const;
export type Category = (typeof CATEGORIES)[number];

const Schema = z.object({ tasks: z.array(z.object({ ref: z.string(), category: z.enum(CATEGORIES) })) });

const SYSTEM = `You file Nitya's tasks into one ClickUp Category each.
Strategic: sets direction or shapes the business (strategy docs, positioning, partnerships, hiring decisions, contracts and deal terms, org structure, big decisions).
Growth: directly brings in or grows income (client proposals, pitches, sales calls, leads, follow-ups with prospects, upsells, pricing for a new deal).
Operational: runs the business day to day (delivery for existing clients, payments, invoices, payroll, admin, reviews, scheduling, internal coordination).
Return every ref exactly once.`;

/** One small call for a batch of tasks. Returns task id -> category; empty on failure. */
export async function classifyCategories(tasks: { id: string; title: string; details?: string | null }[]): Promise<Map<string, Category>> {
  const out = new Map<string, Category>();
  if (!tasks.length) return out;
  const refs = new Map(tasks.map((t, i) => [`T${i + 1}`, t.id]));
  const lines = tasks.map((t, i) => `T${i + 1}: ${t.title}${t.details ? ` — ${t.details.replace(/\s+/g, " ").slice(0, 160)}` : ""}`);
  try {
    const res = await claude("clickup-category").beta.messages.parse({
      model: env.claudeModel(),
      max_tokens: 2000,
      ...FALLBACK,
      output_config: { effort: "low", format: betaZodOutputFormat(Schema) },
      system: SYSTEM,
      messages: [{ role: "user", content: lines.join("\n") }],
    });
    for (const t of res.parsed_output?.tasks ?? []) {
      const id = refs.get(t.ref);
      if (id) out.set(id, t.category);
    }
  } catch (e) {
    console.error("classifyCategories", e);
  }
  return out;
}
