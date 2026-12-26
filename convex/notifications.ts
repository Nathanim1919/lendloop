import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { postToN8n } from "./lib/n8n";
import {
  ACCEPTED_WAIT_MS,
  MAX_ATTEMPTS,
  notificationKind,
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

const BATCH = 50;

/** Runs every 30 seconds and restarts everything whose next attempt is due. */
export const retryDue = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const due = (status: "pending" | "accepted") =>
      ctx.db
        .query("notifications")
        .withIndex("by_status_and_nextAttemptAt", (q) =>
          q.eq("status", status).lte("nextAttemptAt", now),
        )
        .take(BATCH);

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
