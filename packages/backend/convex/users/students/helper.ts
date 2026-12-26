import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";

export async function studentForUser(ctx: QueryCtx, userId: Id<"users">) {
	return await ctx.db
		.query("students")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}
