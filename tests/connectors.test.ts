import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { statusFromClickUp, statusToClickUp, priorityFromClickUp, businessForCompany, companyOptionFor, msToIso } from "../src/lib/clickup/mapping";
import { whoopDay } from "../src/lib/whoop/mapping";
import { parseGeminiTitle } from "../src/lib/meetings/gemini";
import { buildRawEmail, whatsappLink } from "../src/lib/outbound/send";
import { sha256, isAllowedRedirect } from "../src/lib/mcp/oauth";
import { signConnectorState, verifyConnectorState, hmacHex, safeEqual } from "../src/lib/connectors/store";
import { plain, paragraphs } from "../src/lib/notion/client";
import { pageTitle, propertyLines, blockLine } from "../src/lib/notion/index-all";

const businesses = [
  { id: "1", slug: "social-sherpa", name: "Social Sherpa" },
  { id: "2", slug: "aeries-studio", name: "Aeries Studio" },
  { id: "3", slug: "ved-consultancy", name: "Ved Consultancy" },
  { id: "4", slug: "personal", name: "Personal" },
];

describe("ClickUp mapping", () => {
  it("maps Nitya's Tasks statuses both ways", () => {
    expect(statusFromClickUp({ status: "to do", type: "open" })).toBe("todo");
    expect(statusFromClickUp({ status: "in progress", type: "custom" })).toBe("doing");
    expect(statusFromClickUp({ status: "complete", type: "closed" })).toBe("done");
    expect(statusToClickUp("done")).toBe("complete");
    expect(statusToClickUp("waiting")).toBe("in progress");
    expect(statusToClickUp("inbox")).toBe("to do");
  });
  it("defaults no priority to normal", () => {
    expect(priorityFromClickUp(null)).toBe(3);
    expect(priorityFromClickUp({ id: "1" })).toBe(1);
  });
  it("matches Company options to businesses", () => {
    expect(businessForCompany("Aeries", businesses)).toBe("2");
    expect(businessForCompany("Social Sherpa", businesses)).toBe("1");
    expect(businessForCompany("Ved Consultancy", businesses)).toBe("3");
    expect(businessForCompany(null, businesses)).toBeNull();
    const options = [{ id: "a", name: "Social Sherpa" }, { id: "b", name: "Aeries" }];
    expect(companyOptionFor({ slug: "aeries-studio", name: "Aeries Studio" }, options)).toBe("b");
    expect(companyOptionFor({ slug: "personal", name: "Personal" }, options)).toBeNull();
  });
  it("converts epoch ms", () => {
    expect(msToIso("1765000000000")).toBe(new Date(1765000000000).toISOString());
    expect(msToIso(null)).toBeNull();
  });
});

describe("Whoop day", () => {
  it("assigns a cycle that starts at night to the next IST date", () => {
    expect(whoopDay("2026-12-05T17:30:00.000Z")).toBe("2026-12-06"); // 11pm IST on the 5th
    expect(whoopDay("2026-12-06T04:30:00.000Z")).toBe("2026-12-06"); // 10am IST nap-start cycle
  });
});

describe("Gemini meeting note titles", () => {
  it("parses the Meet naming pattern with an offset", () => {
    const r = parseGeminiTitle("Sherpa weekly sync - 2026/12/04 15:30 GMT+05:30 - Notes by Gemini");
    expect(r.title).toBe("Sherpa weekly sync");
    expect(r.at).toBe("2026-12-04T10:00:00.000Z");
  });
  it("assumes IST without an offset and survives odd names", () => {
    expect(parseGeminiTitle("Client call - 2026/12/04 09:00 - Notes by Gemini").at).toBe("2026-12-04T03:30:00.000Z");
    expect(parseGeminiTitle("Notes by Gemini").at).toBeNull();
  });
});

describe("Outbound", () => {
  it("builds a threaded plain-text reply", () => {
    const raw = buildRawEmail({ from: "a@x.com", to: "b@y.com", subject: "Re: Plan ✓", body: "Sounds good", inReplyTo: "<m1@x>", references: "<m0@x>" });
    const mime = Buffer.from(raw, "base64url").toString();
    expect(mime).toContain("In-Reply-To: <m1@x>");
    expect(mime).toContain("References: <m0@x> <m1@x>");
    expect(mime).toContain("Subject: =?UTF-8?B?");
    expect(mime).toContain(Buffer.from("Sounds good").toString("base64"));
  });
  it("makes a WhatsApp link with the text filled in", () => {
    expect(whatsappLink("+91 98765 43210", "Dinner at 8?")).toBe("https://wa.me/919876543210?text=Dinner%20at%208%3F");
  });
});

describe("Claude app connector OAuth", () => {
  it("computes the RFC 7636 S256 challenge", () => {
    expect(sha256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
  it("only allows https (or localhost) redirects", () => {
    expect(isAllowedRedirect("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirect("http://localhost:6274/cb")).toBe(true);
    expect(isAllowedRedirect("http://evil.example/cb")).toBe(false);
    expect(isAllowedRedirect("javascript:alert(1)")).toBe(false);
  });
});

describe("Connector state and signatures", () => {
  it("round-trips signed state and rejects tampering or the wrong provider", () => {
    const s = signConnectorState("whoop", "k");
    expect(verifyConnectorState(s, "whoop", "k").p).toBe("whoop");
    expect(() => verifyConnectorState(s, "slack", "k")).toThrow();
    expect(() => verifyConnectorState(s, "whoop", "other")).toThrow();
    expect(() => verifyConnectorState(s, "whoop", "k", -1)).toThrow();
  });
  it("matches Slack's documented signature example", () => {
    const body = "token=xyzz0WbapA4vBCDEFasx0q6G&team_id=T1DC2JH3J&team_domain=testteamnow&channel_id=G8PSS9T3V&channel_name=foobar&user_id=U2CERLKJA&user_name=roadrunner&command=%2Fwebhook-collect&text=&response_url=https%3A%2F%2Fhooks.slack.com%2Fcommands%2FT1DC2JH3J%2F397700885554%2F96rGlfmibIGlgcZRskXaIFfN&trigger_id=398738663015.47445629121.803a0bc887a14d10d2c447fce8b6703c";
    const sig = `v0=${hmacHex("8f742231b10e8888abcd99yyyzzz85a5", `v0:1531420618:${body}`)}`;
    expect(safeEqual(sig, "v0=a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503")).toBe(true);
  });
});

describe("Notion helpers", () => {
  it("reads plain text from properties", () => {
    expect(plain({ type: "title", title: [{ plain_text: "Mum" }, { plain_text: "'s birthday" }] })).toBe("Mum's birthday");
    expect(plain({ type: "select", select: { name: "Wife" } })).toBe("Wife");
    expect(plain(undefined)).toBe("");
  });
  it("splits long text under Notion's block limit", () => {
    const blocks = paragraphs("a".repeat(4000) + "\n\nshort");
    expect(blocks).toHaveLength(4);
    expect(blocks.every((b) => b.paragraph.rich_text[0].text.content.length <= 1900)).toBe(true);
  });
});


describe("voice actions", () => {
  it("converts IST wall-clock times", async () => {
    const { istInstant, istWall, ACTION_TOOLS } = await import("../src/lib/brain/action-tools");
    expect(istInstant("2026-12-08T16:30")).toBe("2026-12-08T11:00:00.000Z");
    expect(istWall("2026-12-08T11:00:00.000Z")).toBe("2026-12-08T16:30:00");
    expect(() => istInstant("tomorrow")).toThrow();
    expect(ACTION_TOOLS.map((t) => ("name" in t ? t.name : ""))).toEqual(["send_draft", "calendar_change"]);
  });
});

describe("tool schemas", () => {
  it("never mixes a type list with enum (the API rejects it)", async () => {
    const { ALL_TOOLS } = await import("../src/lib/brain/all-tools");
    const bad: string[] = [];
    const walk = (n: unknown, path: string) => {
      if (!n || typeof n !== "object") return;
      const o = n as Record<string, unknown>;
      if (Array.isArray(o.type) && ("enum" in o || "items" in o)) bad.push(path);
      for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
    };
    for (const t of ALL_TOOLS) if ("input_schema" in t) walk(t.input_schema, t.name);
    expect(bad).toEqual([]);
    expect(ALL_TOOLS.filter((t) => "strict" in t && t.strict).length).toBeLessThanOrEqual(20);
    expect(new Set(ALL_TOOLS.map((t) => ("name" in t ? t.name : ""))).size).toBe(ALL_TOOLS.length);
  });
});

describe("notion workspace indexing", () => {
  it("reads titles, row properties and block lines", () => {
    expect(pageTitle({ properties: { Name: { type: "title", title: [{ plain_text: "Compass" }] } } })).toBe("Compass");
    expect(
      propertyLines({
        Name: { type: "title", title: [{ plain_text: "x" }] },
        Kind: { type: "select", select: { name: "Insurance" } },
        Due: { type: "date", date: { start: "2027-06-30" } },
        Empty: { type: "rich_text", rich_text: [] },
      } as never),
    ).toEqual(["Kind: Insurance", "Due: 2027-06-30"]);
    expect(blockLine({ id: "1", type: "heading_2", heading_2: { rich_text: [{ plain_text: "Goals" }] } })).toBe("## Goals");
    expect(blockLine({ id: "2", type: "to_do", to_do: { rich_text: [{ plain_text: "Gym" }], checked: true } })).toBe("- [x] Gym");
    expect(blockLine({ id: "3", type: "table_row", table_row: { cells: [[{ plain_text: "a" }], [{ plain_text: "b" }]] } })).toBe("a | b");
    expect(blockLine({ id: "4", type: "child_page", child_page: { title: "Health" } })).toBe("[Page: Health]");
    expect(blockLine({ id: "5", type: "divider", divider: {} })).toBe("");
  });
});

describe("slack chat formatting", () => {
  it("turns Claude markdown into Slack mrkdwn", async () => {
    const { toMrkdwn } = await import("../src/lib/slack/slack");
    expect(toMrkdwn("**Today**\n- [Doc](https://x.y/z)\n## Plan")).toBe("*Today*\n• <https://x.y/z|Doc>\n*Plan*");
  });
});
