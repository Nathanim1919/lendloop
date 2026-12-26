import { v } from "convex/values";
import { query } from "./_generated/server";

/** Who Convex thinks is calling. Null when there is no valid token. */
export const whoami = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      name: v.union(v.string(), v.null()),
      email: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    return { name: identity.name ?? null, email: identity.email ?? null };
  },
});
