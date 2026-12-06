import { NextResponse, after } from "next/server";
import { OAuth2Client } from "google-auth-library";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { runSync } from "@/lib/jobs/sync";

export const maxDuration = 300;
const verifier = new OAuth2Client();

/**
 * Gmail push via Google Pub/Sub. The push subscription is configured with an OIDC
 * token; we check it was signed by Google for our service account and audience.
 * We acknowledge at once and sync that one account in the background.
 */
export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return NextResponse.json({ error: "missing token" }, { status: 401 });
  try {
    const ticket = await verifier.verifyIdToken({ idToken: token, audience: env.gmailPushAudience() });
    const claims = ticket.getPayload();
    if (claims?.email !== env.gmailPushServiceAccount() || !claims.email_verified) throw new Error("wrong sender");
  } catch {
    return NextResponse.json({ error: "invalid token" }, { status: 401 });
  }

  const body = (await req.json()) as { message?: { data?: string } };
  const data = body.message?.data
    ? (JSON.parse(Buffer.from(body.message.data, "base64").toString("utf8")) as { emailAddress?: string })
    : {};
  if (!data.emailAddress) return new NextResponse(null, { status: 204 });

  const { data: account } = await adminClient()
    .from("connected_accounts")
    .select("id")
    .eq("provider", "google")
    .eq("external_account_id", data.emailAddress.toLowerCase())
    .eq("status", "active")
    .maybeSingle();
  if (account) after(() => runSync({ accountIds: [account.id], calendars: false }).then(() => undefined));
  return new NextResponse(null, { status: 204 });
}
