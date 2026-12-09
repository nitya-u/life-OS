import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { io } from "next/cache";
import { env } from "../env";

/** Per-request client acting as the signed-in owner (RLS applies). */
export async function serverClient() {
  const cookieStore = await cookies();
  // Everything after this reads the clock (the Supabase session check, "today" on every page),
  // so keep it out of prerenders and prefetches. Resolves at once on a real request.
  await io();
  return createServerClient(env.supabaseUrl(), env.supabasePublishableKey(), {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
}

/** Returns the signed-in owner or null. */
export async function currentOwner() {
  const supabase = await serverClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email?.toLowerCase();
  if (!data.user || email !== env.ownerEmail()) return null;
  return data.user;
}

/** Nitya's wife (or another active household partner), signed in. Null for anyone else. */
export async function currentPartner() {
  const supabase = await serverClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email?.toLowerCase();
  if (!data.user || !email || email === env.ownerEmail()) return null;
  const { data: m } = await supabase.from("household_members").select("id, name, email").eq("role", "partner").eq("active", true).eq("user_id", data.user.id).maybeSingle();
  return m ? { user: data.user, member: m } : null;
}
