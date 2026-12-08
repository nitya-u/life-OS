import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { claude, FALLBACK } from "../brain/claude";
import { env } from "../env";

const MealSchema = z.object({
  description: z.string().describe("Short plain description, e.g. 'Paneer bhurji, 3 rotis, salad'"),
  est_calories: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  confidence: z.enum(["low", "medium", "high"]),
});
export type MealEstimate = z.infer<typeof MealSchema>;

const MEDIA = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type Media = (typeof MEDIA)[number];

/** Estimates a meal's calories and macros from a photo (and an optional note like "half plate"). */
export async function estimateMeal(opts: { photo?: { base64: string; mediaType: string }; note?: string | null }): Promise<MealEstimate> {
  const content: ({ type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: Media; data: string } })[] = [];
  if (opts.photo) {
    const mt = (MEDIA as readonly string[]).includes(opts.photo.mediaType) ? (opts.photo.mediaType as Media) : "image/jpeg";
    content.push({ type: "image", source: { type: "base64", media_type: mt, data: opts.photo.base64 } });
  }
  content.push({ type: "text", text: `Estimate this meal for Nitya's food log.${opts.note ? ` His note: "${opts.note}".` : ""} Indian home food is common (roti, dal, sabzi, paneer, rice); estimate typical home portions unless the photo or note says otherwise.` });
  const res = await claude("meal-photo").beta.messages.parse({
    model: env.claudeModel(),
    max_tokens: 2000,
    ...FALLBACK,
    output_config: { effort: "low", format: betaZodOutputFormat(MealSchema) },
    system: "You estimate calories and macros of meals from photos and descriptions, like a sports nutritionist. Be realistic, not optimistic.",
    messages: [{ role: "user", content }],
  });
  if (!res.parsed_output) throw new Error("Couldn't estimate that meal.");
  return res.parsed_output;
}
