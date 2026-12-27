import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { adminMutation, adminQuery, appError } from "./lib/functions";
import { loanStatus } from "./lib/loans";
import { lastEmail, lastEmailView, notificationKind } from "./lib/notifications";

/** Every loan with one status, earliest due date first, so overdue ones lead. */
export const listLoans = adminQuery({
  args: { paginationOpts: paginationOptsValidator, status: loanStatus },
  returns: paginationResultValidator(
    v.object({
      _id: v.id("loans"),
      toolName: v.string(),
      lenderName: v.string(),
      borrowerName: v.string(),
      startDate: v.string(),
      endDate: v.string(),
      status: loanStatus,
      lastEmail: lastEmailView,
    }),
  ),
  handler: async (ctx, { paginationOpts, status }) => {
    const result = await ctx.db
      .query("loans")
      .withIndex("by_status_and_endDate", (q) => q.eq("status", status))
      .paginate(paginationOpts);
    const page = await Promise.all(
      result.page.map(async (loan) => {
        const [tool, lender, borrower, email] = await Promise.all([
          ctx.db.get("tools", loan.toolId),
          ctx.db.get("users", loan.lenderId),
          ctx.db.get("users", loan.borrowerId),
          lastEmail(ctx, loan._id),
        ]);
        return {
          _id: loan._id,
          toolName: tool?.name ?? "Removed tool",
          lenderName: lender?.name ?? "Former neighbor",
          borrowerName: borrower?.name ?? "Former neighbor",
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
          lastEmail: email,
        };
      }),
    );
    return { ...result, page };
  },
});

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

/** Everyone, newest first. Emails tell apart people who share a name. */
export const listUsers = adminQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({
      _id: v.id("users"),
      name: v.string(),
      email: v.string(),
      isTrustedLender: v.boolean(),
    }),
  ),
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db.query("users").order("desc").paginate(paginationOpts);
    return {
      ...result,
      page: result.page.map(({ _id, name, email, isTrustedLender }) => ({
        _id,
        name,
        email,
        isTrustedLender,
      })),
    };
  },
});

const NEWEST = 10;
const problemStatus = v.union(v.literal("failed"), v.literal("unconfirmed"));

/** The newest messages that did not arrive, and workflows that broke. */
export const automationProblems = adminQuery({
  args: {},
  returns: v.object({
    messages: v.array(
      v.object({
        _id: v.id("notifications"),
        _creationTime: v.number(),
        kind: notificationKind,
        status: problemStatus,
        errorCode: v.string(),
        toolName: v.string(),
        recipientName: v.string(),
      }),
    ),
    workflows: v.array(
      v.object({
        _id: v.id("workflowFailures"),
        _creationTime: v.number(),
        workflow: v.string(),
        step: v.optional(v.string()),
      }),
    ),
  }),
  handler: async (ctx) => {
    const newest = async (status: "failed" | "unconfirmed") => {
      const found = await ctx.db
        .query("notifications")
        .withIndex("by_status_and_nextAttemptAt", (q) => q.eq("status", status))
        .order("desc")
        .take(NEWEST);
      return await Promise.all(
        found.map(async ({ _id, _creationTime, kind, errorCode, loanId, recipientId }) => {
          const loan = await ctx.db.get("loans", loanId);
          const tool = loan && (await ctx.db.get("tools", loan.toolId));
          const recipient = await ctx.db.get("users", recipientId);
          return {
            _id,
            _creationTime,
            kind,
            status,
            errorCode: errorCode ?? "unknown",
            toolName: tool?.name ?? "Removed tool",
            recipientName: recipient?.name ?? "Former neighbor",
          };
        }),
      );
    };
    const failures = await ctx.db.query("workflowFailures").order("desc").take(NEWEST);
    return {
      messages: [...(await newest("unconfirmed")), ...(await newest("failed"))],
      workflows: failures.map(({ _id, _creationTime, workflow, step }) => ({
        _id,
        _creationTime,
        workflow,
        step,
      })),
    };
  },
});

/** Puts a message back in the queue. The only way a claimed one is sent again. */
export const sendAgain = adminMutation({
  args: { notificationId: v.id("notifications") },
  returns: v.null(),
  handler: async (ctx, { notificationId }) => {
    const notification = await ctx.db.get("notifications", notificationId);
    if (!notification) throw appError("NOT_FOUND", "Message not found.");
    if (notification.status !== "failed" && notification.status !== "unconfirmed") {
      throw appError("INVALID_STATE", "This message is already on its way.");
    }
    if (notification.kind === "overdue_reminder") {
      throw appError("INVALID_STATE", "Reminders are sent again each day by themselves.");
    }
    await ctx.db.patch("notifications", notificationId, {
      status: "pending",
      attempts: 0,
      nextAttemptAt: Date.now(),
      claimedBy: undefined,
      errorCode: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.notifications.dispatch, { notificationId });
    return null;
  },
});

/** Removes a workflow problem from the list once someone has looked at it. */
export const dismissFailure = adminMutation({
  args: { failureId: v.id("workflowFailures") },
  returns: v.null(),
  handler: async (ctx, { failureId }) => {
    if (await ctx.db.get("workflowFailures", failureId)) {
      await ctx.db.delete("workflowFailures", failureId);
    }
    return null;
  },
});
