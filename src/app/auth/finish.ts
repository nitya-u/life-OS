import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";

/** After a sign-in attempt: let only OWNER_EMAIL in, record them as owner, else back to /login with a reason. */
export async function finishSignIn(req: Request, supabase: SupabaseClient, error: string | null) {
  if (error) {
    console.error("sign-in failed:", error);
    return NextResponse.redirect(new URL("/login?error=link-failed", req.url));
  }
  const { data } = await supabase.auth.getUser();
  if (!data.user || data.user.email?.toLowerCase() !== env.ownerEmail()) {
    console.error("sign-in refused for", data.user?.email ?? "(no user)");
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/login?error=not-allowed", req.url));
  }
  await adminClient().from("app_owner").upsert({ user_id: data.user.id });
  return NextResponse.redirect(new URL("/", req.url));
}
