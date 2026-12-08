/**
 * Who a reply in an email chain goes to. Pure, so it is tested on its own.
 *
 * Reply-all, like a mail client: the sender of the last message (or its
 * Reply-To) plus everyone in its To, and everyone in its Cc, minus Nitya's own
 * addresses on every account. When Nitya wrote the last message himself, the
 * reply goes to the same people he wrote to.
 */
export type LastMessage = {
  from: string | null;
  replyTo?: string | null;
  to: string[];
  cc: string[];
  fromMe?: boolean;
};

export type Recipients = { to: string[]; cc: string[] };

const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

export function normEmail(e: string | null | undefined): string | null {
  if (!e) return null;
  const m = e.match(/<([^>]+)>/);
  const v = (m ? m[1] : e).trim().toLowerCase();
  return EMAIL.test(v) ? v : null;
}

function uniq(list: (string | null | undefined)[], skip: Set<string>): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const e = normEmail(raw);
    if (!e || skip.has(e) || out.includes(e)) continue;
    out.push(e);
  }
  return out;
}

export function replyAllRecipients(last: LastMessage, mine: Set<string>): Recipients {
  const me = new Set([...mine].map((m) => m.toLowerCase()));
  const fromMe = last.fromMe ?? (normEmail(last.from) ? me.has(normEmail(last.from)!) : false);
  const primary = fromMe ? last.to : [last.replyTo || last.from, ...last.to];
  const to = uniq(primary, me);
  const cc = uniq(last.cc, new Set([...me, ...to]));
  // A note Nitya sent only to himself, or a chain where everyone else is on Cc.
  if (!to.length && cc.length) return { to: [cc[0]], cc: cc.slice(1) };
  return { to, cc };
}

/** Everyone on either list once; anyone on a To line stays on To. */
export function mergeRecipients(a: Recipients, b: Recipients): Recipients {
  const to = [...new Set([...a.to, ...b.to])];
  const cc = [...new Set([...a.cc, ...b.cc])].filter((e) => !to.includes(e));
  return { to, cc };
}

/** Applies Nitya's edits: people to drop, and people to add on Cc. */
export function editRecipients(r: Recipients, opts: { remove?: string[] | null; addCc?: string[] | null; addTo?: string[] | null }, mine: Set<string>): Recipients {
  const drop = new Set((opts.remove ?? []).map((e) => normEmail(e) ?? e.trim().toLowerCase()));
  const keep = (l: string[]) => l.filter((e) => !drop.has(e) && ![...drop].some((d) => d && !d.includes("@") && e.includes(d)));
  const to = uniq([...keep(r.to), ...(opts.addTo ?? [])], mine);
  const cc = uniq([...keep(r.cc), ...(opts.addCc ?? [])], new Set([...mine, ...to]));
  if (!to.length && cc.length) return { to: [cc[0]], cc: cc.slice(1) };
  return { to, cc };
}

/** "Manan, Sarah + 2 on Cc" for the draft card and Martha's read-back. */
export function recipientsLabel(r: Recipients, names: Map<string, string> = new Map()): string {
  const n = (e: string) => names.get(e) ?? e;
  const to = r.to.map(n).join(", ") || "nobody yet";
  return r.cc.length ? `${to}; Cc ${r.cc.map(n).join(", ")}` : to;
}

/** Parses what Nitya typed in a recipients box: commas, semicolons, spaces or new lines. */
export function parseEmailList(text: string): string[] {
  return text
    .split(/[,;\s]+/)
    .map((x) => normEmail(x))
    .filter((x): x is string => !!x);
}
