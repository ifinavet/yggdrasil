import { DAY_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { internalMutation, type MutationCtx, type QueryCtx, query } from "../functions";
import { progressFields } from "./schema";

const question = { userId: v.id("users"), questionId: v.string(), startedAt: v.number() };

const progressOf = (ctx: QueryCtx, userId: Id<"users">) =>
	ctx.db
		.query("assistantProgress")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.unique();

export const current = query({
	args: { questionId: v.string() },
	returns: v.union(v.null(), v.object(progressFields)),
	handler: async (ctx, { questionId }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const row = await progressOf(ctx, userId);
		if (row?.questionId !== questionId) return null;
		return { step: row.step, title: row.title, draft: row.draft };
	},
});

export const report = internalMutation({
	args: { ...question, ...progressFields },
	returns: v.null(),
	handler: async (ctx, progress) => {
		const row = await progressOf(ctx, progress.userId);
		if (row && row.startedAt > progress.startedAt) return null;
		if (row) await ctx.db.replace(row._id, progress);
		else await ctx.db.insert("assistantProgress", progress);
		return null;
	},
});

export const finish = internalMutation({
	args: question,
	returns: v.null(),
	handler: async (ctx, { userId, questionId }) => {
		const row = await progressOf(ctx, userId);
		if (row?.questionId === questionId) await ctx.db.delete(row._id);
		return null;
	},
});

export async function removeStaleProgress(ctx: MutationCtx) {
	const rows = await ctx.db.query("assistantProgress").collect();
	for (const { _id, startedAt } of rows)
		if (startedAt < Date.now() - DAY_MS) await ctx.db.delete(_id);
}
