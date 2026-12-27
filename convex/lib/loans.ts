import type { Infer } from "convex/values";
import { literals } from "convex-helpers/validators";
import type { Doc, Id } from "../_generated/dataModel";
import { env, type QueryCtx } from "../_generated/server";
import { dayIn, hourIn, isOverdue, overlaps, type Day } from "./dates";
import { appError } from "./functions";

export const DEFAULT_TIMEZONE = "America/New_York";

export const loanStatus = literals("pending", "approved", "declined", "cancelled", "returned");
export type LoanStatus = Infer<typeof loanStatus>;

/** Why the app itself closed a request, when no person did. */
export const autoClosedReason = literals("dates_taken", "listing_removed");

/** Every allowed move. Anything not listed here is refused. */
const NEXT: Record<LoanStatus, readonly LoanStatus[]> = {
  pending: ["approved", "declined", "cancelled"],
  approved: ["returned"],
  declined: [],
  cancelled: [],
  returned: [],
};

export function requireMove(loan: Doc<"loans">, to: LoanStatus) {
  if (!NEXT[loan.status].includes(to)) {
    throw appError("INVALID_STATE", `This request is already ${loan.status}.`);
  }
}

/** Today in the neighborhood. For mutations only: queries must not read the clock. */
export function neighborhoodToday(): Day {
  return neighborhoodDay(Date.now());
}

export function neighborhoodDay(ms: number): Day {
  return dayIn(env.NEIGHBORHOOD_TIMEZONE ?? DEFAULT_TIMEZONE, ms);
}

export function neighborhoodHour() {
  return hourIn(env.NEIGHBORHOOD_TIMEZONE ?? DEFAULT_TIMEZONE, Date.now());
}

/** A loan this user takes part in, in the given role. Admins get no exception. */
export async function requireLoanAs(
  ctx: QueryCtx,
  user: Doc<"users">,
  role: "lender" | "borrower",
  loanId: Id<"loans">,
) {
  const loan = await ctx.db.get("loans", loanId);
  if (!loan) throw appError("NOT_FOUND", "Request not found.");
  if (loan[role === "lender" ? "lenderId" : "borrowerId"] !== user._id) {
    throw appError("FORBIDDEN", `Only the ${role} can do this.`);
  }
  return loan;
}

/** Loans of one tool with one status. Small: approved loans cannot overlap. */
export async function loansOfTool(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  status: "pending" | "approved",
) {
  return await ctx.db
    .query("loans")
    .withIndex("by_toolId_and_status", (q) => q.eq("toolId", toolId).eq("status", status))
    .collect();
}

/** Refuses dates that are taken, and any dates while the tool is overdue. */
export async function requireToolFree(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  dates: { startDate: Day; endDate: Day },
  today: Day,
) {
  for (const loan of await loansOfTool(ctx, toolId, "approved")) {
    if (isOverdue(loan, today)) {
      throw appError("CONFLICT", "This tool has not been returned yet.");
    }
    if (overlaps(loan, dates)) {
      throw appError("CONFLICT", "This tool is already lent out on those dates.");
    }
  }
}
