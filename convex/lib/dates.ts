/**
 * Loan dates are plain "YYYY-MM-DD" days with no time attached, so they cannot
 * shift when someone's clock is in another timezone. They also sort correctly
 * as text. No server code here, so the website can use this file too.
 */

export type Day = string;

export const MAX_LOAN_DAYS = 30;
export const MAX_DAYS_AHEAD = 180;

const DAY_MS = 24 * 60 * 60 * 1000;

const toMs = (day: Day) => Date.parse(`${day}T00:00:00Z`);
const fromMs = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

/** True only for real days: "2026-02-30" is refused. */
export function isDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = toMs(value);
  return !Number.isNaN(ms) && fromMs(ms) === value;
}

export function addDays(day: Day, days: number): Day {
  return fromMs(toMs(day) + days * DAY_MS);
}

/** Whole days from one day to another. Negative if `to` is earlier. */
export function daysBetween(from: Day, to: Day) {
  return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

/** Today's date in the given timezone. */
export function dayIn(timeZone: string, nowMs: number): Day {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(nowMs);
}

/** The hour, 0 to 23, in the given timezone. */
export function hourIn(timeZone: string, nowMs: number) {
  return Number(
    new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(nowMs),
  );
}

type Range = { startDate: Day; endDate: Day };

/** Both ends count: a loan ending on the 5th clashes with one starting then. */
export function overlaps(a: Range, b: Range) {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/** Worked out when needed and never stored, so it cannot go stale. */
export function isOverdue(loan: { status: string; endDate: Day }, today: Day) {
  return loan.status === "approved" && loan.endDate < today;
}
