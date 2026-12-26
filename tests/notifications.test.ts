// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");
const person = (name: string) => ({
  subject: `clerk_${name}`,
  name,
  email: `${name.toLowerCase()}@example.com`,
});

/** Tom owns the drill. Sara and Omar borrow. */
async function setup() {
  const t = convexTest({ schema, modules });
  const as = {
    tom: t.withIdentity(person("Tom")),
    sara: t.withIdentity(person("Sara")),
    omar: t.withIdentity(person("Omar")),
  };
  for (const user of Object.values(as)) await user.mutation(api.users.store);
  const drill = await as.tom.mutation(api.tools.create, {
    name: "Drill",
    category: "power_tools",
    condition: "good",
    description: "",
  });
  return { t, as, drill };
}

let t: Awaited<ReturnType<typeof setup>>["t"];
let as: Awaited<ReturnType<typeof setup>>["as"];
let drill: Id<"tools">;
beforeEach(async () => {
  // Faking setTimeout too keeps scheduled sends from running by themselves.
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2027-01-10T17:00:00Z"));
  ({ t, as, drill } = await setup());
});
afterEach(() => vi.useRealTimers());

const ask = (who: "sara" | "omar", startDate = "2027-01-12", endDate = "2027-01-14") =>
  as[who].mutation(api.loans.request, { toolId: drill, startDate, endDate });

/** Every saved notification as "kind -> recipient", oldest first. */
const saved = () =>
  t.run(async (ctx) => {
    const all = await ctx.db.query("notifications").take(50);
    return await Promise.all(
      all.map(async (n) => `${n.kind} -> ${(await ctx.db.get("users", n.recipientId))!.name}`),
    );
  });

describe("saving notifications", () => {
  it("tells the lender about a new request, once, waiting to be sent", async () => {
    const loanId = await ask("sara");
    const all = await t.run((ctx) => ctx.db.query("notifications").take(50));
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ kind: "request_created", loanId, status: "pending", attempts: 0 });
    expect(await saved()).toEqual(["request_created -> Tom"]);
  });

  it("tells the borrower when approved, and again when returned", async () => {
    const loanId = await ask("sara");
    await as.tom.mutation(api.loans.approve, { loanId });
    await as.tom.mutation(api.loans.markReturned, { loanId });
    expect((await saved()).slice(1)).toEqual([
      "request_approved -> Sara",
      "loan_returned -> Sara",
    ]);
  });

  it("tells the borrower when declined", async () => {
    const loanId = await ask("sara");
    await as.tom.mutation(api.loans.decline, { loanId });
    expect((await saved()).slice(1)).toEqual(["request_declined -> Sara"]);
  });

  it("tells the lender when the borrower cancels", async () => {
    const loanId = await ask("sara");
    await as.sara.mutation(api.loans.cancel, { loanId });
    expect((await saved()).slice(1)).toEqual(["request_cancelled -> Tom"]);
  });

  it("tells everyone whose request was closed by someone else's approval", async () => {
    const loanId = await ask("sara");
    await ask("omar", "2027-01-14", "2027-01-15");
    await as.tom.mutation(api.loans.approve, { loanId });
    expect((await saved()).slice(2)).toEqual([
      "request_approved -> Sara",
      "request_declined -> Omar",
    ]);
  });

  it("tells waiting borrowers when the listing is removed", async () => {
    await ask("sara");
    await as.tom.mutation(api.tools.remove, { toolId: drill });
    expect((await saved()).slice(1)).toEqual(["listing_removed -> Sara"]);
  });

  it("saves nothing when the change is refused", async () => {
    const loanId = await ask("sara");
    const before = await saved();
    await expect(as.omar.mutation(api.loans.approve, { loanId })).rejects.toThrow();
    await expect(ask("sara")).rejects.toThrow();
    expect(await saved()).toEqual(before);
  });

  it("holds no names, emails or message text", async () => {
    await ask("sara");
    const [notification] = await t.run((ctx) => ctx.db.query("notifications").take(1));
    expect(Object.keys(notification).sort()).toEqual([
      "_creationTime",
      "_id",
      "attempts",
      "dedupeKey",
      "kind",
      "loanId",
      "nextAttemptAt",
      "recipientId",
      "status",
    ]);
  });
});
