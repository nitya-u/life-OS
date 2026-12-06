import "server-only";
import { msAccessToken } from "./oauth";

export class GraphError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** Minimal Microsoft Graph client: absolute nextLink/deltaLink URLs or paths under /v1.0. */
export async function graph<T>(
  accountId: string,
  pathOrUrl: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  const url = pathOrUrl.startsWith("https://") ? pathOrUrl : `https://graph.microsoft.com/v1.0${pathOrUrl}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${await msAccessToken(accountId)}`,
        "Content-Type": "application/json",
        ...init.headers,
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    if (res.status === 429 || res.status === 503) {
      const wait = Number(res.headers.get("Retry-After") ?? 2);
      await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
      continue;
    }
    if (res.status === 204) return undefined as T;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = (body as { error?: { code?: string; message?: string } }).error;
      throw new GraphError(res.status, e?.code ?? "unknown", `Graph ${res.status} ${e?.code}: ${e?.message ?? ""}`.slice(0, 400));
    }
    return body as T;
  }
  throw new GraphError(429, "throttled", "Graph kept throttling");
}

/** Path prefix for a mailbox: /me for the signed-in user, /users/{address} for a shared mailbox. */
export function mailboxRoot(account: { mailbox_type: string; external_account_id: string }) {
  return account.mailbox_type === "shared" ? `/users/${encodeURIComponent(account.external_account_id)}` : "/me";
}
