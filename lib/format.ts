import { ConvexError, type Infer } from "convex/values";
import { daysBetween, isOverdue, type Day } from "@/convex/lib/dates";
import type { LoanStatus } from "@/convex/lib/loans";
import type { notificationKind } from "@/convex/lib/notifications";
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

type MessageKind = Infer<typeof notificationKind>;

export const MESSAGE_LABELS: Record<MessageKind, string> = {
  request_created: "New request",
  request_approved: "Request approved",
  request_declined: "Request declined",
  request_cancelled: "Request cancelled",
  listing_removed: "Listing removed",
  loan_returned: "Tool returned",
  overdue_reminder: "Overdue reminder",
};

const EMAIL_SENT: Record<MessageKind, string> = {
  request_created: "Request email sent",
  request_approved: "Approval email sent",
  request_declined: "Answer sent by email",
  request_cancelled: "Cancellation email sent",
  listing_removed: "Removal email sent",
  loan_returned: "Return email sent",
  overdue_reminder: "Reminder sent",
};

/** "Reminder sent 2 days ago" */
export function lastEmailText({ kind, sentOn }: { kind: MessageKind; sentOn: Day }, today: Day) {
  const days = daysBetween(sentOn, today);
  // An email just after midnight can arrive before this page knows it is a new day.
  const when = days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return `${EMAIL_SENT[kind]} ${when}`;
}

const REASONS: Record<string, string> = {
  no_report: "n8n took it but never said whether it was sent.",
  mail_unreachable: "The mail server could not be reached.",
  mail_error: "The mail server refused it or stopped answering.",
};

const HANDOVER = /^(http_\d+|timeout|unreachable|not_configured|no_answer|not_claimed)$/;

/** Why a message did not arrive. The code stays visible for looking things up. */
export function failureReason(errorCode: string) {
  if (REASONS[errorCode]) return REASONS[errorCode];
  return HANDOVER.test(errorCode)
    ? `Convex could not hand it to n8n (${errorCode}).`
    : `n8n could not send it (${errorCode}).`;
}

/** "Dec 27, 5:10 PM", in the reader's own timezone. */
export function formatTime(ms: number) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(ms);
}

/** Our own errors have a message written for people. Others stay hidden. */
export function errorMessage(error: unknown) {
  if (error instanceof ConvexError) {
    const message = (error.data as { message?: unknown } | null)?.message;
    if (typeof message === "string") return message;
  }
  return "Something went wrong. Please try again.";
}
