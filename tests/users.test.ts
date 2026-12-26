// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";

const modules = import.meta.glob("../convex/**/*.*s");

describe("whoami", () => {
  it("returns null without a signed-in user", async () => {
    const t = convexTest({ modules });
    expect(await t.query(api.users.whoami)).toBeNull();
  });

  it("returns only the name and email of the signed-in user", async () => {
    const t = convexTest({ modules });
    const sara = t.withIdentity({ name: "Sara", email: "sara@example.com" });
    expect(await sara.query(api.users.whoami)).toEqual({
      name: "Sara",
      email: "sara@example.com",
    });
  });
});
