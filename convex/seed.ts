import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import { addDays } from "./lib/dates";
import { neighborhoodToday } from "./lib/loans";

const MAYA = "seed_maya";

/**
 * Adds two sample neighbors, their tools, and loans in each interesting stage,
 * including one overdue. You are the lender or borrower in them, so sign in to
 * the app once first, then run:
 *   npx convex run seed:run '{"email":"you@example.com"}'
 */
export const run = internalMutation({
  args: { email: v.string() },
  returns: v.string(),
  handler: async (ctx, { email }) => {
    const you = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (!you) throw new Error("Sign in to the app with this email first.");
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", MAYA))
      .first();
    if (existing) return "Sample data is already there. Nothing changed.";

    const neighbor = { role: "user" as const, isTrustedLender: false };
    const maya = await ctx.db.insert("users", {
      ...neighbor,
      clerkId: MAYA,
      name: "Maya (sample)",
      email: "maya@example.com",
      isTrustedLender: true,
    });
    const daniel = await ctx.db.insert("users", {
      ...neighbor,
      clerkId: "seed_daniel",
      name: "Daniel (sample)",
      email: "daniel@example.com",
    });

    const saw = await ctx.db.insert("tools", {
      ownerId: you._id,
      name: "Circular saw",
      category: "power_tools",
      condition: "good",
      description: "Comes with a spare blade and safety glasses.",
    });
    const drill = await ctx.db.insert("tools", {
      ownerId: you._id,
      name: "Cordless drill",
      category: "power_tools",
      condition: "like_new",
      description: "Two batteries and a set of bits.",
    });
    const ladder = await ctx.db.insert("tools", {
      ownerId: maya,
      name: "Extension ladder",
      category: "ladders",
      condition: "good",
      description: "Reaches 6 meters. Best carried by two people.",
    });
    await ctx.db.insert("tools", {
      ownerId: daniel,
      name: "Hedge trimmer",
      category: "garden",
      condition: "worn",
      description: "Older but reliable. Needs an extension cord.",
    });

    const today = neighborhoodToday();
    const lend = (
      toolId: Id<"tools">,
      lenderId: Id<"users">,
      borrowerId: Id<"users">,
      from: number,
      to: number,
      status: "pending" | "approved",
    ) =>
      ctx.db.insert("loans", {
        toolId,
        lenderId,
        borrowerId,
        startDate: addDays(today, from),
        endDate: addDays(today, to),
        status,
        ...(status === "approved" && { decidedAt: Date.now() }),
      });
    await lend(saw, you._id, daniel, -8, -3, "approved"); // overdue
    await lend(drill, you._id, maya, 2, 4, "pending");
    await lend(drill, you._id, daniel, 3, 6, "pending"); // clashes with Maya's
    await lend(ladder, maya, you._id, -2, 1, "approved"); // due tomorrow

    return "Added 2 neighbors, 4 tools and 4 loans, one of them overdue.";
  },
});
