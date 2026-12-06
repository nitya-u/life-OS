import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";

/** After a sign-in attempt: let OWNER_EMAIL in (as owner) or an active household partner (to /p); anyone else back to /login. */
export async function finishSignIn(req: Request, supabase: SupabaseClient, error: string | null) {
  if (error) {
    console.error("sign-in failed:", error);
    return NextResponse.redirect(new URL("/login?error=link-failed", req.url));
  }
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email?.toLowerCase();
  if (data.user && email === env.ownerEmail()) {
    await adminClient().from("app_owner").upsert({ user_id: data.user.id });
    const next = decodeURIComponent(/(?:^|;\s*)haven_next=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1] ?? "");
    const res = NextResponse.redirect(new URL(next.startsWith("/") && !next.startsWith("//") ? next : "/", req.url));
    res.cookies.delete("haven_next");
    return res;
  }
  // Nitya's wife: an active household partner gets her own, smaller Haven at /p.
  if (data.user && email) {
    const admin = adminClient();
    const { data: m } = await admin.from("household_members").select("id, user_id").eq("email", email).eq("role", "partner").eq("active", true).maybeSingle();
    if (m) {
      if (m.user_id !== data.user.id) await admin.from("household_members").update({ user_id: data.user.id }).eq("id", m.id);
      return NextResponse.redirect(new URL("/p", req.url));
    }
  }
  console.error("sign-in refused for", data.user?.email ?? "(no user)");
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/login?error=not-allowed", req.url));
}
