import { v, type Infer } from "convex/values";
import { literals } from "convex-helpers/validators";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { neighborhoodDay } from "./loans";

export const notificationKind = literals(
  "request_created",
  "request_approved",
  "request_declined",
  "request_cancelled",
  "listing_removed",
  "loan_returned",
  "overdue_reminder",
);
/** Reminders are left out: n8n asks for those itself, once a day. */
type LoanChange = Exclude<Infer<typeof notificationKind>, "overdue_reminder">;

/** Where a notification is on its way from Convex, through n8n, to an inbox. */
export const notificationStatus = literals(
  "pending", // saved, n8n has not accepted it yet
  "accepted", // n8n said it received it
  "claimed", // one n8n run took it and is sending it
  "sent",
  "failed", // gave up, or n8n reported an error
  "unconfirmed", // claimed, but n8n never said how it ended
);

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/**
 * How long to wait after each attempt before the next. Growing gaps give n8n
 * time to come back: the last attempt is a bit over an hour after the first.
 */
export const RETRY_DELAYS_MS = [30 * SECOND, 2 * MINUTE, 10 * MINUTE, 60 * MINUTE, MINUTE];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length;

/** n8n accepted it but never asked for the details: offer it again after this. */
export const ACCEPTED_WAIT_MS = 10 * MINUTE;

/** n8n claimed it but never said how it went: call it unconfirmed after this. */
export const REPORT_WAIT_MS = 15 * MINUTE;

/** Who hears about it: always the person who did not make the change. */
const RECIPIENT: Record<LoanChange, "lenderId" | "borrowerId"> = {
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
  kind: LoanChange,
  loan: Pick<Doc<"loans">, "_id" | "lenderId" | "borrowerId">,
) {
  // Each of these happens at most once per loan, so this key is unique.
  const dedupeKey = `${kind}:${loan._id}`;
  const existing = await ctx.db
    .query("notifications")
    .withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", dedupeKey))
    .unique();
  if (existing) return;

  const notificationId = await ctx.db.insert("notifications", {
    dedupeKey,
    kind,
    loanId: loan._id,
    recipientId: loan[RECIPIENT[kind]],
    status: "pending",
    attempts: 0,
    nextAttemptAt: Date.now(),
  });
  // Scheduling is part of the transaction too. It normally delivers at once;
  // `retryDue` covers the times it does not.
  await ctx.scheduler.runAfter(0, internal.notifications.dispatch, { notificationId });
}

export const lastEmailView = v.union(
  v.null(),
  v.object({ kind: notificationKind, sentOn: v.string() }),
);

/** The latest email about a loan that really went out. Says nothing about who got it. */
export async function lastEmail(ctx: QueryCtx, loanId: Id<"loans">) {
  const sent = await ctx.db
    .query("notifications")
    .withIndex("by_loanId_and_sentAt", (q) => q.eq("loanId", loanId).gt("sentAt", 0))
    .order("desc")
    .first();
  return sent?.sentAt ? { kind: sent.kind, sentOn: neighborhoodDay(sent.sentAt) } : null;
}
