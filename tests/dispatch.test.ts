// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { verify } from "../convex/lib/hmac";
import { ACCEPTED_WAIT_MS, MAX_ATTEMPTS, RETRY_DELAYS_MS } from "../convex/lib/notifications";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");
const person = (name: string) => ({ subject: name, name, email: `${name}@example.com` });
const SECRET = "convex-to-n8n";

const fetchMock = vi.fn<typeof fetch>();
const answer = (status: number) => async () => new Response("", { status });

let t: ReturnType<typeof newBackend>;
let id: Id<"notifications">;
const newBackend = () => convexTest({ schema, modules });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2027-01-10T17:00:00Z"));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("N8N_WEBHOOK_BASE_URL", "http://n8n.test");
  vi.stubEnv("CONVEX_TO_N8N_SECRET", SECRET);
  fetchMock.mockReset().mockImplementation(answer(202));

  t = newBackend();
  const tom = t.withIdentity(person("tom"));
  const sara = t.withIdentity(person("sara"));
  await tom.mutation(api.users.store);
  await sara.mutation(api.users.store);
  const toolId = await tom.mutation(api.tools.create, {
    name: "Secret drill name",
    category: "power_tools",
    condition: "good",
    description: "",
  });
  await sara.mutation(api.loans.request, {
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

const stored = async () => (await t.run((ctx) => ctx.db.get("notifications", id)))!;
const dispatch = () => t.action(internal.notifications.dispatch, { notificationId: id });
/** Adds a small margin, because a transaction's time can round up. */
const wait = (ms: number) => vi.setSystemTime(Date.now() + ms + 10);
/** Runs what is scheduled for now. "Now" can round up to the next millisecond. */
async function runScheduled() {
  vi.advanceTimersByTime(1);
  await t.finishInProgressScheduledFunctions();
}
/** What the cron does, including the sends it schedules. */
async function runRetries() {
  await t.mutation(internal.notifications.retryDue);
  await runScheduled();
}

describe("handing a notification to n8n", () => {
  it("happens by itself right after the loan change", async () => {
    await runScheduled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await stored()).toMatchObject({ status: "accepted", attempts: 1 });
  });

  it("sends a signed message holding only an ID and a type", async () => {
    await dispatch();
    const [url, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init!.headers);
    expect(String(url)).toBe("http://n8n.test/webhook/lendloop-notification");
    expect(JSON.parse(init!.body as string)).toEqual({ eventId: id, type: "request_created" });
    expect(
      await verify(SECRET, {
        timestamp: headers.get("x-lendloop-timestamp"),
        signature: headers.get("x-lendloop-signature"),
        method: "POST",
        path: "/webhook/lendloop-notification",
        body: init!.body as string,
      }),
    ).toEqual({ ok: true });
  });

  it("does not send again once n8n has accepted it", async () => {
    await dispatch();
    await dispatch();
    await runRetries();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends once when two runs start together", async () => {
    await Promise.all([dispatch(), dispatch()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("when n8n does not accept it", () => {
  it("waits longer each time, then gives up and says why", async () => {
    fetchMock.mockImplementation(answer(503));
    await dispatch();
    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
      expect(await stored()).toMatchObject({
        status: "pending",
        attempts: attempt,
        errorCode: "http_503",
      });
      wait(RETRY_DELAYS_MS[attempt - 1] - 1000);
      await runRetries();
      expect(fetchMock).toHaveBeenCalledTimes(attempt);
      wait(1000);
      await runRetries();
      expect(fetchMock).toHaveBeenCalledTimes(attempt + 1);
    }
    expect(await stored()).toMatchObject({ status: "failed", errorCode: "http_503" });

    wait(24 * 60 * 60 * 1000);
    await runRetries();
    expect(fetchMock).toHaveBeenCalledTimes(MAX_ATTEMPTS);
  });

  it("recovers when n8n comes back", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("connection refused"));
    await dispatch();
    expect(await stored()).toMatchObject({ status: "pending", errorCode: "unreachable" });
    wait(RETRY_DELAYS_MS[0]);
    await runRetries();
    const recovered = await stored();
    expect(recovered).toMatchObject({ status: "accepted", attempts: 2 });
    expect(recovered.errorCode).toBeUndefined();
  });

  it.each([
    ["a timeout", () => fetchMock.mockRejectedValue(new DOMException("", "TimeoutError")), "timeout"],
    ["a missing setting", () => vi.stubEnv("N8N_WEBHOOK_BASE_URL", ""), "not_configured"],
  ])("records %s", async (_name, arrange, errorCode) => {
    arrange();
    await dispatch();
    expect(await stored()).toMatchObject({ status: "pending", errorCode });
  });
});

describe("when a run dies halfway", () => {
  it("is tried again if Convex stopped before hearing back", async () => {
    await t.mutation(internal.notifications.beginAttempt, { notificationId: id });
    wait(RETRY_DELAYS_MS[0]);
    await runRetries();
    expect(await stored()).toMatchObject({ status: "accepted", attempts: 2 });
  });

  it("is marked failed if the very last attempt stopped", async () => {
    for (const delay of RETRY_DELAYS_MS) {
      await t.mutation(internal.notifications.beginAttempt, { notificationId: id });
      wait(delay);
    }
    await runRetries();
    expect(await stored()).toMatchObject({ status: "failed", errorCode: "no_answer" });
  });

  it("is offered again if n8n accepted it but never asked for the details", async () => {
    await dispatch();
    wait(ACCEPTED_WAIT_MS);
    await runRetries();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await stored()).toMatchObject({ status: "accepted", attempts: 2 });
  });

  it("does not go backwards if n8n already finished the job", async () => {
    await t.mutation(internal.notifications.beginAttempt, { notificationId: id });
    await t.run((ctx) => ctx.db.patch("notifications", id, { status: "sent" }));
    await t.mutation(internal.notifications.recordAttempt, {
      notificationId: id,
      errorCode: "timeout",
    });
    expect((await stored()).status).toBe("sent");
  });
});
