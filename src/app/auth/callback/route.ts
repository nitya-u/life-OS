import { serverClient } from "@/lib/supabase/server";
import { finishSignIn } from "../finish";

// PKCE magic-link landing (?code=). Needs the code verifier cookie from the browser that asked for the link.
export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code");
  const supabase = await serverClient();
  const { error } = code ? await supabase.auth.exchangeCodeForSession(code) : { error: { message: "no code" } };
  return finishSignIn(req, supabase, error?.message ?? null);
}
