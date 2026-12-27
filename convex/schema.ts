import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { autoClosedReason, loanStatus } from "./lib/loans";
import { notificationKind, notificationStatus } from "./lib/notifications";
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

  /** A request and a loan are the same record at different stages. */
  loans: defineTable({
    toolId: v.id("tools"),
    lenderId: v.id("users"),
    borrowerId: v.id("users"),
    /** Days in the neighborhood's timezone, as "YYYY-MM-DD". Both count. */
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    autoClosed: v.optional(autoClosedReason),
  })
    .index("by_toolId_and_status", ["toolId", "status"])
    .index("by_borrowerId", ["borrowerId"])
    .index("by_lenderId_and_status", ["lenderId", "status"])
    .index("by_status_and_endDate", ["status", "endDate"]),

  /**
   * The outbox: messages to deliver, saved together with the loan change that
   * caused them. It holds IDs only, never a name, an email or message text.
   */
  notifications: defineTable({
    dedupeKey: v.string(),
    kind: notificationKind,
    loanId: v.id("loans"),
    recipientId: v.id("users"),
    status: notificationStatus,
    /** How many times Convex has tried to hand it to n8n. */
    attempts: v.number(),
    /** When to try again if nothing has moved on by then. */
    nextAttemptAt: v.optional(v.number()),
    /** Why the last attempt failed, such as "http_404" or "timeout". */
    errorCode: v.optional(v.string()),
    /** The one n8n run that may send it. Only an admin's "Send again" clears it. */
    claimedBy: v.optional(v.string()),
    sentAt: v.optional(v.number()),
  })
    .index("by_dedupeKey", ["dedupeKey"])
    .index("by_status_and_nextAttemptAt", ["status", "nextAttemptAt"])
    .index("by_loanId_and_sentAt", ["loanId", "sentAt"]),

  /** Automation that broke, for the admin page. Never holds message content. */
  workflowFailures: defineTable({
    /** Makes a repeated report harmless: "n8n:{executionId}" or "missed:{date}". */
    key: v.string(),
    workflow: v.string(),
    /** The n8n box that failed. Missing if the workflow never ran at all. */
    step: v.optional(v.string()),
  }).index("by_key", ["key"]),
});
