import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { verifyDevice } from "@/lib/widget/devices";

/**
 * POST /api/widget/session — signs the Haven iPhone app's built-in browser in as the owner,
 * without sending an email. Returns a one-time /auth/confirm link (same path as the magic link).
 * Only a paired, unrevoked device token can ask for one.
 */
export async function POST(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { data, error } = await adminClient().auth.admin.generateLink({ type: "magiclink", email: env.ownerEmail() });
  const hashed = data?.properties?.hashed_token;
  if (error || !hashed) {
    console.error("widget session", error?.message);
    return NextResponse.json({ error: "could not start a session" }, { status: 500 });
  }
  const url = new URL("/auth/confirm", env.appBaseUrl());
  url.searchParams.set("token_hash", hashed);
  url.searchParams.set("type", "magiclink");
  return NextResponse.json({ url: url.toString() }, { headers: { "Cache-Control": "no-store" } });
}
