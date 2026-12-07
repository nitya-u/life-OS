"use server";
import { revalidatePath } from "next/cache";
import { currentOwner } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { pairDevice, revokeDevice } from "@/lib/widget/devices";

export type PairState = { token?: string; link?: string; name?: string; error?: string } | null;

/** Creates a device token for the Haven iPhone app. The token is returned once and never shown again. */
export async function pairIphone(_prev: PairState, form: FormData): Promise<PairState> {
  if (!(await currentOwner())) return { error: "Not signed in" };
  const name = String(form.get("name") ?? "").trim() || "iPhone";
  const d = await pairDevice(name);
  revalidatePath("/settings");
  const link = `haven://pair?token=${encodeURIComponent(d.token)}&base=${encodeURIComponent(env.appBaseUrl())}`;
  return { token: d.token, link, name: d.name };
}

export async function unpairIphone(id: string) {
  if (!(await currentOwner())) throw new Error("Not signed in");
  await revokeDevice(id);
  revalidatePath("/settings");
}
