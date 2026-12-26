import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, internalRoles, requireRole } from "../auth/accessRights";
import type { MutationCtx } from "../functions";
import { withDeleted } from "./database";
import type { DeletionKind, GuardedTable } from "./tables";

type Deletion = Doc<"deletions">;

type KindRules = {
	requireRightToUndo: (ctx: MutationCtx, deletion: Deletion) => Promise<unknown>;
	requireRestorable?: (ctx: MutationCtx, deletion: Deletion) => Promise<void>;
	afterRestore?: (ctx: MutationCtx, deletion: Deletion) => Promise<void>;
	consequences?: (ctx: MutationCtx, deletion: Deletion) => Promise<void>;
	restoredFields?: Record<string, undefined>;
};

async function deletedRows<Table extends GuardedTable>(
	ctx: MutationCtx,
	deletion: Deletion,
	table: Table,
): Promise<Doc<Table>[]> {
	const ids = deletion.rows.filter((row) => row.table === table).map((row) => row.id as Id<Table>);
	const rows = await Promise.all(ids.map((id) => withDeleted(ctx).get(id)));
	return rows.filter((row) => row !== null);
}

async function requireOneMainSponsor(ctx: MutationCtx, deletion: Deletion) {
	const [company] = await deletedRows(ctx, deletion, "companies");
	if (!company?.mainSponsor) return;
	const mainSponsor = await ctx.db
		.query("companies")
		.filter((q) => q.eq(q.field("mainSponsor"), true))
		.first();
	if (mainSponsor) {
		throw new ConvexError(
			`${mainSponsor.name} er blitt hovedsponsor i mellomtiden, så ${company.name} kan ikke gjenopprettes.`,
		);
	}
}

async function requireListingCompany(ctx: MutationCtx, deletion: Deletion) {
	const [listing] = await deletedRows(ctx, deletion, "jobListings");
	if (listing && !(await ctx.db.get(listing.company))) {
		throw new ConvexError("Bedriften til stillingsannonsen er slettet. Gjenopprett den først.");
	}
}

export const DELETION_RULES: Record<DeletionKind, KindRules> = {
	company: {
		requireRightToUndo: (ctx) => requireRole(ctx, adminRoles),
		requireRestorable: requireOneMainSponsor,
	},
	jobListing: {
		requireRightToUndo: (ctx) => requireRole(ctx, internalRoles),
		requireRestorable: requireListingCompany,
	},
};
