import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/hmac";

const http = httpRouter();

/** Connection check: n8n sends a signed message and gets its text back. */
http.route({
  path: "/n8n/ping",
  method: "POST",
  handler: httpAction(async (_ctx, request) => {
    const secret = process.env.N8N_TO_CONVEX_SECRET;
    if (!secret) {
      console.error("N8N_TO_CONVEX_SECRET is not set");
      return Response.json({ error: "not_configured" }, { status: 500 });
    }

    const body = new Uint8Array(await request.arrayBuffer());
    const result = await verify(secret, {
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
      method: request.method,
      path: new URL(request.url).pathname,
      body,
    });
    if (!result.ok) {
      // The caller learns only that it failed; the reason stays in our logs.
      console.warn(`Rejected n8n request: ${result.reason}`);
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    let message: unknown;
    try {
      message = JSON.parse(new TextDecoder().decode(body))?.message;
    } catch {
      message = undefined;
    }
    if (typeof message !== "string") {
      return Response.json({ error: "invalid_body" }, { status: 400 });
    }
    return Response.json({ ok: true, message });
  }),
});

export default http;
