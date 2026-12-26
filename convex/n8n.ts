import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { postToN8n } from "./lib/n8n";

/** Connection check: send one signed message to n8n. Run it from the CLI. */
export const ping = internalAction({
  args: { message: v.string() },
  returns: v.object({ status: v.number(), body: v.string() }),
  handler: async (_ctx, { message }) => {
    const result = await postToN8n("/webhook/lendloop-ping", { message });
    if (!result.ok) throw new Error(`n8n did not accept the message: ${result.errorCode}`);
    return { status: result.status, body: result.body };
  },
});
