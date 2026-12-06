import type { EmailOtpType } from "@supabase/supabase-js";
import { serverClient } from "@/lib/supabase/server";
import { finishSignIn } from "../finish";

// Token-hash magic-link landing (?token_hash=&type=). Works from any device or mail app,
// because nothing depends on the browser that asked for the link. Needs the Supabase
// Magic Link email template to point here (docs/SETUP.md).
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const tokenHash = params.get("token_hash");
  const type = (params.get("type") ?? "email") as EmailOtpType;
  const supabase = await serverClient();
  const { error } = tokenHash
    ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
    : { error: { message: "no token_hash" } };
  return finishSignIn(req, supabase, error?.message ?? null);
}
