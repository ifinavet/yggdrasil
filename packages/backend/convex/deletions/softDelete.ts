import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../functions";
import { getUnfilteredWriter } from "./database";
import type { detachedApplication } from "./schema";
import type { DeletionKind, GuardedTable, SoftDeletedTable } from "./tables";

const MAX_DELETED_ROWS = 2000;

export const deletionReceipt = v.object({
	deletionId: v.id("deletions"),
	undoUntil: v.number(),
});

export type DeletionReceipt = { deletionId: Id<"deletions">; undoUntil: number };

type Row<Table extends GuardedTable> = { [T in Table]: Pick<Doc<T>, "_id"> }[Table];

type Deletion<Table extends GuardedTable> = {
	kind: DeletionKind;
	actor: Id<"users">;
	rows: Partial<{ [T in Table]: readonly Row<T>[] }>;
	detachedApplication?: Infer<typeof detachedApplication>;
};

export async function scheduleConsequences(
	ctx: MutationCtx,
	deletionId: Id<"deletions">,
	undoUntil: number,
) {
	const consequencesJob = await ctx.scheduler.runAt(
		undoUntil,
		internal.deletions.mutations.runConsequences,
		{ deletionId },
	);
	await ctx.db.patch(deletionId, { consequencesJob });
}

export async function recordDeletion(
	ctx: MutationCtx,
	{ rows, ...deletion }: Deletion<GuardedTable>,
	deletedAt = Date.now(),
): Promise<DeletionReceipt> {
	const undoUntil = deletedAt + UNDO_WINDOW_MS;
	const deletionId = await ctx.db.insert("deletions", {
		...deletion,
		deletedAt,
		undoUntil,
		rows: (Object.keys(rows) as GuardedTable[]).flatMap((table) =>
			(rows[table] ?? []).map((row) => ({ table, id: row._id })),
		),
	});
	await scheduleConsequences(ctx, deletionId, undoUntil);
	return { deletionId, undoUntil };
}

export async function softDelete(
	ctx: MutationCtx,
	deletion: Deletion<SoftDeletedTable>,
): Promise<DeletionReceipt> {
	const ids = Object.values(deletion.rows).flatMap((rows) => rows.map((row) => row._id));
	if (ids.length > MAX_DELETED_ROWS) {
		throw new ConvexError("Dette er for stort til å slettes herfra.");
	}
	const deletedAt = Date.now();
	const db = getUnfilteredWriter(ctx);
	await Promise.all(ids.map((id) => db.patch(id, { deletedAt })));
	return await recordDeletion(ctx, deletion, deletedAt);
}
