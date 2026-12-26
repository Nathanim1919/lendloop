import { v } from "convex/values";
import { literals } from "convex-helpers/validators";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { appError } from "./functions";
import {
  DESCRIPTION_MAX,
  NAME_MAX,
  NAME_MIN,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
} from "./toolOptions";

export const categoryValidator = literals(...TOOL_CATEGORIES);
export const conditionValidator = literals(...TOOL_CONDITIONS);

/** The fields a lender may set. Owner and removal are never accepted as input. */
export const toolInput = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

/** Trims the text fields and checks their length. */
export function cleanToolText(input: { name: string; description: string }) {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    throw appError("INVALID", `The name must be ${NAME_MIN} to ${NAME_MAX} characters.`);
  }
  if (description.length > DESCRIPTION_MAX) {
    throw appError("INVALID", `The description can be up to ${DESCRIPTION_MAX} characters.`);
  }
  return { name, description };
}

/** A listing that exists and has not been removed. */
export async function requireActiveTool(ctx: QueryCtx, toolId: Id<"tools">) {
  const tool = await ctx.db.get("tools", toolId);
  if (!tool || tool.removedAt !== undefined) {
    throw appError("NOT_FOUND", "This tool is no longer listed.");
  }
  return tool;
}

/** An active listing that belongs to this user. Admins get no exception. */
export async function requireToolOwner(
  ctx: QueryCtx,
  user: Doc<"users">,
  toolId: Id<"tools">,
) {
  const tool = await requireActiveTool(ctx, toolId);
  if (tool.ownerId !== user._id) {
    throw appError("FORBIDDEN", "Only the owner can do this.");
  }
  return tool;
}
