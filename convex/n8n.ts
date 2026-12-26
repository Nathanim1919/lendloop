import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./lib/hmac";

/** Connection check: send one signed message to n8n. Run it from the CLI. */
export const ping = internalAction({
  args: { message: v.string() },
  returns: v.object({ status: v.number(), body: v.string() }),
  handler: async (_ctx, { message }) => {
    const baseUrl = process.env.N8N_WEBHOOK_BASE_URL;
    const secret = process.env.CONVEX_TO_N8N_SECRET;
    if (!baseUrl || !secret) {
      throw new Error("N8N_WEBHOOK_BASE_URL or CONVEX_TO_N8N_SECRET is not set");
    }

    const url = new URL("/webhook/lendloop-ping", baseUrl);
    const body = JSON.stringify({ message });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await sign(secret, {
      timestamp,
      method: "POST",
      path: url.pathname,
      body,
    });

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [TIMESTAMP_HEADER]: timestamp,
        [SIGNATURE_HEADER]: signature,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, body: await response.text() };
  },
});
