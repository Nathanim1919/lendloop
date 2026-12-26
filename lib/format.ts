import { ConvexError } from "convex/values";
import { daysBetween, isOverdue, type Day } from "@/convex/lib/dates";
import type { LoanStatus } from "@/convex/lib/loans";
import type { TOOL_CATEGORIES, TOOL_CONDITIONS } from "@/convex/lib/toolOptions";

export const CATEGORY_LABELS: Record<(typeof TOOL_CATEGORIES)[number], string> = {
  hand_tools: "Hand tools",
  power_tools: "Power tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  ladders: "Ladders",
  cleaning: "Cleaning",
  automotive: "Automotive",
  other: "Other",
};

export const CONDITION_LABELS: Record<(typeof TOOL_CONDITIONS)[number], string> = {
  like_new: "Like new",
  good: "Good",
  worn: "Worn but works",
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** "Jan 4", with the year only when it differs from today's. */
export function formatDay(day: Day, today: Day) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  }).format(Date.parse(`${day}T00:00:00Z`));
}

export function formatRange(range: { startDate: Day; endDate: Day }, today: Day) {
  const start = formatDay(range.startDate, today);
  if (range.startDate === range.endDate) return start;
  return `${start} to ${formatDay(range.endDate, today)}`;
}

export type Tone = "good" | "warn" | "danger" | "neutral";
export type StatusText = { text: string; tone: Tone };

export function availability(
  booked: { startDate: Day; endDate: Day }[],
  today: Day,
): StatusText {
  const out = booked.find((loan) => loan.startDate <= today);
  if (!out) return { text: "Available", tone: "good" };
  if (out.endDate < today) return { text: "Not returned yet", tone: "danger" };
  return { text: `On loan until ${formatDay(out.endDate, today)}`, tone: "warn" };
}

export function loanStatusText(
  loan: {
    status: LoanStatus;
    startDate: Day;
    endDate: Day;
    autoClosed?: "dates_taken" | "listing_removed";
  },
  today: Day,
): StatusText {
  switch (loan.status) {
    case "pending":
      return { text: "Waiting for approval", tone: "warn" };
    case "declined":
      return {
        text: loan.autoClosed === "dates_taken" ? "Lent to someone else" : "Declined",
        tone: "neutral",
      };
    case "cancelled":
      return {
        text: loan.autoClosed === "listing_removed" ? "Tool no longer listed" : "Cancelled",
        tone: "neutral",
      };
    case "returned":
      return { text: "Returned", tone: "neutral" };
    case "approved": {
      if (isOverdue(loan, today)) {
        return { text: `${plural(daysBetween(loan.endDate, today), "day")} overdue`, tone: "danger" };
      }
      if (loan.startDate > today) {
        return { text: `Starts ${formatDay(loan.startDate, today)}`, tone: "good" };
      }
      const left = daysBetween(today, loan.endDate);
      if (left === 0) return { text: "Due today", tone: "warn" };
      if (left === 1) return { text: "Due tomorrow", tone: "warn" };
      return { text: `Due ${formatDay(loan.endDate, today)}`, tone: "good" };
    }
  }
}

/** Our own errors have a message written for people. Others stay hidden. */
export function errorMessage(error: unknown) {
  if (error instanceof ConvexError) {
    const message = (error.data as { message?: unknown } | null)?.message;
    if (typeof message === "string") return message;
  }
  return "Something went wrong. Please try again.";
}
