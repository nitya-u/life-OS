import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PARTNER = ["/p", "/api/partner"];
const PUBLIC = ["/welcome", "/login", "/auth/", "/privacy", "/terms", "/api/jobs", "/api/webhooks", "/api/widget", "/api/mcp", "/.well-known", "/api/voice/llm", "/api/voice/call", "/api/voice/mcp", "/api/voice/openai/webhook", "/manifest.webmanifest", "/sw.js", "/icon"];

/**
 * Refreshes the Supabase session cookie. Signed-out visitors see the public landing page at "/"
 * (rewritten to /welcome, so the URL stays nityaumat.com) and are sent to /login from any other app page.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          toSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  // If Supabase fell back to the Site URL (redirect not allow-listed), finish sign-in instead of losing the link.
  const sp = request.nextUrl.searchParams;
  if (!data.user && !path.startsWith("/auth/") && (sp.has("code") || sp.has("token_hash"))) {
    const to = request.nextUrl.clone();
    to.pathname = sp.has("token_hash") ? "/auth/confirm" : "/auth/callback";
    return NextResponse.redirect(to);
  }
  if (!data.user && !PUBLIC.some((p) => path.startsWith(p))) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    // The Haven iPhone app signs itself in from /login, so it skips the landing page.
    if (path === "/" && !request.headers.get("user-agent")?.includes("HavenApp/")) {
      const landing = NextResponse.rewrite(new URL("/welcome", request.url));
      response.cookies.getAll().forEach((c) => landing.cookies.set(c));
      return landing;
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }
  // Anyone signed in who isn't the owner (i.e. Nitya's wife) only gets the partner app.
  const owner = (process.env.OWNER_EMAIL ?? "").toLowerCase();
  if (data.user && owner && data.user.email?.toLowerCase() !== owner && !PUBLIC.some((p) => path.startsWith(p)) && !PARTNER.some((p) => path === p || path.startsWith(`${p}/`))) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    return NextResponse.redirect(new URL("/p", request.url));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|.*\\.(?:png|svg|jpg|webp)$).*)"],
};
