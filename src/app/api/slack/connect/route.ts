import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { slackConfigured, slackConsentUrl } from "@/lib/slack/slack";

export async function GET(req: Request) {
  if (!(await currentOwner())) return NextResponse.redirect(new URL("/login", req.url));
  if (!slackConfigured()) return NextResponse.redirect(new URL("/settings?error=slack-not-set-up", req.url));
  return NextResponse.redirect(slackConsentUrl());
}
