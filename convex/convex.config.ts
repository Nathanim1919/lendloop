import { defineApp } from "convex/server";
import { v } from "convex/values";

// Declared so a deploy fails early if the variable is missing.
const app = defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    /** For example "America/New_York", which is also the default. */
    NEIGHBORHOOD_TIMEZONE: v.optional(v.string()),
    /** Where the website lives, for links in emails. */
    APP_URL: v.optional(v.string()),
  },
});

export default app;
