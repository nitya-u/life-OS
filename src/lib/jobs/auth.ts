import { timingSafeEqual } from "node:crypto";
import { env } from "../env";

/** Background endpoints require `Authorization: Bearer $CRON_SECRET` (Vercel cron sends this itself). */
export function isCronAuthorized(req: Request): boolean {
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env.cronSecret()}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
