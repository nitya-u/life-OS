import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC = ["/welcome", "/login", "/auth/callback", "/api/jobs", "/api/webhooks", "/manifest.webmanifest", "/sw.js", "/icon"];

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
  if (!data.user && !PUBLIC.some((p) => path.startsWith(p))) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (path === "/") {
      const landing = NextResponse.rewrite(new URL("/welcome", request.url));
      response.cookies.getAll().forEach((c) => landing.cookies.set(c));
      return landing;
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|.*\\.(?:png|svg|jpg|webp)$).*)"],
};
