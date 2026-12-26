"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { DayPicker, type DateRange } from "react-day-picker";
import { api } from "@/convex/_generated/api";
import {
  addDays,
  daysBetween,
  MAX_DAYS_AHEAD,
  MAX_LOAN_DAYS,
  type Day,
} from "@/convex/lib/dates";
import { formatRange } from "@/lib/format";
import { useTask } from "@/lib/hooks";
import type { Listing } from "./tool-details";
import { ErrorNote, primaryButton, secondaryButton } from "./ui";

// The calendar uses local Date objects; the app uses plain "YYYY-MM-DD" days.
function toDate(day: Day) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}
function toDay(date: Date): Day {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function RequestForm({ tool, today }: { tool: Listing; today: Day }) {
  const request = useMutation(api.loans.request);
  const { run, pending, error } = useTask();
  const [range, setRange] = useState<DateRange | undefined>();
  const [sent, setSent] = useState<string | null>(null);

  if (sent) {
    return (
      <div role="status" className="space-y-4">
        <p>
          <strong className="font-semibold">Request sent.</strong> {tool.owner.name} will decide
          about {sent}.
        </p>
        <Link href="/dashboard" className={secondaryButton}>
          See my requests
        </Link>
      </div>
    );
  }
  if (tool.booked.some((loan) => loan.endDate < today)) {
    return <p>The last borrower has not returned this tool yet, so it cannot be booked.</p>;
  }

  const last = addDays(today, MAX_DAYS_AHEAD + MAX_LOAN_DAYS);
  // Picking one day means borrowing for that day only.
  const dates = range?.from && {
    startDate: toDay(range.from),
    endDate: toDay(range.to ?? range.from),
  };
  const length = dates ? daysBetween(dates.startDate, dates.endDate) + 1 : 0;

  async function submit() {
    if (!dates) return;
    const ok = await run(() => request({ toolId: tool._id, ...dates }));
    if (ok) setSent(formatRange(dates, today));
  }

  return (
    <div className="space-y-4">
      <DayPicker
        mode="range"
        selected={range}
        onSelect={setRange}
        excludeDisabled
        max={MAX_LOAN_DAYS - 1}
        today={toDate(today)}
        defaultMonth={toDate(today)}
        startMonth={toDate(today)}
        endMonth={toDate(last)}
        disabled={[
          { before: toDate(today) },
          { after: toDate(last) },
          ...tool.booked.map((loan) => ({
            from: toDate(loan.startDate),
            to: toDate(loan.endDate),
          })),
        ]}
      />
      <p aria-live="polite" className="min-h-12 max-w-[280px] text-muted">
        {dates
          ? `${formatRange(dates, today)}, ${length} ${length === 1 ? "day" : "days"}`
          : "Choose the first and last day. Crossed-out days are taken or past."}
      </p>
      <ErrorNote>{error}</ErrorNote>
      <button
        type="button"
        disabled={!dates || pending}
        onClick={() => void submit()}
        className={primaryButton}
      >
        {pending ? "Sending…" : "Ask to borrow"}
      </button>
    </div>
  );
}
