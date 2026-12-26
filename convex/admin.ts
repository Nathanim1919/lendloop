import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { adminMutation, adminQuery, appError } from "./lib/functions";
import { loanStatus } from "./lib/loans";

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
    }),
  ),
  handler: async (ctx, { paginationOpts, status }) => {
    const result = await ctx.db
      .query("loans")
      .withIndex("by_status_and_endDate", (q) => q.eq("status", status))
      .paginate(paginationOpts);
    const page = await Promise.all(
      result.page.map(async (loan) => {
        const [tool, lender, borrower] = await Promise.all([
          ctx.db.get("tools", loan.toolId),
          ctx.db.get("users", loan.lenderId),
          ctx.db.get("users", loan.borrowerId),
        ]);
        return {
          _id: loan._id,
          toolName: tool?.name ?? "Removed tool",
          lenderName: lender?.name ?? "Former neighbor",
          borrowerName: borrower?.name ?? "Former neighbor",
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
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
