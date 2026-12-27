import type { Id } from "../../_generated/dataModel";
import { linkedUserId } from "../../auth/accessRights";
import type { QueryCtx } from "../../functions";

export async function internalForUser(ctx: QueryCtx, userId: Id<"users">) {
	return await ctx.db
		.query("internals")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}

export async function internalForCaller(ctx: QueryCtx, userId: Id<"users">) {
	return await internalForUser(ctx, (await linkedUserId(ctx, userId)) ?? userId);
}
