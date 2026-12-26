import { addDays, type Day } from "@/convex/lib/dates";
import { formatDay } from "@/lib/format";

const DAYS = 14;

/** The next two weeks at a glance: filled days are free. */
export function DayStrip({
  booked,
  today,
}: {
  booked: { startDate: Day; endDate: Day }[];
  today: Day;
}) {
  const overdue = booked.some((loan) => loan.endDate < today);
  const days = Array.from({ length: DAYS }, (_, index) => addDays(today, index));
  const isFree = (day: Day) =>
    !overdue && !booked.some((loan) => loan.startDate <= day && day <= loan.endDate);
  const free = days.filter(isFree).length;

  return (
    <div>
      <div aria-hidden="true" className="flex gap-0.5">
        {days.map((day) => (
          <span
            key={day}
            className={`h-2.5 flex-1 rounded-sm ${isFree(day) ? "bg-accent" : "border border-line"}`}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted">
        <span aria-hidden="true">Today</span>
        <span>
          {free} of {DAYS} days free
        </span>
        <span aria-hidden="true">{formatDay(days[DAYS - 1], today)}</span>
      </div>
    </div>
  );
}
