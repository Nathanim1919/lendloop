import { describe, expect, it } from "vitest";
import { addDays, dayIn, daysBetween, isDay, isOverdue, overlaps } from "../convex/lib/dates";

const range = (startDate: string, endDate: string) => ({ startDate, endDate });

describe("dates", () => {
  it.each([
    ["2027-01-31", true],
    ["2028-02-29", true],
    ["2027-02-29", false],
    ["2027-02-30", false],
    ["2027-13-01", false],
    ["2027-1-5", false],
    ["2027-01-05T00:00", false],
    ["", false],
  ])("isDay(%j) is %s", (value, expected) => expect(isDay(value)).toBe(expected));

  it("counts across months, years and clock changes", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(daysBetween("2027-03-13", "2027-03-15")).toBe(2);
  });

  it("uses the neighborhood's day, not UTC's", () => {
    const threeAmUtc = Date.UTC(2027, 0, 11, 3);
    expect(dayIn("America/New_York", threeAmUtc)).toBe("2027-01-10");
    expect(dayIn("Africa/Addis_Ababa", threeAmUtc)).toBe("2027-01-11");
  });

  it.each([
    ["same day at the edge", range("2027-01-05", "2027-01-08"), true],
    ["inside", range("2027-01-02", "2027-01-03"), true],
    ["around", range("2026-12-01", "2027-02-01"), true],
    ["the day after", range("2027-01-06", "2027-01-08"), false],
    ["the day before", range("2026-12-20", "2026-12-31"), false],
  ])("overlap: %s", (_name, other, expected) => {
    const loan = range("2027-01-01", "2027-01-05");
    expect(overlaps(loan, other)).toBe(expected);
    expect(overlaps(other, loan)).toBe(expected);
  });

  it("is overdue only after the last day, and only while approved", () => {
    const loan = { status: "approved", endDate: "2027-01-05" };
    expect(isOverdue(loan, "2027-01-05")).toBe(false);
    expect(isOverdue(loan, "2027-01-06")).toBe(true);
    expect(isOverdue({ ...loan, status: "returned" }, "2027-01-06")).toBe(false);
  });
});
