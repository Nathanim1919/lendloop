import { v } from "convex/values";
import { adminMutation, appError } from "./lib/functions";

/** Adds or removes the Trusted Lender mark. */
export const setTrustedLender = adminMutation({
  args: { userId: v.id("users"), isTrustedLender: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, isTrustedLender }) => {
    const target = await ctx.db.get("users", userId);
    if (!target) throw appError("NOT_FOUND", "User not found.");
    await ctx.db.patch("users", userId, { isTrustedLender });
    return null;
  },
});
