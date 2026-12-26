/**
 * Request signing shared by both directions of the Convex <-> n8n link.
 *
 * Signed message: timestamp \n METHOD \n path \n raw body bytes
 *
 * The body is signed as raw bytes, never as re-serialized JSON, so both sides
 * agree on non-English text and on key order.
 */

export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const SIGNATURE_HEADER = "x-lendloop-signature";
export const MAX_AGE_SECONDS = 5 * 60;

export type SignedParts = {
  /** Unix time in seconds, exactly as sent in the header. */
  timestamp: string;
  method: string;
  /** Path only, for example "/n8n/ping". */
  path: string;
  body: string | Uint8Array;
};

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "malformed" | "expired" | "bad_signature" };

const encoder = new TextEncoder();

function messageBytes({ timestamp, method, path, body }: SignedParts) {
  const head = encoder.encode(
    `${timestamp}\n${method.toUpperCase()}\n${path}\n`,
  );
  const tail = typeof body === "string" ? encoder.encode(body) : body;
  const message = new Uint8Array(head.length + tail.length);
  message.set(head);
  message.set(tail, head.length);
  return message;
}

function importKey(secret: string, usage: "sign" | "verify") {
  if (!secret) throw new Error("Signing secret is not configured");
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

function hexToBytes(hex: string) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** Returns the signature as lowercase hex. */
export async function sign(secret: string, parts: SignedParts) {
  const key = await importKey(secret, "sign");
  const signature = await crypto.subtle.sign("HMAC", key, messageBytes(parts));
  return Array.from(new Uint8Array(signature), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function verify(
  secret: string,
  parts: Omit<SignedParts, "timestamp"> & {
    timestamp: string | null;
    signature: string | null;
  },
  nowMs: number = Date.now(),
): Promise<VerifyResult> {
  const { timestamp, signature } = parts;
  if (!timestamp || !/^\d{1,12}$/.test(timestamp)) {
    return { ok: false, reason: "malformed" };
  }
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) {
    return { ok: false, reason: "malformed" };
  }
  // Too far in the future is rejected too, or a message could be pre-dated.
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) {
    return { ok: false, reason: "expired" };
  }

  const key = await importKey(secret, "verify");
  // crypto.subtle.verify compares in constant time; === would not.
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    hexToBytes(signature),
    messageBytes({ ...parts, timestamp }),
  );
  return valid ? { ok: true } : { ok: false, reason: "bad_signature" };
}
