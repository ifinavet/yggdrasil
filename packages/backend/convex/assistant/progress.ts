import { DAY_MS } from "@workspace/shared/time";
import { type ObjectType, v } from "convex/values";
import { internalRoles, requireRole } from "../auth/accessRights";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../functions";
import { progressFields } from "./schema";

const asked = { userId: v.id("users"), questionId: v.string() };
type Asked = ObjectType<typeof asked>;

const getProgress = (ctx: QueryCtx, { userId, questionId }: Asked) =>
	ctx.db
		.query("assistantProgress")
		.withIndex("by_userId_and_questionId", (q) =>
			q.eq("userId", userId).eq("questionId", questionId),
		)
		.unique();

export const STOPPED = "Svaret er stoppet.";

export const wasStopped = async (ctx: QueryCtx, question: Asked) =>
	(await getProgress(ctx, question))?.stopped === true;

export const isStopped = internalQuery({
	args: asked,
	returns: v.boolean(),
	handler: wasStopped,
});

export const current = query({
	args: { questionId: v.string() },
	returns: v.union(v.null(), v.object(progressFields)),
	handler: async (ctx, { questionId }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const row = await getProgress(ctx, { userId, questionId });
		return row && { step: row.step, title: row.title, draft: row.draft };
	},
});

export const report = internalMutation({
	args: { ...asked, ...progressFields },
	returns: v.null(),
	handler: async (ctx, progress) => {
		const row = await getProgress(ctx, progress);
		if (!row) await ctx.db.insert("assistantProgress", progress);
		else if (!row.stopped) await ctx.db.replace(row._id, progress);
		return null;
	},
});

export const stop = mutation({
	args: { questionId: v.string() },
	returns: v.null(),
	handler: async (ctx, { questionId }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const row = await getProgress(ctx, { userId, questionId });
		const stopped = { userId, questionId, step: "deciding" as const, stopped: true };
		if (row) await ctx.db.replace(row._id, stopped);
		else await ctx.db.insert("assistantProgress", stopped);
		return null;
	},
});

export const finish = internalMutation({
	args: asked,
	returns: v.null(),
	handler: async (ctx, question) => {
		const row = await getProgress(ctx, question);
		if (row) await ctx.db.delete(row._id);
		return null;
	},
});

export async function removeStaleProgress(ctx: MutationCtx) {
	const rows = await ctx.db.query("assistantProgress").collect();
	for (const { _id, _creationTime } of rows)
		if (_creationTime < Date.now() - DAY_MS) await ctx.db.delete(_id);
}
