import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MAX_AGE_SECONDS, sign, verify } from "../convex/lib/hmac";

const SECRET = "test-secret";
const NOW_SECONDS = 1_800_000_000;
const NOW_MS = NOW_SECONDS * 1000;

const parts = {
  timestamp: String(NOW_SECONDS),
  method: "POST",
  path: "/n8n/ping",
  body: '{"message":"hello"}',
};

async function signed(overrides: Partial<typeof parts> = {}) {
  const message = { ...parts, ...overrides };
  return { ...message, signature: await sign(SECRET, message) };
}

describe("sign", () => {
  it("matches an independent HMAC implementation", async () => {
    const body = '{"message":"ሰላም, café, 工具, 🔧"}';
    const expected = createHmac("sha256", SECRET)
      .update(`${parts.timestamp}\nPOST\n/n8n/ping\n${body}`, "utf8")
      .digest("hex");
    expect(await sign(SECRET, { ...parts, body })).toBe(expected);
  });

  it("gives the same result for text and its raw bytes", async () => {
    const body = "ሰላም 🔧";
    const bytes = new TextEncoder().encode(body);
    expect(await sign(SECRET, { ...parts, body: bytes })).toBe(
      await sign(SECRET, { ...parts, body }),
    );
  });

  it("refuses to sign with an empty secret", async () => {
    await expect(sign("", parts)).rejects.toThrow("not configured");
  });
});

describe("verify", () => {
  it("accepts a valid message, including non-English text", async () => {
    expect(await verify(SECRET, await signed(), NOW_MS)).toEqual({ ok: true });
    const message = await signed({ body: '{"message":"ሰላም 🔧"}' });
    expect(await verify(SECRET, message, NOW_MS)).toEqual({ ok: true });
  });

  it.each([
    ["body", { body: '{"message":"hellO"}' }],
    ["path", { path: "/n8n/other" }],
    ["method", { method: "PUT" }],
    ["timestamp", { timestamp: String(NOW_SECONDS + 1) }],
    ["signature", { signature: "0".repeat(64) }],
  ])("rejects a changed %s", async (_name, change) => {
    const message = { ...(await signed()), ...change };
    expect(await verify(SECRET, message, NOW_MS)).toEqual({
      ok: false,
      reason: "bad_signature",
    });
  });

  it("rejects a message signed with the other direction's secret", async () => {
    expect(await verify("other-secret", await signed(), NOW_MS)).toEqual({
      ok: false,
      reason: "bad_signature",
    });
  });

  it("accepts the edge of the time window and rejects beyond it", async () => {
    for (const direction of [-1, 1]) {
      const edge = await signed({
        timestamp: String(NOW_SECONDS + direction * MAX_AGE_SECONDS),
      });
      expect(await verify(SECRET, edge, NOW_MS)).toEqual({ ok: true });

      const beyond = await signed({
        timestamp: String(NOW_SECONDS + direction * (MAX_AGE_SECONDS + 1)),
      });
      expect(await verify(SECRET, beyond, NOW_MS)).toEqual({
        ok: false,
        reason: "expired",
      });
    }
  });

  it.each([
    ["missing timestamp", { timestamp: null }],
    ["non-numeric timestamp", { timestamp: "soon" }],
    ["missing signature", { signature: null }],
    ["short signature", { signature: "abc123" }],
    ["non-hex signature", { signature: "z".repeat(64) }],
  ])("rejects a %s", async (_name, change) => {
    const message = { ...(await signed()), ...change };
    expect(await verify(SECRET, message, NOW_MS)).toEqual({
      ok: false,
      reason: "malformed",
    });
  });
});
