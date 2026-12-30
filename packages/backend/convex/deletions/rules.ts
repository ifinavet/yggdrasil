import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../functions";
import { withDeleted } from "./database";
import type { GuardedTable } from "./tables";

export type Deletion = Doc<"deletions">;

type RestoreRule = (ctx: MutationCtx, deletion: Deletion) => Promise<void>;

type LateRestoreRules =
	| { consequences?: RestoreRule; requireRestorableLate?: never }
	| { consequences?: never; requireRestorableLate: RestoreRule };

export type KindRules = LateRestoreRules & {
	requireRightToUndo: (ctx: MutationCtx, deletion: Deletion) => Promise<unknown>;
	requireRestorable?: RestoreRule;
	afterRestore?: RestoreRule;
	restoredFields?: Record<string, undefined>;
	erasedFields?: Record<string, undefined>;
	restorableWithout?: readonly GuardedTable[];
};

export const ERASED_MESSAGE = "Dataene er slettet for godt og kan ikke gjenopprettes.";

export async function loadDeletedRows<Table extends GuardedTable>(
	ctx: QueryCtx,
	deletion: Deletion,
	table: Table,
): Promise<Doc<Table>[]> {
	const ids = deletion.rows.filter((row) => row.table === table).map((row) => row.id as Id<Table>);
	const rows = await Promise.all(ids.map((id) => withDeleted(ctx).get(id)));
	return rows.filter((row) => row !== null);
}

export async function requireDeletedRow<Table extends GuardedTable>(
	ctx: MutationCtx,
	deletion: Deletion,
	table: Table,
): Promise<Doc<Table>> {
	const [row] = await loadDeletedRows(ctx, deletion, table);
	if (!row) throw new ConvexError(ERASED_MESSAGE);
	return row;
}
