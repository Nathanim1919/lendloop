import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import {
  addDays,
  daysBetween,
  isDay,
  MAX_DAYS_AHEAD,
  MAX_LOAN_DAYS,
  overlaps,
} from "./lib/dates";
import { appError, userMutation, userQuery } from "./lib/functions";
import {
  autoClosedReason,
  loansOfTool,
  loanStatus,
  neighborhoodToday,
  requireLoanAs,
  requireMove,
  requireToolFree,
} from "./lib/loans";
import { lastEmail, lastEmailView, saveNotification } from "./lib/notifications";
import { requireActiveTool } from "./lib/tools";

const loanView = v.object({
  _id: v.id("loans"),
  toolId: v.id("tools"),
  toolName: v.string(),
  /** The other person's name: the borrower for a lender, and the reverse. */
  neighborName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  status: loanStatus,
  autoClosed: v.optional(autoClosedReason),
  lastEmail: lastEmailView,
});

async function toView(ctx: QueryCtx, loan: Doc<"loans">, neighborId: Id<"users">) {
  const [tool, neighbor, email] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    ctx.db.get("users", neighborId),
    lastEmail(ctx, loan._id),
  ]);
  return {
    _id: loan._id,
    toolId: loan.toolId,
    toolName: tool?.name ?? "Removed tool",
    neighborName: neighbor?.name ?? "Former neighbor",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    autoClosed: loan.autoClosed,
    lastEmail: email,
  };
}

/** Requests and loans where the caller is the borrower, newest first. */
export const listBorrowing = userQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(loanView),
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db
      .query("loans")
      .withIndex("by_borrowerId", (q) => q.eq("borrowerId", ctx.user._id))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...result,
      page: await Promise.all(result.page.map((loan) => toView(ctx, loan, loan.lenderId))),
    };
  },
});

/** Requests and loans of the caller's own tools with one status, newest first. */
export const listLending = userQuery({
  args: { paginationOpts: paginationOptsValidator, status: loanStatus },
  returns: paginationResultValidator(loanView),
  handler: async (ctx, { paginationOpts, status }) => {
    const result = await ctx.db
      .query("loans")
      .withIndex("by_lenderId_and_status", (q) =>
        q.eq("lenderId", ctx.user._id).eq("status", status),
      )
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...result,
      page: await Promise.all(result.page.map((loan) => toView(ctx, loan, loan.borrowerId))),
    };
  },
});

export const request = userMutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const tool = await requireActiveTool(ctx, toolId);
    if (tool.ownerId === ctx.user._id) {
      throw appError("FORBIDDEN", "You cannot borrow your own tool.");
    }

    const today = neighborhoodToday();
    if (!isDay(startDate) || !isDay(endDate)) {
      throw appError("INVALID", "Please choose valid dates.");
    }
    if (startDate < today) throw appError("INVALID", "The start date has passed.");
    if (endDate < startDate) {
      throw appError("INVALID", "The end date must be on or after the start date.");
    }
    if (daysBetween(startDate, endDate) >= MAX_LOAN_DAYS) {
      throw appError("INVALID", `You can borrow a tool for up to ${MAX_LOAN_DAYS} days.`);
    }
    if (startDate > addDays(today, MAX_DAYS_AHEAD)) {
      throw appError("INVALID", `You can book up to ${MAX_DAYS_AHEAD} days ahead.`);
    }

    const dates = { startDate, endDate };
    await requireToolFree(ctx, toolId, dates, today);
    const waiting = await loansOfTool(ctx, toolId, "pending");
    if (waiting.some((loan) => loan.borrowerId === ctx.user._id && overlaps(loan, dates))) {
      throw appError("CONFLICT", "You have already asked for this tool on those dates.");
    }

    const people = { lenderId: tool.ownerId, borrowerId: ctx.user._id };
    const loanId = await ctx.db.insert("loans", {
      toolId,
      ...people,
      ...dates,
      status: "pending",
    });
    await saveNotification(ctx, "request_created", { _id: loanId, ...people });
    return loanId;
  },
});

export const cancel = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await requireLoanAs(ctx, ctx.user, "borrower", loanId);
    requireMove(loan, "cancelled");
    await ctx.db.patch("loans", loanId, { status: "cancelled", decidedAt: Date.now() });
    await saveNotification(ctx, "request_cancelled", loan);
    return null;
  },
});

export const decline = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await requireLoanAs(ctx, ctx.user, "lender", loanId);
    requireMove(loan, "declined");
    await ctx.db.patch("loans", loanId, { status: "declined", decidedAt: Date.now() });
    await saveNotification(ctx, "request_declined", loan);
    return null;
  },
});

/**
 * The whole function is one transaction. If two approvals for the same tool run
 * at once, Convex retries one of them, and it then sees the other and is refused.
 */
export const approve = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await requireLoanAs(ctx, ctx.user, "lender", loanId);
    requireMove(loan, "approved");
    await requireActiveTool(ctx, loan.toolId);

    const today = neighborhoodToday();
    if (loan.endDate < today) {
      throw appError("INVALID", "The dates of this request have passed.");
    }
    await requireToolFree(ctx, loan.toolId, loan, today);

    const decidedAt = Date.now();
    await ctx.db.patch("loans", loanId, { status: "approved", decidedAt });
    await saveNotification(ctx, "request_approved", loan);

    for (const other of await loansOfTool(ctx, loan.toolId, "pending")) {
      if (other._id !== loanId && overlaps(other, loan)) {
        await ctx.db.patch("loans", other._id, {
          status: "declined",
          decidedAt,
          autoClosed: "dates_taken",
        });
        await saveNotification(ctx, "request_declined", other);
      }
    }
    return null;
  },
});

/** The lender confirms, because they are the one who has the tool back. */
export const markReturned = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await requireLoanAs(ctx, ctx.user, "lender", loanId);
    requireMove(loan, "returned");
    await ctx.db.patch("loans", loanId, { status: "returned", returnedAt: Date.now() });
    await saveNotification(ctx, "loan_returned", loan);
    return null;
  },
});
