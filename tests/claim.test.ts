// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { sign } from "../convex/lib/hmac";
import { REPORT_WAIT_MS } from "../convex/lib/notifications";
import schema from "../convex/schema";
import { lastEmailText } from "../lib/format";

const modules = import.meta.glob("../convex/**/*.*s");
const newBackend = () => convexTest({ schema, modules });
const SECRET = "n8n-to-convex";
const fetchMock = vi.fn<typeof fetch>();

let t: ReturnType<typeof newBackend>;
let eventId: Id<"notifications">;
let approve: () => Promise<unknown>;
let markReturned: () => Promise<unknown>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2027-01-10T17:00:00Z"));
  vi.stubEnv("N8N_TO_CONVEX_SECRET", SECRET);
  vi.stubEnv("CONVEX_TO_N8N_SECRET", "convex-to-n8n");
  vi.stubEnv("N8N_WEBHOOK_BASE_URL", "http://n8n.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockImplementation(async () => new Response("", { status: 202 }));

  t = newBackend();
  const tom = t.withIdentity({ subject: "tom", name: "Tom Okafor", email: "tom@example.com" });
  const sara = t.withIdentity({ subject: "sara", name: "Sara Lee", email: "sara@example.com" });
  await tom.mutation(api.users.store);
  await sara.mutation(api.users.store);
  const toolId = await tom.mutation(api.tools.create, {
    name: "Drill",
    category: "power_tools",
    condition: "good",
    description: "Private description",
  });
  const loanId = await sara.mutation(api.loans.request, {
    toolId,
    startDate: "2027-01-12",
    endDate: "2027-01-14",
  });
  approve = () => tom.mutation(api.loans.approve, { loanId });
  markReturned = () => tom.mutation(api.loans.markReturned, { loanId });
  eventId = (await t.run((ctx) => ctx.db.query("notifications").first()))!._id;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function post(path: string, fields: unknown, secret = SECRET) {
  const body = JSON.stringify(fields);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await sign(secret, { timestamp, method: "POST", path, body });
  const response = await t.fetch(path, {
    method: "POST",
    headers: { "x-lendloop-timestamp": timestamp, "x-lendloop-signature": signature },
    body,
  });
  return { status: response.status, json: await response.json() };
}
const claim = (executionId: string) => post("/n8n/claim", { eventId, executionId });
const report = (executionId: string, status: string, errorCode?: string) =>
  post("/n8n/report", { eventId, executionId, status, errorCode });
const stored = async () => (await t.run((ctx) => ctx.db.get("notifications", eventId)))!;
const dispatch = () => t.action(internal.notifications.dispatch, { notificationId: eventId });
const waitForReportDeadline = () => vi.setSystemTime(Date.now() + REPORT_WAIT_MS + 10);

const DETAILS = {
  claimed: true,
  type: "request_created",
  to: { firstName: "Tom", email: "tom@example.com" },
  toolName: "Drill",
  startDate: "2027-01-12",
  endDate: "2027-01-14",
  dashboardUrl: "http://localhost:3000/dashboard",
};

describe("claiming", () => {
  it("gives the winner exactly the fields an email needs", async () => {
    await dispatch();
    expect(await claim("run-1")).toEqual({ status: 200, json: DETAILS });
    expect(await stored()).toMatchObject({ status: "claimed", claimedBy: "run-1" });
  });

  it("lets only one run win when a webhook arrives twice", async () => {
    const answers = await Promise.all([claim("run-1"), claim("run-2")]);
    expect(answers.filter((a) => a.json.claimed)).toHaveLength(1);
    expect(answers.filter((a) => !a.json.claimed)[0].json).toEqual({ claimed: false });
  });

  it("answers the same run again if our first answer got lost", async () => {
    await claim("run-1");
    expect((await claim("run-1")).json).toEqual(DETAILS);
  });

  it("refuses everyone once it is sent", async () => {
    await claim("run-1");
    await report("run-1", "sent");
    expect((await claim("run-1")).json).toEqual({ claimed: false });
    expect((await claim("run-2")).json).toEqual({ claimed: false });
  });

  it("wins even before Convex has heard that n8n accepted the webhook", async () => {
    fetchMock.mockImplementationOnce(async () => {
      await claim("run-1");
      throw new DOMException("", "TimeoutError");
    });
    await dispatch();
    expect(await stored()).toMatchObject({ status: "claimed", attempts: 1 });
  });

  it("answers claimed: false for an unknown event", async () => {
    const answer = await post("/n8n/claim", { eventId: "nope", executionId: "run-1" });
    expect(answer).toEqual({ status: 200, json: { claimed: false } });
  });
});

describe("reporting", () => {
  it("records that it was sent, and a repeat changes nothing", async () => {
    await claim("run-1");
    expect((await report("run-1", "sent")).status).toBe(200);
    const first = await stored();
    expect(first).toMatchObject({ status: "sent", sentAt: expect.any(Number) });
    vi.setSystemTime(Date.now() + 5000);
    expect((await report("run-1", "failed")).status).toBe(200);
    expect(await stored()).toEqual(first);
  });

  it("refuses a run that did not claim it", async () => {
    expect((await report("run-1", "sent")).status).toBe(409);
    await claim("run-1");
    expect((await report("run-2", "sent")).status).toBe(409);
    expect((await stored()).status).toBe("claimed");
  });

  it("keeps a short error code but never a full error message", async () => {
    await claim("run-1");
    await report("run-1", "failed", "Mailbox tom@example.com is full");
    expect(await stored()).toMatchObject({ status: "failed", errorCode: "send_failed" });
  });
});

describe("when n8n claims it and then goes silent", () => {
  it("is marked unconfirmed and never sent again by itself", async () => {
    await claim("run-1");
    waitForReportDeadline();
    await t.mutation(internal.notifications.retryDue);
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
    expect(await stored()).toMatchObject({ status: "unconfirmed", errorCode: "no_report" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await claim("run-2")).json).toEqual({ claimed: false });
  });

  it("still accepts a late report", async () => {
    await claim("run-1");
    waitForReportDeadline();
    await t.mutation(internal.notifications.retryDue);
    await report("run-1", "sent");
    const late = await stored();
    expect(late.status).toBe("sent");
    expect(late.errorCode).toBeUndefined();
  });
});

describe("daily overdue reminders", () => {
  const ask = async (executionId: string) =>
    (await post("/n8n/claim-overdue", { executionId })).json.reminders;
  const onDay = (day: string) => vi.setSystemTime(new Date(`${day}T17:00:00Z`));

  it("starts the day after the last day, with only what the email needs", async () => {
    await approve();
    onDay("2027-01-14");
    expect(await ask("run-1")).toEqual([]);
    onDay("2027-01-16");
    expect(await ask("run-2")).toEqual([
      {
        eventId: expect.any(String),
        to: { firstName: "Sara", email: "sara@example.com" },
        toolName: "Drill",
        endDate: "2027-01-14",
        daysOverdue: 2,
        dashboardUrl: "http://localhost:3000/dashboard",
      },
    ]);
  });

  it("gives one reminder a day, however often the job runs", async () => {
    await approve();
    onDay("2027-01-15");
    const both = await Promise.all([ask("run-1"), ask("run-2")]);
    expect(both.flat()).toHaveLength(1);
    expect(await ask("run-3")).toEqual([]);
    onDay("2027-01-16");
    expect(await ask("run-4")).toHaveLength(1);
  });

  it("repeats the same answer to the same run, until it has reported", async () => {
    await approve();
    onDay("2027-01-15");
    const first = await ask("run-1");
    expect(await ask("run-1")).toEqual(first);
    const { status } = await post("/n8n/report", {
      eventId: first[0].eventId,
      executionId: "run-1",
      status: "sent",
    });
    expect(status).toBe(200);
    expect(await ask("run-1")).toEqual([]);
  });

  it("follows the neighborhood's day, not the server's", async () => {
    await approve();
    // Already the 15th in UTC, still the evening of the 14th in New York.
    vi.setSystemTime(new Date("2027-01-15T03:00:00Z"));
    expect(await ask("run-1")).toEqual([]);
  });

  it("skips a request nobody approved", async () => {
    onDay("2027-01-20");
    expect(await ask("run-1")).toEqual([]);
  });

  it("skips a loan that was returned", async () => {
    await approve();
    await markReturned();
    onDay("2027-01-20");
    expect(await ask("run-1")).toEqual([]);
  });
});

describe("the latest email shown on a loan", () => {
  const PAGE = { paginationOpts: { numItems: 5, cursor: null } };
  const shown = async () => {
    const sara = t.withIdentity({ subject: "sara", name: "Sara Lee", email: "sara@example.com" });
    return (await sara.query(api.loans.listBorrowing, PAGE)).page[0].lastEmail;
  };

  it("appears once it is really sent, and gives way to a newer one", async () => {
    await claim("run-1");
    expect(await shown()).toBeNull();
    await report("run-1", "sent");
    expect(await shown()).toEqual({ kind: "request_created", sentOn: "2027-01-10" });

    await approve();
    // Already the 17th in UTC, still the evening of the 16th in New York.
    vi.setSystemTime(new Date("2027-01-17T03:00:00Z"));
    const { reminders } = (await post("/n8n/claim-overdue", { executionId: "run-2" })).json;
    const sent = { eventId: reminders[0].eventId, executionId: "run-2", status: "sent" };
    await post("/n8n/report", sent);
    expect(await shown()).toEqual({ kind: "overdue_reminder", sentOn: "2027-01-16" });
  });

  it("does not count one that failed", async () => {
    await claim("run-1");
    await report("run-1", "failed", "mail_error");
    expect(await shown()).toBeNull();
  });

  it.each([
    ["2027-01-10", "Reminder sent today"],
    ["2027-01-11", "Reminder sent yesterday"],
    ["2027-01-12", "Reminder sent 2 days ago"],
  ])("reads well on %s", (today, text) => {
    expect(lastEmailText({ kind: "overdue_reminder", sentOn: "2027-01-10" }, today)).toBe(text);
  });
});

describe("the signed addresses", () => {
  it.each(["/n8n/claim", "/n8n/claim-overdue", "/n8n/report"])("%s refuses a wrong signature", async (path) => {
    const fields = { eventId, executionId: "run-1", status: "sent" };
    expect((await post(path, fields, "wrong-secret")).status).toBe(401);
    expect(await stored()).not.toHaveProperty("claimedBy");
  });

  it.each([
    ["/n8n/claim", { executionId: "run-1" }],
    ["/n8n/claim", null],
    ["/n8n/report", { eventId: "x", executionId: "run-1", status: "maybe" }],
  ])("%s refuses a badly shaped body", async (path, fields) => {
    expect((await post(path, fields)).status).toBe(400);
  });
});
