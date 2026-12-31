import { DAY_MS, MINUTE_MS } from "@workspace/shared/time";
import { ConvexError, type ObjectType, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../functions";
import { progressFields, savedAnswerFields } from "./schema";

const MAX_ANSWER_MS = 8 * MINUTE_MS;
const MAX_ERASED_PROGRESS = 5000;
const ABANDONED = "Svaret ble avbrutt. Prøv igjen.";

const progressKey = { userId: v.id("users"), questionId: v.string() };
type ProgressKey = ObjectType<typeof progressKey>;

export const getProgress = (ctx: QueryCtx, { userId, questionId }: ProgressKey) =>
	ctx.db
		.query("assistantProgress")
		.withIndex("by_userId_and_questionId", (q) =>
			q.eq("userId", userId).eq("questionId", questionId),
		)
		.unique();

export const STOPPED = "Svaret er stoppet.";

const isRunning = ({ stopped, error, turnId }: Doc<"assistantProgress">) =>
	!stopped && !error && !turnId;

export const start = internalMutation({
	args: progressKey,
	returns: v.boolean(),
	handler: async (ctx, question) => {
		if (await getProgress(ctx, question)) return false;
		await ctx.db.insert("assistantProgress", question);
		return true;
	},
});

export const findOutcome = internalQuery({
	args: progressKey,
	returns: v.union(v.null(), v.object(savedAnswerFields)),
	handler: async (ctx, question) => {
		const row = await getProgress(ctx, question);
		if (row?.stopped) throw new ConvexError(STOPPED);
		if (row?.error) throw new ConvexError(row.error);
		const turn = row?.turnId && (await ctx.db.get(row.turnId));
		if (turn) return { conversationId: turn.conversationId, turnId: turn._id, answer: turn.answer };
		if (!row || row.turnId || row._creationTime < Date.now() - MAX_ANSWER_MS)
			throw new ConvexError(ABANDONED);
		return null;
	},
});

export const isStopped = internalQuery({
	args: progressKey,
	returns: v.boolean(),
	handler: async (ctx, question) => (await getProgress(ctx, question))?.stopped === true,
});

export const current = query({
	args: { questionId: v.string() },
	returns: v.union(v.null(), v.object(progressFields)),
	handler: async (ctx, { questionId }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const row = await getProgress(ctx, { userId, questionId });
		return row && isRunning(row) ? { draft: row.draft } : null;
	},
});

export const report = internalMutation({
	args: { ...progressKey, ...progressFields },
	returns: v.null(),
	handler: async (ctx, { draft, ...question }) => {
		const row = await getProgress(ctx, question);
		if (row && isRunning(row)) await ctx.db.patch(row._id, { draft });
		return null;
	},
});

export const stop = mutation({
	args: { questionId: v.string() },
	returns: v.null(),
	handler: async (ctx, { questionId }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const row = await getProgress(ctx, { userId, questionId });
		const stopped = { userId, questionId, stopped: true };
		if (row && isRunning(row)) await ctx.db.replace(row._id, stopped);
		if (!row) await ctx.db.insert("assistantProgress", stopped);
		return null;
	},
});

export const fail = internalMutation({
	args: { ...progressKey, error: v.string() },
	returns: v.null(),
	handler: async (ctx, { error, ...question }) => {
		const row = await getProgress(ctx, question);
		if (row && isRunning(row)) await ctx.db.replace(row._id, { ...question, error });
		return null;
	},
});

export async function removeStaleProgress(ctx: MutationCtx) {
	const rows = await ctx.db
		.query("assistantProgress")
		.withIndex("by_creation_time", (q) => q.lt("_creationTime", Date.now() - DAY_MS))
		.take(MAX_ERASED_PROGRESS);
	for (const { _id } of rows) await ctx.db.delete(_id);
}
