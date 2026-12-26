import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, mutation } from "../functions";
import { unfilteredWriter } from "./database";
import { DELETION_RULES } from "./registry";
import { ERASED } from "./rules";
import { scheduleConsequences } from "./softDelete";

async function restoreDeletion(ctx: MutationCtx, deletion: Doc<"deletions">): Promise<void> {
	const rules = DELETION_RULES[deletion.kind];
	const db = unfilteredWriter(ctx);
	const ids = deletion.rows.map(({ table, id }) => db.normalizeId(table, id));
	const rows = await Promise.all(ids.map((id) => id && db.get(id)));
	const erased = deletion.rows.filter((_, index) => rows[index] === null);
	if (erased.some(({ table }) => !rules.restorableWithout?.includes(table))) {
		throw new ConvexError(ERASED);
	}
	await rules.requireRestorable?.(ctx, deletion);

	const restoredFields = rules.restoredFields ?? { deletedAt: undefined };
	await Promise.all(rows.map((row) => row && db.patch(row._id, restoredFields)));
	await ctx.db.patch(deletion._id, { undoneAt: Date.now() });
	if (deletion.consequencesJob) await ctx.scheduler.cancel(deletion.consequencesJob);
	await rules.afterRestore?.(ctx, deletion);
}

export const undo = mutation({
	args: { deletionId: v.id("deletions") },
	returns: v.null(),
	handler: async (ctx, { deletionId }) => {
		const deletion = await ctx.db.get(deletionId);
		if (!deletion) throw new ConvexError("Fant ikke slettingen.");
		await DELETION_RULES[deletion.kind].requireRightToUndo(ctx, deletion);
		if (deletion.undoneAt !== undefined) return null;
		if (Date.now() >= deletion.undoUntil) {
			throw new ConvexError("Det er for sent å angre.");
		}
		await restoreDeletion(ctx, deletion);
		return null;
	},
});

export const restore = internalMutation({
	args: { deletionId: v.id("deletions") },
	returns: v.null(),
	handler: async (ctx, { deletionId }) => {
		const deletion = await ctx.db.get(deletionId);
		if (deletion && deletion.undoneAt === undefined) await restoreDeletion(ctx, deletion);
		return null;
	},
});

export const runConsequences = internalMutation({
	args: { deletionId: v.id("deletions") },
	returns: v.null(),
	handler: async (ctx, { deletionId }) => {
		const deletion = await ctx.db.get(deletionId);
		if (!deletion || deletion.undoneAt !== undefined) return null;
		if (Date.now() < deletion.undoUntil) {
			await scheduleConsequences(ctx, deletionId, deletion.undoUntil);
			return null;
		}
		await DELETION_RULES[deletion.kind].consequences?.(ctx, deletion);
		return null;
	},
});
