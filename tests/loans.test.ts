// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { isOverdue } from "../convex/lib/dates";
import type { LoanStatus } from "../convex/lib/loans";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");

const person = (name: string) => ({
  subject: `clerk_${name}`,
  name,
  email: `${name.toLowerCase()}@example.com`,
});
const DRILL = {
  name: "Drill",
  category: "power_tools" as const,
  condition: "good" as const,
  description: "",
};
const PAGE = { paginationOpts: { numItems: 20, cursor: null } };
const errorCode = (code: string) =>
  expect.objectContaining({ data: expect.objectContaining({ code }) });

/** Moves the clock to noon in New York on this day. */
const setToday = (day: string) => vi.setSystemTime(new Date(`${day}T17:00:00Z`));
const TODAY = "2027-01-10";

/** Tom owns the drill. Sara and Omar borrow. */
async function setup() {
  const t = convexTest({ schema, modules });
  const as = {
    visitor: t,
    tom: t.withIdentity(person("Tom")),
    sara: t.withIdentity(person("Sara")),
    omar: t.withIdentity(person("Omar")),
    admin: t.withIdentity(person("Admin")),
  };
  for (const user of [as.tom, as.sara, as.omar, as.admin]) await user.mutation(api.users.store);
  await t.mutation(internal.users.makeAdmin, { email: "admin@example.com" });
  const drill = await as.tom.mutation(api.tools.create, DRILL);
  return { t, as, drill };
}

let t: Awaited<ReturnType<typeof setup>>["t"];
let as: Awaited<ReturnType<typeof setup>>["as"];
let drill: Id<"tools">;
beforeEach(async () => {
  // Faking setTimeout too keeps scheduled sends from running by themselves.
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  setToday(TODAY);
  ({ t, as, drill } = await setup());
});
afterEach(() => vi.useRealTimers());

type Person = keyof typeof as;
const ask = (who: Person, startDate: string, endDate: string) =>
  as[who].mutation(api.loans.request, { toolId: drill, startDate, endDate });
const stored = async (loanId: Id<"loans">) =>
  (await t.run((ctx) => ctx.db.get("loans", loanId)))!;
const act = {
  approve: (who: Person, loanId: Id<"loans">) => as[who].mutation(api.loans.approve, { loanId }),
  decline: (who: Person, loanId: Id<"loans">) => as[who].mutation(api.loans.decline, { loanId }),
  cancel: (who: Person, loanId: Id<"loans">) => as[who].mutation(api.loans.cancel, { loanId }),
  markReturned: (who: Person, loanId: Id<"loans">) =>
    as[who].mutation(api.loans.markReturned, { loanId }),
};
type Action = keyof typeof act;

describe("who can do what", () => {
  const allowed: Record<Action, Person> = {
    approve: "tom",
    decline: "tom",
    markReturned: "tom",
    cancel: "sara",
  };
  const people: Person[] = ["visitor", "tom", "sara", "omar", "admin"];
  const table = (Object.keys(allowed) as Action[]).flatMap((action) =>
    people.map((who) => {
      const expected =
        who === allowed[action] ? "ok" : who === "visitor" ? "UNAUTHENTICATED" : "FORBIDDEN";
      return [who, action, expected] as const;
    }),
  );

  it.each(table)("%s: %s Sara's request for Tom's drill -> %s", async (who, action, expected) => {
    const loanId = await ask("sara", "2027-01-12", "2027-01-14");
    if (action === "markReturned") await act.approve("tom", loanId);
    const before = await stored(loanId);

    if (expected === "ok") {
      await act[action](who, loanId);
      expect((await stored(loanId)).status).not.toBe(before.status);
    } else {
      await expect(act[action](who, loanId)).rejects.toEqual(errorCode(expected));
      expect(await stored(loanId)).toEqual(before);
    }
  });

  it.each([
    ["visitor", "UNAUTHENTICATED"],
    ["tom", "FORBIDDEN"],
  ] as const)("%s cannot request the drill", async (who, code) => {
    await expect(ask(who, "2027-01-12", "2027-01-14")).rejects.toEqual(errorCode(code));
  });

  it("shows each side their own loans, by name only", async () => {
    await ask("sara", "2027-01-12", "2027-01-14");
    const borrowing = await as.sara.query(api.loans.listBorrowing, PAGE);
    const lending = await as.tom.query(api.loans.listLending, { ...PAGE, status: "pending" });
    expect(borrowing.page).toMatchObject([{ toolName: "Drill", neighborName: "Tom" }]);
    expect(lending.page).toMatchObject([{ toolName: "Drill", neighborName: "Sara" }]);
    expect(JSON.stringify([borrowing, lending])).not.toContain("@example.com");

    for (const other of ["omar", "admin"] as const) {
      expect((await as[other].query(api.loans.listBorrowing, PAGE)).page).toEqual([]);
      expect(
        (await as[other].query(api.loans.listLending, { ...PAGE, status: "pending" })).page,
      ).toEqual([]);
    }
  });

  it("lets only an admin see everyone's loans", async () => {
    await ask("sara", "2027-01-12", "2027-01-14");
    const args = { ...PAGE, status: "pending" as const };
    expect((await as.admin.query(api.admin.listLoans, args)).page).toMatchObject([
      { lenderName: "Tom", borrowerName: "Sara" },
    ]);
    await expect(as.tom.query(api.admin.listLoans, args)).rejects.toEqual(errorCode("FORBIDDEN"));
    await expect(as.visitor.query(api.admin.listLoans, args)).rejects.toEqual(
      errorCode("UNAUTHENTICATED"),
    );
    await expect(as.visitor.query(api.loans.listBorrowing, PAGE)).rejects.toEqual(
      errorCode("UNAUTHENTICATED"),
    );
    await expect(as.visitor.query(api.loans.listLending, args)).rejects.toEqual(
      errorCode("UNAUTHENTICATED"),
    );
  });
});

describe("status changes", () => {
  const statuses: LoanStatus[] = ["pending", "approved", "declined", "cancelled", "returned"];
  const moves: Record<Action, [Person, LoanStatus, LoanStatus]> = {
    approve: ["tom", "pending", "approved"],
    decline: ["tom", "pending", "declined"],
    cancel: ["sara", "pending", "cancelled"],
    markReturned: ["tom", "approved", "returned"],
  };
  const table = (Object.keys(moves) as Action[]).flatMap((action) =>
    statuses.map((from) => [action, from, from === moves[action][1]] as const),
  );

  it.each(table)("%s when %s: allowed = %s", async (action, from, isAllowed) => {
    const loanId = await ask("sara", "2027-01-12", "2027-01-14");
    await t.run((ctx) => ctx.db.patch("loans", loanId, { status: from }));
    const [who, , to] = moves[action];
    if (isAllowed) {
      await act[action](who, loanId);
      expect((await stored(loanId)).status).toBe(to);
    } else {
      await expect(act[action](who, loanId)).rejects.toEqual(errorCode("INVALID_STATE"));
      expect((await stored(loanId)).status).toBe(from);
    }
  });
});

describe("dates", () => {
  it.each([
    ["starts in the past", "2027-01-09", "2027-01-12"],
    ["ends before it starts", "2027-01-14", "2027-01-12"],
    ["is not a real date", "2027-02-30", "2027-03-02"],
    ["is longer than 30 days", "2027-01-12", "2027-02-11"],
    ["starts more than 180 days ahead", "2027-07-10", "2027-07-11"],
  ])("refuses a request that %s", async (_name, start, end) => {
    await expect(ask("sara", start, end)).rejects.toEqual(errorCode("INVALID"));
  });

  it.each([
    ["today, for one day", TODAY, TODAY],
    ["exactly 30 days", "2027-01-12", "2027-02-10"],
    ["exactly 180 days ahead", "2027-07-09", "2027-07-09"],
  ])("accepts %s", async (_name, start, end) => {
    expect((await stored(await ask("sara", start, end))).status).toBe("pending");
  });

  it("uses the neighborhood's today late in the evening", async () => {
    vi.setSystemTime(new Date("2027-01-11T03:00:00Z")); // still the 10th in New York
    await ask("sara", "2027-01-10", "2027-01-10");
  });

  it("refuses to approve a request whose dates have passed", async () => {
    const loanId = await ask("sara", "2027-01-11", "2027-01-12");
    setToday("2027-01-13");
    await expect(act.approve("tom", loanId)).rejects.toEqual(errorCode("INVALID"));
  });
});

describe("double-booking", () => {
  it("declines waiting requests that clash and leaves the others", async () => {
    const sara = await ask("sara", "2027-01-12", "2027-01-14");
    const clash = await ask("omar", "2027-01-14", "2027-01-16");
    const later = await ask("omar", "2027-01-20", "2027-01-21");

    await act.approve("tom", sara);

    expect(await stored(sara)).toMatchObject({ status: "approved" });
    expect(await stored(clash)).toMatchObject({ status: "declined", autoClosed: "dates_taken" });
    expect(await stored(later)).toMatchObject({ status: "pending" });
  });

  it("refuses to approve a clashing request even if one slipped through", async () => {
    const sara = await ask("sara", "2027-01-12", "2027-01-14");
    const omar = await ask("omar", "2027-01-13", "2027-01-15");
    await act.approve("tom", sara);
    await t.run((ctx) => ctx.db.patch("loans", omar, { status: "pending" }));
    await expect(act.approve("tom", omar)).rejects.toEqual(errorCode("CONFLICT"));
  });

  it("approves only one of two clashing requests sent together", async () => {
    const sara = await ask("sara", "2027-01-12", "2027-01-14");
    const omar = await ask("omar", "2027-01-13", "2027-01-15");
    await Promise.allSettled([act.approve("tom", sara), act.approve("tom", omar)]);
    const results = [(await stored(sara)).status, (await stored(omar)).status];
    expect(results.filter((status) => status === "approved")).toHaveLength(1);
  });

  it("refuses new requests on lent dates, and frees them after return", async () => {
    const sara = await ask("sara", "2027-01-12", "2027-01-14");
    await act.approve("tom", sara);
    await expect(ask("omar", "2027-01-14", "2027-01-15")).rejects.toEqual(errorCode("CONFLICT"));
    await ask("omar", "2027-01-15", "2027-01-16");
    await act.markReturned("tom", sara);
    await ask("omar", "2027-01-12", "2027-01-13");
  });

  it("refuses the same person asking twice for the same dates", async () => {
    const first = await ask("sara", "2027-01-12", "2027-01-14");
    await expect(ask("sara", "2027-01-13", "2027-01-15")).rejects.toEqual(errorCode("CONFLICT"));
    await act.cancel("sara", first);
    await ask("sara", "2027-01-13", "2027-01-15");
  });
});

describe("an overdue tool", () => {
  it("cannot be lent to anyone until it is returned", async () => {
    const sara = await ask("sara", "2027-01-10", "2027-01-12");
    const omar = await ask("omar", "2027-01-20", "2027-01-21");
    await act.approve("tom", sara);

    setToday("2027-01-13");
    await expect(act.approve("tom", omar)).rejects.toEqual(errorCode("CONFLICT"));
    await expect(ask("omar", "2027-02-01", "2027-02-02")).rejects.toEqual(errorCode("CONFLICT"));

    await act.markReturned("tom", sara);
    await act.approve("tom", omar);
  });

  it("is hidden from visitors while out, and shown again once returned", async () => {
    const seen = (today: string) => as.visitor.query(api.tools.listPublic, { today });
    const sara = await ask("sara", "2027-01-12", "2027-01-14");
    await act.approve("tom", sara);
    expect(await seen("2027-01-11")).toHaveLength(1);
    expect(await seen("2027-01-12")).toEqual([]);
    expect(await seen("2027-01-20")).toEqual([]);
    await act.markReturned("tom", sara);
    expect(await seen("2027-01-20")).toHaveLength(1);
  });
});

describe("removing a listing", () => {
  it("cancels waiting requests", async () => {
    const sara = await ask("sara", "2027-01-12", "2027-01-14");
    await as.tom.mutation(api.tools.remove, { toolId: drill });
    expect(await stored(sara)).toMatchObject({
      status: "cancelled",
      autoClosed: "listing_removed",
    });
    await expect(ask("omar", "2027-01-12", "2027-01-14")).rejects.toEqual(errorCode("NOT_FOUND"));
  });

  it("is refused for the owner during a loan, but an admin can, and it stays open", async () => {
    const sara = await ask("sara", "2027-01-12", "2027-01-14");
    await act.approve("tom", sara);
    await expect(as.tom.mutation(api.tools.remove, { toolId: drill })).rejects.toEqual(
      errorCode("CONFLICT"),
    );
    await as.admin.mutation(api.tools.remove, { toolId: drill });
    expect((await stored(sara)).status).toBe("approved");
    await act.markReturned("tom", sara);
    expect((await stored(sara)).status).toBe("returned");
  });
});

describe("sample data", () => {
  it("includes one overdue loan, and running it twice adds nothing", async () => {
    const run = () => t.mutation(internal.seed.run, { email: "tom@example.com" });
    const loans = () => t.run((ctx) => ctx.db.query("loans").take(50));
    await run();
    const first = await loans();
    expect(first.filter((loan) => isOverdue(loan, TODAY))).toHaveLength(1);
    await run();
    expect(await loans()).toEqual(first);
  });
});
