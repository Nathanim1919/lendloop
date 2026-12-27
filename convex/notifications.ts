import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { env, internalAction, internalMutation, type MutationCtx } from "./_generated/server";
import { daysBetween, type Day } from "./lib/dates";
import { neighborhoodHour, neighborhoodToday } from "./lib/loans";
import { postToN8n } from "./lib/n8n";
import {
  ACCEPTED_WAIT_MS,
  MAX_ATTEMPTS,
  notificationKind,
  REPORT_WAIT_MS,
  RETRY_DELAYS_MS,
} from "./lib/notifications";

/**
 * Hands one notification to n8n. Convex runs an action at most once and never
 * retries it, so it may stop at any line. That is safe: `beginAttempt` has
 * already written down when to try again, and `retryDue` looks for that.
 */
export const dispatch = internalAction({
  args: { notificationId: v.id("notifications") },
  returns: v.null(),
  handler: async (ctx, { notificationId }): Promise<null> => {
    const attempt = await ctx.runMutation(internal.notifications.beginAttempt, {
      notificationId,
    });
    if (!attempt) return null;

    // Only an ID and a type. n8n asks for the details with a signed request.
    const result = await postToN8n("/webhook/lendloop-notification", {
      eventId: notificationId,
      type: attempt.kind,
    });
    await ctx.runMutation(internal.notifications.recordAttempt, {
      notificationId,
      errorCode: result.ok ? null : result.errorCode,
    });
    return null;
  },
});

/**
 * Takes the next attempt, or returns null if there is nothing to do: already
 * handed over, not due yet, or taken by another run at the same moment.
 */
export const beginAttempt = internalMutation({
  args: { notificationId: v.id("notifications") },
  returns: v.union(v.null(), v.object({ kind: notificationKind })),
  handler: async (ctx, { notificationId }) => {
    const notification = await ctx.db.get("notifications", notificationId);
    const now = Date.now();
    if (
      !notification ||
      notification.status !== "pending" ||
      (notification.nextAttemptAt ?? 0) > now
    ) {
      return null;
    }
    if (notification.attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch("notifications", notificationId, {
        status: "failed",
        errorCode: notification.errorCode ?? "no_answer",
        nextAttemptAt: undefined,
      });
      return null;
    }
    await ctx.db.patch("notifications", notificationId, {
      attempts: notification.attempts + 1,
      nextAttemptAt: now + RETRY_DELAYS_MS[notification.attempts],
    });
    return { kind: notification.kind };
  },
});

/** Writes down how the attempt went. A null error code means n8n accepted it. */
export const recordAttempt = internalMutation({
  args: {
    notificationId: v.id("notifications"),
    errorCode: v.union(v.null(), v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { notificationId, errorCode }) => {
    const notification = await ctx.db.get("notifications", notificationId);
    // n8n can be so quick that it has already moved on. Never go backwards.
    if (notification?.status !== "pending") return null;

    if (errorCode === null) {
      await ctx.db.patch("notifications", notificationId, {
        status: "accepted",
        errorCode: undefined,
        nextAttemptAt: Date.now() + ACCEPTED_WAIT_MS,
      });
    } else if (notification.attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch("notifications", notificationId, {
        status: "failed",
        errorCode,
        nextAttemptAt: undefined,
      });
    } else {
      // `retryDue` picks it up at `nextAttemptAt`, which is already set.
      await ctx.db.patch("notifications", notificationId, { errorCode });
    }
    return null;
  },
});

/**
 * n8n asks to send a notification. The first run to ask gets it; every other
 * run gets null and must stop. This is what makes a repeated webhook harmless.
 */
export const claim = internalMutation({
  args: { eventId: v.string(), executionId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      type: notificationKind,
      to: v.object({ firstName: v.string(), email: v.string() }),
      toolName: v.string(),
      startDate: v.string(),
      endDate: v.string(),
      dashboardUrl: v.string(),
    }),
  ),
  handler: async (ctx, { eventId, executionId }) => {
    const id = ctx.db.normalizeId("notifications", eventId);
    const notification = id && (await ctx.db.get("notifications", id));
    if (!notification) return null;

    if (notification.claimedBy === undefined) {
      await ctx.db.patch("notifications", notification._id, {
        status: "claimed",
        claimedBy: executionId,
        errorCode: undefined,
        nextAttemptAt: Date.now() + REPORT_WAIT_MS,
      });
    } else if (notification.claimedBy !== executionId || notification.status !== "claimed") {
      return null;
    }
    // Reaching here with an old claim means the same run asked again because
    // our first answer got lost, so it may have the details once more.

    const { loan, ...details } = await emailDetails(ctx, notification);
    return {
      type: notification.kind,
      ...details,
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

/** Everyone who may be named in an email passes through here. */
async function emailDetails(
  ctx: MutationCtx,
  { loanId, recipientId }: Pick<Doc<"notifications">, "loanId" | "recipientId">,
) {
  const loan = await ctx.db.get("loans", loanId);
  const recipient = await ctx.db.get("users", recipientId);
  const tool = loan && (await ctx.db.get("tools", loan.toolId));
  if (!loan || !recipient || !tool) throw new Error("Notification points at missing data");
  return {
    loan,
    to: { firstName: recipient.name.split(/\s+/)[0], email: recipient.email },
    toolName: tool.name,
    dashboardUrl: new URL("/dashboard", env.APP_URL ?? "http://localhost:3000").href,
  };
}

/** More than this many overdue at once is a problem for a person, not an email. */
const MAX_REMINDERS = 100;

const overdueLoans = (ctx: MutationCtx, today: Day) =>
  ctx.db
    .query("loans")
    .withIndex("by_status_and_endDate", (q) => q.eq("status", "approved").lt("endDate", today))
    .take(MAX_REMINDERS);

async function reminderFor(ctx: MutationCtx, loanId: Id<"loans">, today: Day) {
  const dedupeKey = `overdue:${loanId}:${today}`;
  const existing = await ctx.db
    .query("notifications")
    .withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", dedupeKey))
    .unique();
  return { dedupeKey, existing };
}

/**
 * n8n's daily job asks who to remind. Each loan gets one notification per day,
 * already claimed by this run, so a second run that day gets nothing to send.
 */
export const claimOverdue = internalMutation({
  args: { executionId: v.string() },
  returns: v.array(
    v.object({
      eventId: v.id("notifications"),
      to: v.object({ firstName: v.string(), email: v.string() }),
      toolName: v.string(),
      endDate: v.string(),
      daysOverdue: v.number(),
      dashboardUrl: v.string(),
    }),
  ),
  handler: async (ctx, { executionId }) => {
    const today = neighborhoodToday();
    const overdue = await overdueLoans(ctx, today);
    if (overdue.length === MAX_REMINDERS) {
      console.warn(`${MAX_REMINDERS} or more overdue loans: some may get no reminder`);
    }

    const reminders = [];
    for (const { _id: loanId, borrowerId: recipientId, endDate } of overdue) {
      const { dedupeKey, existing } = await reminderFor(ctx, loanId, today);
      // As in `claim`, the same run may ask again if our answer got lost.
      if (existing && (existing.claimedBy !== executionId || existing.status !== "claimed")) {
        continue;
      }
      const eventId =
        existing?._id ??
        (await ctx.db.insert("notifications", {
          dedupeKey,
          kind: "overdue_reminder",
          loanId,
          recipientId,
          status: "claimed",
          claimedBy: executionId,
          attempts: 1,
          nextAttemptAt: Date.now() + REPORT_WAIT_MS,
        }));
      const { to, toolName, dashboardUrl } = await emailDetails(ctx, { loanId, recipientId });
      reminders.push({
        eventId,
        to,
        toolName,
        endDate,
        daysOverdue: daysBetween(endDate, today),
        dashboardUrl,
      });
    }
    return reminders;
  },
});

/** n8n says how sending went. Returns false if this run did not claim it. */
export const report = internalMutation({
  args: {
    eventId: v.string(),
    executionId: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    errorCode: v.string(),
  },
  returns: v.boolean(),
  handler: async (ctx, { eventId, executionId, status, errorCode }) => {
    const id = ctx.db.normalizeId("notifications", eventId);
    const notification = id && (await ctx.db.get("notifications", id));
    if (!notification || notification.claimedBy !== executionId) return false;

    // The first report counts; a repeat changes nothing. A late report still
    // counts, because knowing is better than "unconfirmed".
    if (notification.status === "claimed" || notification.status === "unconfirmed") {
      await ctx.db.patch("notifications", notification._id, {
        status,
        nextAttemptAt: undefined,
        ...(status === "sent"
          ? { sentAt: Date.now(), errorCode: undefined }
          : { errorCode }),
      });
    }
    return true;
  },
});

const BATCH = 50;

/** Runs every 30 seconds and restarts everything whose next attempt is due. */
export const retryDue = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const due = (status: "pending" | "accepted" | "claimed") =>
      ctx.db
        .query("notifications")
        .withIndex("by_status_and_nextAttemptAt", (q) =>
          q.eq("status", status).lte("nextAttemptAt", now),
        )
        .take(BATCH);

    // Claimed, then silence. The email may or may not have gone out, so sending
    // again could make a duplicate. Mark it for a person to look at instead.
    for (const { _id } of await due("claimed")) {
      await ctx.db.patch("notifications", _id, {
        status: "unconfirmed",
        errorCode: "no_report",
        nextAttemptAt: undefined,
      });
    }

    // n8n accepted these but never came back for the details, so offer them
    // again. If the first message does turn up later, only one can be claimed.
    const forgotten = await due("accepted");
    for (const { _id } of forgotten) {
      await ctx.db.patch("notifications", _id, {
        status: "pending",
        errorCode: "not_claimed",
      });
    }
    for (const { _id } of [...forgotten, ...(await due("pending"))]) {
      await ctx.scheduler.runAfter(0, internal.notifications.dispatch, {
        notificationId: _id,
      });
    }
    return null;
  },
});

async function saveFailure(ctx: MutationCtx, failure: Omit<Doc<"workflowFailures">, "_id" | "_creationTime">) {
  const existing = await ctx.db
    .query("workflowFailures")
    .withIndex("by_key", (q) => q.eq("key", failure.key))
    .unique();
  if (!existing) await ctx.db.insert("workflowFailures", failure);
}

/** n8n's error workflow says that a run broke, and in which box. */
export const recordFailure = internalMutation({
  args: { workflow: v.string(), step: v.optional(v.string()), executionId: v.string() },
  returns: v.null(),
  handler: async (ctx, { workflow, step, executionId }) => {
    await saveFailure(ctx, { key: `n8n:${executionId}`, workflow, step });
    return null;
  },
});

/** After n8n's second daily run at 13:00. */
const REMINDERS_DONE_BY_HOUR = 14;

/**
 * If n8n is switched off, its error workflow is off too and nobody is told. So
 * Convex checks for itself that today's overdue loans were asked for.
 */
export const checkRemindersRan = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (neighborhoodHour() < REMINDERS_DONE_BY_HOUR) return null;
    const today = neighborhoodToday();
    for (const { _id } of await overdueLoans(ctx, today)) {
      if (!(await reminderFor(ctx, _id, today)).existing) {
        await saveFailure(ctx, { key: `missed:${today}`, workflow: "LendLoop: daily overdue reminders" });
        return null;
      }
    }
    return null;
  },
});
