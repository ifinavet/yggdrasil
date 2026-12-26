import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";

export async function internalForUser(ctx: QueryCtx, userId: Id<"users">) {
	return await ctx.db
		.query("internals")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}
