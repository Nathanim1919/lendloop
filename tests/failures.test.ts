// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { sign } from "../convex/lib/hmac";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");
const newBackend = () => convexTest({ schema, modules });
const SECRET = "n8n-to-convex";
const person = (name: string) => ({ subject: name, name, email: `${name}@example.com` });
const fetchMock = vi.fn<typeof fetch>();

let t: ReturnType<typeof newBackend>;
let as: Record<"tom" | "sara" | "ada", ReturnType<typeof t.withIdentity>>;
let loanId: Id<"loans">;
let id: Id<"notifications">;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2027-01-10T17:00:00Z"));
  vi.stubEnv("N8N_TO_CONVEX_SECRET", SECRET);
  vi.stubEnv("CONVEX_TO_N8N_SECRET", "convex-to-n8n");
  vi.stubEnv("N8N_WEBHOOK_BASE_URL", "http://n8n.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockImplementation(async () => new Response("", { status: 202 }));

  t = newBackend();
  as = {
    tom: t.withIdentity(person("tom")),
    sara: t.withIdentity(person("sara")),
    ada: t.withIdentity(person("ada")),
  };
  for (const user of Object.values(as)) await user.mutation(api.users.store);
  await t.mutation(internal.users.makeAdmin, { email: "ada@example.com" });
  const toolId = await as.tom.mutation(api.tools.create, {
    name: "Drill",
    category: "power_tools",
    condition: "good",
    description: "",
  });
  loanId = await as.sara.mutation(api.loans.request, {
    toolId,
    startDate: "2027-01-12",
    endDate: "2027-01-14",
  });
  id = (await t.run((ctx) => ctx.db.query("notifications").first()))!._id;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const problems = () => as.ada.query(api.admin.automationProblems);
const set = (fields: object) => t.run((ctx) => ctx.db.patch("notifications", id, fields));
async function reportFailure(fields: unknown) {
  const [path, body] = ["/n8n/failure", JSON.stringify(fields)];
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await sign(SECRET, { timestamp, method: "POST", path, body });
  const headers = { "x-lendloop-timestamp": timestamp, "x-lendloop-signature": signature };
  return (await t.fetch(path, { method: "POST", headers, body })).status;
}

describe("a broken n8n run", () => {
  const failure = { workflow: "Notify", step: "Write the email", executionId: "7" };

  it("shows up once, without the error text, until an admin dismisses it", async () => {
    expect(await reportFailure({ ...failure, message: "tom@example.com bounced" })).toBe(200);
    expect(await reportFailure(failure)).toBe(200);
    const { workflows } = await problems();
    expect(workflows).toHaveLength(1);
    expect(workflows[0]).toMatchObject({ workflow: "Notify", step: "Write the email" });
    expect(JSON.stringify(await t.run((ctx) => ctx.db.query("workflowFailures").take(5)))).not.toContain("@");

    await as.ada.mutation(api.admin.dismissFailure, { failureId: workflows[0]._id });
    expect((await problems()).workflows).toEqual([]);
  });

  it("is refused without a workflow name", async () => {
    expect(await reportFailure({ executionId: "7" })).toBe(400);
  });
});

describe("a daily job that never ran", () => {
  const check = () => t.mutation(internal.notifications.checkRemindersRan);
  const at = (time: string) => vi.setSystemTime(new Date(time));

  it("is reported once, after its second chance has passed", async () => {
    await as.tom.mutation(api.loans.approve, { loanId });
    at("2027-01-16T18:20:00Z"); // 13:20 in New York
    await check();
    expect((await problems()).workflows).toEqual([]);
    at("2027-01-16T19:20:00Z"); // 14:20
    await check();
    await check();
    expect((await problems()).workflows).toHaveLength(1);
  });

  it("is not reported if the job ran, or if nothing is overdue", async () => {
    at("2027-01-11T20:00:00Z");
    await check();
    await as.tom.mutation(api.loans.approve, { loanId });
    at("2027-01-16T14:00:00Z");
    await t.mutation(internal.notifications.claimOverdue, { executionId: "9" });
    at("2027-01-16T20:00:00Z");
    await check();
    expect((await problems()).workflows).toEqual([]);
  });
});

describe("a message that did not arrive", () => {
  it("is listed, and Send again delivers it to a new run", async () => {
    await set({ status: "unconfirmed", claimedBy: "1", errorCode: "no_report", attempts: 1 });
    expect((await problems()).messages).toMatchObject([
      { kind: "request_created", toolName: "Drill", recipientName: "tom", errorCode: "no_report" },
    ]);

    await as.ada.mutation(api.admin.sendAgain, { notificationId: id });
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
    expect(fetchMock).toHaveBeenCalled();
    expect((await problems()).messages).toEqual([]);
    const claim = { eventId: id, executionId: "2" };
    expect(await t.mutation(internal.notifications.claim, claim)).not.toBeNull();
  });

  it("cannot be sent again if it was sent, or if it is a reminder", async () => {
    const again = () => as.ada.mutation(api.admin.sendAgain, { notificationId: id });
    await set({ status: "sent" });
    await expect(again()).rejects.toThrow("already on its way");
    await set({ status: "failed", kind: "overdue_reminder" });
    await expect(again()).rejects.toThrow("each day");
  });
});

it("keeps all of this away from people who are not admins", async () => {
  await set({ status: "failed" });
  await expect(as.tom.query(api.admin.automationProblems)).rejects.toThrow("FORBIDDEN");
  await expect(
    as.tom.mutation(api.admin.sendAgain, { notificationId: id }),
  ).rejects.toThrow("FORBIDDEN");
});
