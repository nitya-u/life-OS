import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC = ["/login", "/auth/", "/privacy", "/terms", "/api/jobs", "/api/webhooks", "/api/mcp", "/.well-known", "/api/voice/llm", "/api/voice/twilio", "/manifest.webmanifest", "/sw.js", "/icon"];

/** Refreshes the Supabase session cookie and sends signed-out visitors to /login. */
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
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|.*\\.(?:png|svg|jpg|webp)$).*)"],
};
