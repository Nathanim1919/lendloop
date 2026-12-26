import { v } from "convex/values";
import { env } from "./_generated/server";
import { publicQuery } from "./lib/functions";
import { DEFAULT_TIMEZONE } from "./lib/loans";

/** The website asks for the timezone, so it is configured in one place only. */
export const timeZone = publicQuery({
  args: {},
  returns: v.string(),
  handler: async () => env.NEIGHBORHOOD_TIMEZONE ?? DEFAULT_TIMEZONE,
});
