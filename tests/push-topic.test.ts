import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("web-push", () => ({ generateVAPIDKeys: () => ({}), sendNotification: async () => ({}), WebPushError: class extends Error {} }));

describe("push topic", () => {
  it("sends none to Apple and a clean one elsewhere", async () => {
    const { topicFor } = await import("../src/lib/health/push");
    expect(topicFor("https://web.push.apple.com/abc", "water")).toBeUndefined();
    expect(topicFor("https://fcm.googleapis.com/fcm/send/abc", "water")).toBe("water");
    expect(topicFor("https://fcm.googleapis.com/fcm/send/abc", "task:" + "a".repeat(40))).toBe("task" + "a".repeat(28));
    expect(topicFor("https://fcm.googleapis.com/fcm/send/abc")).toBeUndefined();
  });
});
