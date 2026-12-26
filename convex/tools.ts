import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { appError, publicQuery, userMutation, userQuery } from "./lib/functions";
import {
  categoryValidator,
  cleanToolText,
  conditionValidator,
  requireActiveTool,
  requireToolOwner,
  toolInput,
} from "./lib/tools";
import { MAX_LISTINGS_PER_USER } from "./lib/toolOptions";

const PUBLIC_LIST_SIZE = 50;

/** What signed-in neighbors see. The owner's email is never included. */
const listing = v.object({
  _id: v.id("tools"),
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
  isMine: v.boolean(),
  owner: v.object({ name: v.string(), isTrustedLender: v.boolean() }),
});

async function toListing(ctx: QueryCtx, viewer: Doc<"users">, tool: Doc<"tools">) {
  const owner = await ctx.db.get("users", tool.ownerId);
  return {
    _id: tool._id,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    isMine: tool.ownerId === viewer._id,
    owner: {
      name: owner?.name ?? "Former neighbor",
      isTrustedLender: owner?.isTrustedLender ?? false,
    },
  };
}

/**
 * The newest listings, for visitors: name and category only. Convex checks the
 * return value, so an extra field is an error instead of a leak.
 */
export const listPublic = publicQuery({
  args: {},
  returns: v.array(v.object({ name: v.string(), category: categoryValidator })),
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_removedAt", (q) => q.eq("removedAt", undefined))
      .order("desc")
      .take(PUBLIC_LIST_SIZE);
    return tools.map(({ name, category }) => ({ name, category }));
  },
});

/** All active listings, newest first, optionally in one category. */
export const list = userQuery({
  args: {
    paginationOpts: paginationOptsValidator,
    category: v.optional(categoryValidator),
  },
  returns: paginationResultValidator(listing),
  handler: async (ctx, { paginationOpts, category }) => {
    const tools = ctx.db.query("tools");
    const active = category
      ? tools.withIndex("by_removedAt_and_category", (q) =>
          q.eq("removedAt", undefined).eq("category", category),
        )
      : tools.withIndex("by_removedAt", (q) => q.eq("removedAt", undefined));
    const result = await active.order("desc").paginate(paginationOpts);
    return {
      ...result,
      page: await Promise.all(result.page.map((tool) => toListing(ctx, ctx.user, tool))),
    };
  },
});

/** One listing. Takes a string because it comes from the page address. */
export const get = userQuery({
  args: { toolId: v.string() },
  returns: v.union(v.null(), listing),
  handler: async (ctx, args) => {
    const toolId = ctx.db.normalizeId("tools", args.toolId);
    const tool = toolId && (await ctx.db.get("tools", toolId));
    if (!tool || tool.removedAt !== undefined) return null;
    return await toListing(ctx, ctx.user, tool);
  },
});

/** The caller's own active listings. */
export const listMine = userQuery({
  args: {},
  returns: v.array(listing),
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_ownerId_and_removedAt", (q) =>
        q.eq("ownerId", ctx.user._id).eq("removedAt", undefined),
      )
      .order("desc")
      .take(MAX_LISTINGS_PER_USER);
    return await Promise.all(tools.map((tool) => toListing(ctx, ctx.user, tool)));
  },
});

export const create = userMutation({
  args: toolInput,
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const text = cleanToolText(args);
    const active = await ctx.db
      .query("tools")
      .withIndex("by_ownerId_and_removedAt", (q) =>
        q.eq("ownerId", ctx.user._id).eq("removedAt", undefined),
      )
      .take(MAX_LISTINGS_PER_USER);
    if (active.length >= MAX_LISTINGS_PER_USER) {
      throw appError("LIMIT", `You can list up to ${MAX_LISTINGS_PER_USER} tools.`);
    }
    return await ctx.db.insert("tools", {
      ...text,
      category: args.category,
      condition: args.condition,
      ownerId: ctx.user._id,
    });
  },
});

/** Owner only. An admin can remove a listing but not rewrite it. */
export const update = userMutation({
  args: { toolId: v.id("tools"), ...toolInput },
  returns: v.null(),
  handler: async (ctx, { toolId, ...input }) => {
    await requireToolOwner(ctx, ctx.user, toolId);
    await ctx.db.patch("tools", toolId, {
      ...cleanToolText(input),
      category: input.category,
      condition: input.condition,
    });
    return null;
  },
});

/** Owner or admin. The record is kept so loan history still makes sense. */
export const remove = userMutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    if (ctx.user.role === "admin") await requireActiveTool(ctx, toolId);
    else await requireToolOwner(ctx, ctx.user, toolId);
    await ctx.db.patch("tools", toolId, {
      removedAt: Date.now(),
      removedBy: ctx.user._id,
    });
    return null;
  },
});
