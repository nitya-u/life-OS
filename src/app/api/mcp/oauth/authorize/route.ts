import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { checkConsentSignature, consentSignature, createCode, getClient } from "@/lib/mcp/oauth";

const FIELDS = ["client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"] as const;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(title: string, body: string, status = 200) {
  return new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#0b0b0c;color:#f4f4f5;display:grid;place-items:center;min-height:100vh;margin:0}
main{max-width:420px;padding:32px;border:1px solid #27272a;border-radius:16px;background:#111113}h1{font-size:20px;margin:0 0 12px}p{color:#a1a1aa;line-height:1.5}
button,a.btn{display:inline-block;margin-top:16px;padding:12px 18px;border-radius:10px;border:0;background:#f4f4f5;color:#0b0b0c;font-weight:600;font-size:15px;text-decoration:none;cursor:pointer}</style></head>
<body><main>${body}</main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

function params(src: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of FIELDS) out[f] = src.get(f) ?? "";
  return out;
}

async function validate(p: Record<string, string>) {
  const client = await getClient(p.client_id);
  if (!client) return "Unknown app. Remove the connector in Claude and add it again.";
  if (!client.redirect_uris.includes(p.redirect_uri)) return "This app's return address isn't registered.";
  if (!p.code_challenge || p.code_challenge_method !== "S256") return "Missing PKCE challenge.";
  return null;
}

/** Consent screen: lets the Claude app use Haven as Nitya. Only the signed-in owner can approve. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = params(url.searchParams);
  const problem = await validate(p);
  if (problem) return page("Can't connect", `<h1>Can't connect</h1><p>${esc(problem)}</p>`, 400);
  if (!(await currentOwner())) {
    return page(
      "Sign in to Haven",
      `<h1>Sign in to Haven first</h1><p>Open Haven in this browser and sign in, then come back to this tab and refresh, or start the connection again from Claude.</p><a class="btn" href="/login" target="_blank" rel="noopener">Open Haven sign-in</a>`,
    );
  }
  const client = await getClient(p.client_id);
  const hidden = Object.entries({ ...p, sig: consentSignature(p) })
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("");
  return page(
    "Connect Claude to Haven",
    `<h1>Let ${esc(client?.client_name ?? "Claude")} use Haven?</h1><p>It will be able to read your inboxes, calendars, tasks, meeting notes and health data through Martha, and draft messages for you to approve in Haven. Vault numbers stay inside Haven.</p><form method="post">${hidden}<button type="submit">Allow</button></form>`,
  );
}

export async function POST(req: Request) {
  if (!(await currentOwner())) return page("Sign in to Haven", "<h1>Sign in to Haven first</h1>", 401);
  const form = new URLSearchParams(await req.text());
  const p = params(form);
  if (!checkConsentSignature(p, form.get("sig") ?? "")) return page("Can't connect", "<h1>That link expired</h1><p>Start the connection again from Claude.</p>", 400);
  const problem = await validate(p);
  if (problem) return page("Can't connect", `<h1>Can't connect</h1><p>${esc(problem)}</p>`, 400);
  const code = await createCode({ client_id: p.client_id, redirect_uri: p.redirect_uri, code_challenge: p.code_challenge, scope: p.scope || null });
  const to = new URL(p.redirect_uri);
  to.searchParams.set("code", code);
  if (p.state) to.searchParams.set("state", p.state);
  return NextResponse.redirect(to.toString(), 302);
}
