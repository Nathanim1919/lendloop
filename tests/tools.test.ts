// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { MAX_LISTINGS_PER_USER } from "../convex/lib/toolOptions";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");

const person = (name: string) => ({
  subject: `clerk_${name}`,
  name,
  email: `${name.toLowerCase()}@example.com`,
});
const DRILL = {
  name: "Cordless drill",
  category: "power_tools" as const,
  condition: "good" as const,
  description: "Two batteries.",
};
const FIRST_PAGE = { paginationOpts: { numItems: 20, cursor: null } };

const errorCode = (code: string) =>
  expect.objectContaining({ data: expect.objectContaining({ code }) });

async function setup() {
  const t = convexTest({ schema, modules });
  const as = {
    visitor: t,
    unsaved: t.withIdentity(person("Unsaved")),
    tom: t.withIdentity(person("Tom")),
    sara: t.withIdentity(person("Sara")),
    admin: t.withIdentity(person("Admin")),
  };
  for (const user of [as.tom, as.sara, as.admin]) await user.mutation(api.users.store);
  await t.mutation(internal.users.makeAdmin, { email: "admin@example.com" });
  const drill = await as.tom.mutation(api.tools.create, DRILL);
  return { t, as, drill };
}

let t: Awaited<ReturnType<typeof setup>>["t"];
let as: Awaited<ReturnType<typeof setup>>["as"];
let drill: Id<"tools">;
beforeEach(async () => {
  ({ t, as, drill } = await setup());
});

const stored = () => t.run((ctx) => ctx.db.get("tools", drill));

describe("who can do what", () => {
  type Caller = keyof typeof as;
  const table: [Caller, "read" | "create" | "update" | "remove", string | "ok"][] = [
    ["visitor", "read", "UNAUTHENTICATED"],
    ["visitor", "create", "UNAUTHENTICATED"],
    ["visitor", "update", "UNAUTHENTICATED"],
    ["visitor", "remove", "UNAUTHENTICATED"],
    ["unsaved", "read", "NO_ACCOUNT"],
    ["unsaved", "create", "NO_ACCOUNT"],
    ["unsaved", "update", "NO_ACCOUNT"],
    ["unsaved", "remove", "NO_ACCOUNT"],
    ["tom", "read", "ok"],
    ["tom", "create", "ok"],
    ["tom", "update", "ok"],
    ["tom", "remove", "ok"],
    ["sara", "read", "ok"],
    ["sara", "create", "ok"],
    ["sara", "update", "FORBIDDEN"],
    ["sara", "remove", "FORBIDDEN"],
    ["admin", "read", "ok"],
    ["admin", "create", "ok"],
    ["admin", "update", "FORBIDDEN"],
    ["admin", "remove", "ok"],
  ];

  it.each(table)("%s: %s Tom's tool -> %s", async (caller, action, expected) => {
    const before = await stored();
    const run = {
      read: () => as[caller].query(api.tools.list, FIRST_PAGE),
      create: () => as[caller].mutation(api.tools.create, DRILL),
      update: () => as[caller].mutation(api.tools.update, { toolId: drill, ...DRILL, name: "Changed" }),
      remove: () => as[caller].mutation(api.tools.remove, { toolId: drill }),
    }[action];

    if (expected === "ok") {
      await run();
    } else {
      await expect(run()).rejects.toEqual(errorCode(expected));
      expect(await stored()).toEqual(before);
    }
  });

  it("refuses visitors on every other signed-in query", async () => {
    await expect(as.visitor.query(api.tools.get, { toolId: drill })).rejects.toEqual(
      errorCode("UNAUTHENTICATED"),
    );
    await expect(as.visitor.query(api.tools.listMine)).rejects.toEqual(
      errorCode("UNAUTHENTICATED"),
    );
  });
});

describe("what people see", () => {
  it("gives visitors the name and category, and nothing else", async () => {
    expect(await as.visitor.query(api.tools.listPublic, { today: "2027-01-10" })).toEqual([
      { name: "Cordless drill", category: "power_tools" },
    ]);
  });

  it("gives neighbors the listing and owner's name, but not the email", async () => {
    const { page } = await as.sara.query(api.tools.list, FIRST_PAGE);
    expect(page).toEqual([
      { _id: drill, ...DRILL, isMine: false, owner: { name: "Tom", isTrustedLender: false }, booked: [] },
    ]);
    expect(await as.tom.query(api.tools.get, { toolId: drill })).toMatchObject({ isMine: true });
  });

  it("filters by category", async () => {
    await as.sara.mutation(api.tools.create, { ...DRILL, name: "Rake", category: "garden" });
    const { page } = await as.tom.query(api.tools.list, { ...FIRST_PAGE, category: "garden" });
    expect(page.map((tool) => tool.name)).toEqual(["Rake"]);
  });

  it("leaves out the caller's own tools when they look for one to borrow", async () => {
    await as.sara.mutation(api.tools.create, { ...DRILL, name: "Rake", category: "garden" });
    const names = async (who: "tom" | "sara", args = {}) =>
      (await as[who].query(api.tools.list, { ...FIRST_PAGE, toBorrow: true, ...args })).page.map(
        (tool) => tool.name,
      );
    expect(await names("tom")).toEqual(["Rake"]);
    expect(await names("sara")).toEqual(["Cordless drill"]);
    expect(await names("sara", { category: "garden" })).toEqual([]);
  });

  it("lists only the caller's own tools in listMine", async () => {
    await as.sara.mutation(api.tools.create, { ...DRILL, name: "Rake" });
    const mine = await as.sara.query(api.tools.listMine);
    expect(mine.map((tool) => tool.name)).toEqual(["Rake"]);
  });

  it("returns null for an address that is not a real tool", async () => {
    expect(await as.sara.query(api.tools.get, { toolId: "not-an-id" })).toBeNull();
  });
});

describe("changing listings", () => {
  it("saves trimmed text and leaves the owner alone", async () => {
    await as.tom.mutation(api.tools.update, { toolId: drill, ...DRILL, name: "  Hammer drill  " });
    const tom = await t.run((ctx) =>
      ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", "tom@example.com")).unique(),
    );
    expect(await stored()).toMatchObject({ name: "Hammer drill", ownerId: tom!._id });
  });

  it.each([
    ["a blank name", { name: "   " }],
    ["a long name", { name: "x".repeat(81) }],
    ["a long description", { description: "x".repeat(1001) }],
  ])("refuses %s", async (_name, change) => {
    await expect(
      as.tom.mutation(api.tools.create, { ...DRILL, ...change }),
    ).rejects.toEqual(errorCode("INVALID"));
    await expect(
      as.tom.mutation(api.tools.update, { toolId: drill, ...DRILL, ...change }),
    ).rejects.toEqual(errorCode("INVALID"));
  });

  it("refuses an owner chosen by the caller", async () => {
    const tool = await stored();
    const forged = { ...DRILL, ownerId: tool!.ownerId };
    await expect(as.sara.mutation(api.tools.create, forged)).rejects.toThrow();
  });

  it("hides a removed listing but keeps the record", async () => {
    await as.admin.mutation(api.tools.remove, { toolId: drill });

    expect(await as.visitor.query(api.tools.listPublic, { today: "2027-01-10" })).toEqual([]);
    expect((await as.sara.query(api.tools.list, FIRST_PAGE)).page).toEqual([]);
    expect(await as.tom.query(api.tools.listMine)).toEqual([]);
    expect(await as.sara.query(api.tools.get, { toolId: drill })).toBeNull();
    expect(await stored()).toMatchObject({ name: "Cordless drill", removedAt: expect.any(Number) });
    await expect(as.tom.mutation(api.tools.remove, { toolId: drill })).rejects.toEqual(
      errorCode("NOT_FOUND"),
    );
  });

  it("limits listings per person, and removing one frees a place", async () => {
    for (let i = 1; i < MAX_LISTINGS_PER_USER; i++) await as.tom.mutation(api.tools.create, DRILL);
    await expect(as.tom.mutation(api.tools.create, DRILL)).rejects.toEqual(errorCode("LIMIT"));
    await as.tom.mutation(api.tools.remove, { toolId: drill });
    await as.tom.mutation(api.tools.create, DRILL);
  });
});
