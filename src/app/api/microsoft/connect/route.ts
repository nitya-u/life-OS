import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { msConsentUrl } from "@/lib/microsoft/oauth";

// /api/microsoft/connect?business=<slug>&hint=<email>  → Microsoft sign-in
export async function GET(req: Request) {
  if (!(await currentOwner())) return NextResponse.redirect(new URL("/login", req.url));
  const url = new URL(req.url);
  const slug = url.searchParams.get("business");
  let businessId: string | null = null;
  if (slug) {
    const { data } = await adminClient().from("businesses").select("id").eq("slug", slug).maybeSingle();
    businessId = data?.id ?? null;
  }
  return NextResponse.redirect(msConsentUrl(businessId, url.searchParams.get("hint") ?? undefined));
}
