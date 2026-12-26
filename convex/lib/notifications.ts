import type { Infer } from "convex/values";
import { literals } from "convex-helpers/validators";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const notificationKind = literals(
  "request_created",
  "request_approved",
  "request_declined",
  "request_cancelled",
  "listing_removed",
  "loan_returned",
);
export type NotificationKind = Infer<typeof notificationKind>;

/** Where a notification is on its way from Convex, through n8n, to an inbox. */
export const notificationStatus = literals(
  "pending", // saved, n8n has not accepted it yet
  "accepted", // n8n said it received it
  "claimed", // one n8n run took it and is sending it
  "sent",
  "failed", // gave up, or n8n reported an error
  "unconfirmed", // claimed, but n8n never said how it ended
);

/** Who hears about it: always the person who did not make the change. */
const RECIPIENT: Record<NotificationKind, "lenderId" | "borrowerId"> = {
  request_created: "lenderId",
  request_approved: "borrowerId",
  request_declined: "borrowerId",
  request_cancelled: "lenderId",
  listing_removed: "borrowerId",
  loan_returned: "borrowerId",
};

/**
 * Saves the intent to notify. Call it in the same mutation as the loan change:
 * a mutation is one transaction, so either both are saved or neither is.
 */
export async function saveNotification(
  ctx: MutationCtx,
  kind: NotificationKind,
  loan: Pick<Doc<"loans">, "_id" | "lenderId" | "borrowerId">,
) {
  // Each of these happens at most once per loan, so this key is unique.
  const dedupeKey = `${kind}:${loan._id}`;
  const existing = await ctx.db
    .query("notifications")
    .withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", dedupeKey))
    .unique();
  if (existing) return;

  await ctx.db.insert("notifications", {
    dedupeKey,
    kind,
    loanId: loan._id,
    recipientId: loan[RECIPIENT[kind]],
    status: "pending",
    attempts: 0,
  });
}
