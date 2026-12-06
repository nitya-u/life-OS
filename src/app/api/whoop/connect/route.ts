import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { whoopConfigured, whoopConsentUrl } from "@/lib/whoop/whoop";

export async function GET(req: Request) {
  if (!(await currentOwner())) return NextResponse.redirect(new URL("/login", req.url));
  if (!whoopConfigured()) return NextResponse.redirect(new URL("/settings?error=whoop-not-set-up", req.url));
  return NextResponse.redirect(whoopConsentUrl());
}
