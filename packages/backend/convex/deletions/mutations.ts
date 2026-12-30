import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, mutation } from "../functions";
import { getUnfilteredWriter } from "./database";
import { DELETION_RULES } from "./registry";
import { ERASED_MESSAGE } from "./rules";
import { scheduleConsequences } from "./softDelete";

function loadStoredRows(ctx: MutationCtx, deletion: Doc<"deletions">) {
	const db = getUnfilteredWriter(ctx);
	return Promise.all(
		deletion.rows.map(({ table, id }) => {
			const rowId = db.normalizeId(table, id);
			return rowId && db.get(rowId);
		}),
	);
}

async function restoreDeletion(ctx: MutationCtx, deletion: Doc<"deletions">): Promise<void> {
	const rules = DELETION_RULES[deletion.kind];
	const db = getUnfilteredWriter(ctx);
	const rows = await loadStoredRows(ctx, deletion);
	const purgedRows = deletion.rows.filter((_, index) => rows[index] === null);
	if (purgedRows.some(({ table }) => !rules.restorableWithout?.includes(table))) {
		throw new ConvexError(ERASED_MESSAGE);
	}
	await rules.requireRestorable?.(ctx, deletion);
	if (Date.now() >= deletion.undoUntil) await rules.requireRestorableLate?.(ctx, deletion);

	const restoredFields = rules.restoredFields ?? { deletedAt: undefined };
	await Promise.all(rows.map((row) => row && db.patch(row._id, restoredFields)));
	await ctx.db.patch(deletion._id, { undoneAt: Date.now() });
	if (deletion.consequencesJob) await ctx.scheduler.cancel(deletion.consequencesJob);
	await rules.afterRestore?.(ctx, deletion);
}

async function eraseFields(
	ctx: MutationCtx,
	deletion: Doc<"deletions">,
	fields: Record<string, undefined>,
) {
	const db = getUnfilteredWriter(ctx);
	const rows = await loadStoredRows(ctx, deletion);
	await Promise.all(rows.map((row) => row && db.patch(row._id, fields)));
}

async function requireDeletion(ctx: MutationCtx, deletionId: Id<"deletions">) {
	const deletion = await ctx.db.get(deletionId);
	if (!deletion) throw new ConvexError("Fant ikke slettingen.");
	await DELETION_RULES[deletion.kind].requireRightToUndo(ctx, deletion);
	return deletion;
}

export const undo = mutation({
	args: { deletionId: v.id("deletions") },
	returns: v.null(),
	handler: async (ctx, { deletionId }) => {
		const deletion = await requireDeletion(ctx, deletionId);
		if (deletion.undoneAt !== undefined) return null;
		if (Date.now() >= deletion.undoUntil) {
			throw new ConvexError("Det er for sent å angre.");
		}
		await restoreDeletion(ctx, deletion);
		return null;
	},
});

export const timeLeftToUndo = mutation({
	args: { deletionId: v.id("deletions") },
	returns: v.number(),
	handler: async (ctx, { deletionId }) => {
		const { undoUntil } = await requireDeletion(ctx, deletionId);
		return Math.max(0, undoUntil - Date.now());
	},
});

export const restoreExpiredDeletion = mutation({
	args: { deletionId: v.id("deletions") },
	returns: v.null(),
	handler: async (ctx, { deletionId }) => {
		const deletion = await requireDeletion(ctx, deletionId);
		if (!DELETION_RULES[deletion.kind].requireRestorableLate) {
			throw new ConvexError("Dette kan bare angres de første sekundene etter slettingen.");
		}
		if (deletion.undoneAt === undefined) await restoreDeletion(ctx, deletion);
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
		if (!deletion || deletion.undoneAt !== undefined) return;
		if (Date.now() < deletion.undoUntil) {
			await scheduleConsequences(ctx, deletionId, deletion.undoUntil);
			return;
		}
		const { consequences, erasedFields } = DELETION_RULES[deletion.kind];
		await consequences?.(ctx, deletion);
		if (erasedFields) await eraseFields(ctx, deletion, erasedFields);
	},
});

export { restoreExpiredDeletion as restoreLate };
