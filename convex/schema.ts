import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { toolInput } from "./lib/tools";

export default defineSchema({
  users: defineTable({
    /** Clerk's ID for this person, taken from the verified token. */
    clerkId: v.string(),
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    isTrustedLender: v.boolean(),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ...toolInput,
    ownerId: v.id("users"),
    /** Set when removed. Listings are never deleted, so loan history survives. */
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_removedAt", ["removedAt"])
    .index("by_removedAt_and_category", ["removedAt", "category"])
    .index("by_ownerId_and_removedAt", ["ownerId", "removedAt"]),
});
