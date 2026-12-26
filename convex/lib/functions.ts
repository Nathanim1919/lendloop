/**
 * The only file allowed to use Convex's raw `query` and `mutation`.
 * Everything else picks a wrapper, so who may call a function is always an
 * explicit choice. ESLint enforces this.
 */
import { ConvexError } from "convex/values";
import {
  customCtx,
  customMutation,
  customQuery,
} from "convex-helpers/server/customFunctions";
import type { Doc } from "../_generated/dataModel";
import { mutation, query, type QueryCtx } from "../_generated/server";

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "NO_ACCOUNT"
  | "NO_EMAIL"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID"
  | "LIMIT"
  | "CONFLICT"
  | "INVALID_STATE";

/** An error whose code is safe to show to the caller. */
export function appError(code: ErrorCode, message: string) {
  return new ConvexError({ code, message });
}

async function requireIdentity(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw appError("UNAUTHENTICATED", "Please sign in.");
  return identity;
}

/** The caller's user record, or null if signed out or not saved yet. */
export async function findCurrentUser(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
}

async function requireUser(ctx: QueryCtx) {
  await requireIdentity(ctx);
  const user = await findCurrentUser(ctx);
  if (!user) throw appError("NO_ACCOUNT", "Your account is not set up yet.");
  return user;
}

async function requireAdmin(ctx: QueryCtx) {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw appError("FORBIDDEN", "Admins only.");
  return user;
}

/** Anyone, including visitors. Return as little as possible. */
export const publicQuery = query;

/** Signed in with Clerk, but may not have a user record yet. */
export const identityMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ identity: await requireIdentity(ctx) })),
);

/** Signed-in users. Adds `ctx.user`. */
export const userQuery = customQuery(
  query,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);
export const userMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);

/** Admins only. Adds `ctx.user`. */
export const adminQuery = customQuery(
  query,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);
export const adminMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);
