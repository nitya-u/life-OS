import { NextResponse } from "next/server";
import { serverClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";

// Magic-link landing. Only OWNER_EMAIL gets in; on first sign-in they're recorded as the owner.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const supabase = await serverClient();
  if (code) await supabase.auth.exchangeCodeForSession(code);
  const { data } = await supabase.auth.getUser();
  if (!data.user || data.user.email?.toLowerCase() !== env.ownerEmail()) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/login?error=not-allowed", req.url));
  }
  await adminClient().from("app_owner").upsert({ user_id: data.user.id });
  return NextResponse.redirect(new URL("/", req.url));
}
