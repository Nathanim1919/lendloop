import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import {
  appError,
  findCurrentUser,
  identityMutation,
  publicQuery,
} from "./lib/functions";

/** The caller's own account. Null when signed out or not saved yet. */
export const me = publicQuery({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      name: v.string(),
      email: v.string(),
      role: v.union(v.literal("user"), v.literal("admin")),
      isTrustedLender: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const user = await findCurrentUser(ctx);
    if (!user) return null;
    const { name, email, role, isTrustedLender } = user;
    return { name, email, role, isTrustedLender };
  },
});

/**
 * Saves the caller on first sign-in, and refreshes their name and email later.
 * It takes no arguments on purpose: everything comes from the verified token,
 * so nobody can choose their own role or someone else's email.
 */
export const store = identityMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const { subject: clerkId, email } = ctx.identity;
    if (!email) {
      throw appError("NO_EMAIL", "Your sign-in did not include an email address.");
    }
    const name = ctx.identity.name?.trim() || "Neighbor";

    const existing = await findCurrentUser(ctx);
    if (!existing) {
      await ctx.db.insert("users", {
        clerkId,
        name,
        email,
        role: "user",
        isTrustedLender: false,
      });
    } else if (existing.name !== name || existing.email !== email) {
      await ctx.db.patch("users", existing._id, { name, email });
    }
    return null;
  },
});

/**
 * Creates the first admin. Internal, so only someone with access to the
 * deployment can run it:
 *   npx convex run users:makeAdmin '{"email":"you@example.com"}'
 */
export const makeAdmin = internalMutation({
  args: { email: v.string() },
  returns: v.null(),
  handler: async (ctx, { email }) => {
    const matches = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .take(2);
    if (matches.length !== 1) {
      throw new Error(`Expected exactly one user with that email, found ${matches.length}`);
    }
    await ctx.db.patch("users", matches[0]._id, { role: "admin" });
    return null;
  },
});
