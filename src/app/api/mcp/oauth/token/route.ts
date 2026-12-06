import { NextResponse } from "next/server";
import { exchangeCode, OAuthError, refresh } from "@/lib/mcp/oauth";

export async function POST(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  const p: Record<string, string> = type.includes("application/json")
    ? await req.json()
    : Object.fromEntries(new URLSearchParams(await req.text()));
  try {
    if (p.grant_type === "authorization_code") {
      return NextResponse.json(await exchangeCode({ code: p.code, client_id: p.client_id, redirect_uri: p.redirect_uri, code_verifier: p.code_verifier }), { headers: { "Cache-Control": "no-store" } });
    }
    if (p.grant_type === "refresh_token") {
      return NextResponse.json(await refresh({ refresh_token: p.refresh_token, client_id: p.client_id }), { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "unsupported_grant_type" }, { status: 400 });
  } catch (e) {
    const code = e instanceof OAuthError ? e.code : "server_error";
    return NextResponse.json({ error: code, error_description: (e as Error).message }, { status: code === "server_error" ? 500 : 400 });
  }
}
