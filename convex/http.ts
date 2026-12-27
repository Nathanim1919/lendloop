import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";
import { httpAction } from "./_generated/server";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/hmac";

const http = httpRouter();

type Fields = Record<string, unknown>;

/**
 * Adds a POST address that only n8n can use. The signature is checked before
 * the body is even parsed, so no handler below can forget to check it.
 */
function signedRoute(
  path: string,
  handler: (ctx: ActionCtx, fields: Fields) => Promise<Response>,
) {
  http.route({
    path,
    method: "POST",
    handler: httpAction(async (ctx, request) => {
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

      let fields: unknown;
      try {
        fields = JSON.parse(new TextDecoder().decode(body));
      } catch {
        return invalidBody();
      }
      if (typeof fields !== "object" || fields === null) return invalidBody();
      return await handler(ctx, fields as Fields);
    }),
  });
}

const invalidBody = () => Response.json({ error: "invalid_body" }, { status: 400 });

const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 64;

/** Connection check: n8n sends a signed message and gets its text back. */
signedRoute("/n8n/ping", async (_ctx, { message }) => {
  if (typeof message !== "string") return invalidBody();
  return Response.json({ ok: true, message });
});

/** "May I send this one?" Answers with the details, or claimed: false. */
signedRoute("/n8n/claim", async (ctx, { eventId, executionId }) => {
  if (!isId(eventId) || !isId(executionId)) return invalidBody();
  const details = await ctx.runMutation(internal.notifications.claim, {
    eventId,
    executionId,
  });
  return Response.json(details ? { claimed: true, ...details } : { claimed: false });
});

/** "Who should I remind today?" Each loan is handed out once a day. */
signedRoute("/n8n/claim-overdue", async (ctx, { executionId }) => {
  if (!isId(executionId)) return invalidBody();
  const reminders = await ctx.runMutation(internal.notifications.claimOverdue, { executionId });
  return Response.json({ reminders });
});

/** "Here is how it went." Only the run that claimed it may say so. */
signedRoute("/n8n/report", async (ctx, { eventId, executionId, status, errorCode }) => {
  if (!isId(eventId) || !isId(executionId)) return invalidBody();
  if (status !== "sent" && status !== "failed") return invalidBody();
  const saved = await ctx.runMutation(internal.notifications.report, {
    eventId,
    executionId,
    status,
    // Short codes only, so an error message with an email in it is never saved.
    errorCode:
      typeof errorCode === "string" && /^[a-z0-9_]{1,40}$/.test(errorCode)
        ? errorCode
        : "send_failed",
  });
  return saved
    ? Response.json({ ok: true })
    : Response.json({ error: "not_your_claim" }, { status: 409 });
});

const isName = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 100;

/** "Something broke." Takes names only, never the error text, which may hold an email. */
signedRoute("/n8n/failure", async (ctx, { workflow, step, executionId }) => {
  if (!isName(workflow) || !isId(executionId)) return invalidBody();
  await ctx.runMutation(internal.notifications.recordFailure, {
    workflow,
    step: isName(step) ? step : undefined,
    executionId,
  });
  return Response.json({ ok: true });
});

export default http;
