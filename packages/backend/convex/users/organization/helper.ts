import type { Id } from "../../_generated/dataModel";
import { findLinkedUserId } from "../../auth/accessRights";
import type { QueryCtx } from "../../functions";

export async function findInternalByUser(ctx: QueryCtx, userId: Id<"users">) {
	return await ctx.db
		.query("internals")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}

export async function findCallerInternal(ctx: QueryCtx, userId: Id<"users">) {
	return await findInternalByUser(ctx, (await findLinkedUserId(ctx, userId)) ?? userId);
}
