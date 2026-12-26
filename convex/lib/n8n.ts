import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./hmac";

const TIMEOUT_MS = 10_000;

export type PostResult =
  | { ok: true; status: number; body: string }
  /** A short code for our records. Never message content. */
  | { ok: false; errorCode: string };

/** Sends one signed message to an n8n webhook. Never throws. */
export async function postToN8n(path: string, payload: unknown): Promise<PostResult> {
  const baseUrl = process.env.N8N_WEBHOOK_BASE_URL;
  const secret = process.env.CONVEX_TO_N8N_SECRET;
  if (!baseUrl || !secret) return { ok: false, errorCode: "not_configured" };

  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  try {
    const url = new URL(path, baseUrl);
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
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return { ok: false, errorCode: `http_${response.status}` };
    return { ok: true, status: response.status, body: await response.text() };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { ok: false, errorCode: timedOut ? "timeout" : "unreachable" };
  }
}
