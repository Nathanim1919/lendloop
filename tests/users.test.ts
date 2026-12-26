// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");
const setup = () => convexTest({ schema, modules });

const SARA = { subject: "clerk_sara", name: "Sara", email: "sara@example.com" };
const TOM = { subject: "clerk_tom", name: "Tom", email: "tom@example.com" };

const allUsers = (t: ReturnType<typeof setup>) =>
  t.run((ctx) => ctx.db.query("users").take(10));

const errorCode = (code: string) =>
  expect.objectContaining({ data: expect.objectContaining({ code }) });

describe("saving a user", () => {
  it("creates an ordinary user on first sign-in", async () => {
    const t = setup();
    const sara = t.withIdentity(SARA);
    expect(await sara.query(api.users.me)).toBeNull();

    await sara.mutation(api.users.store);

    expect(await sara.query(api.users.me)).toEqual({
      name: "Sara",
      email: "sara@example.com",
      role: "user",
      isTrustedLender: false,
    });
  });

  it("does not create a second record on later sign-ins", async () => {
    const t = setup();
    await t.withIdentity(SARA).mutation(api.users.store);
    await t.withIdentity(SARA).mutation(api.users.store);
    expect(await allUsers(t)).toHaveLength(1);
  });

  it("updates name and email but keeps the role and trusted mark", async () => {
    const t = setup();
    await t.withIdentity(SARA).mutation(api.users.store);
    const [saved] = await allUsers(t);
    await t.run((ctx) =>
      ctx.db.patch("users", saved._id, { role: "admin", isTrustedLender: true }),
    );

    const renamed = t.withIdentity({ ...SARA, name: "Sara K", email: "new@example.com" });
    await renamed.mutation(api.users.store);

    expect(await renamed.query(api.users.me)).toEqual({
      name: "Sara K",
      email: "new@example.com",
      role: "admin",
      isTrustedLender: true,
    });
  });

  it("refuses visitors and tokens without an email", async () => {
    const t = setup();
    await expect(t.mutation(api.users.store)).rejects.toEqual(errorCode("UNAUTHENTICATED"));
    await expect(
      t.withIdentity({ ...SARA, email: undefined }).mutation(api.users.store),
    ).rejects.toEqual(errorCode("NO_EMAIL"));
    expect(await allUsers(t)).toHaveLength(0);
  });

  it("shows each person only their own account", async () => {
    const t = setup();
    await t.withIdentity(SARA).mutation(api.users.store);
    await t.withIdentity(TOM).mutation(api.users.store);
    expect(await t.withIdentity(TOM).query(api.users.me)).toMatchObject({ name: "Tom" });
    expect(await t.query(api.users.me)).toBeNull();
  });
});

describe("makeAdmin", () => {
  it("promotes only the matching user", async () => {
    const t = setup();
    await t.withIdentity(SARA).mutation(api.users.store);
    await t.withIdentity(TOM).mutation(api.users.store);
    await t.mutation(internal.users.makeAdmin, { email: SARA.email });
    expect(await t.withIdentity(SARA).query(api.users.me)).toMatchObject({ role: "admin" });
    expect(await t.withIdentity(TOM).query(api.users.me)).toMatchObject({ role: "user" });
  });

  it("fails if nobody has that email", async () => {
    await expect(
      setup().mutation(internal.users.makeAdmin, { email: "nobody@example.com" }),
    ).rejects.toThrow("found 0");
  });
});

describe("setTrustedLender", () => {
  async function withTom() {
    const t = setup();
    await t.withIdentity(TOM).mutation(api.users.store);
    const [tom] = await allUsers(t);
    return { t, args: { userId: tom._id, isTrustedLender: true } };
  }

  it("works for an admin", async () => {
    const { t, args } = await withTom();
    await t.withIdentity(SARA).mutation(api.users.store);
    await t.mutation(internal.users.makeAdmin, { email: SARA.email });
    await t.withIdentity(SARA).mutation(api.admin.setTrustedLender, args);
    expect(await t.withIdentity(TOM).query(api.users.me)).toMatchObject({ isTrustedLender: true });
  });

  it.each([
    ["a visitor", null, "UNAUTHENTICATED"],
    ["someone signed in but not saved yet", SARA, "NO_ACCOUNT"],
    ["an ordinary user marking themselves", TOM, "FORBIDDEN"],
  ])("refuses %s", async (_name, identity, code) => {
    const { t, args } = await withTom();
    const caller = identity ? t.withIdentity(identity) : t;
    await expect(caller.mutation(api.admin.setTrustedLender, args)).rejects.toEqual(
      errorCode(code),
    );
    expect(await t.withIdentity(TOM).query(api.users.me)).toMatchObject({ isTrustedLender: false });
  });
});

describe("listUsers", () => {
  it("is for admins only, because it includes emails", async () => {
    const t = setup();
    await t.withIdentity(SARA).mutation(api.users.store);
    await t.withIdentity(TOM).mutation(api.users.store);
    await t.mutation(internal.users.makeAdmin, { email: SARA.email });
    const args = { paginationOpts: { numItems: 10, cursor: null } };

    const { page } = await t.withIdentity(SARA).query(api.admin.listUsers, args);
    expect(page.map((user) => user.email).sort()).toEqual([SARA.email, TOM.email]);
    await expect(t.withIdentity(TOM).query(api.admin.listUsers, args)).rejects.toEqual(
      errorCode("FORBIDDEN"),
    );
    await expect(t.query(api.admin.listUsers, args)).rejects.toEqual(
      errorCode("UNAUTHENTICATED"),
    );
  });
});
