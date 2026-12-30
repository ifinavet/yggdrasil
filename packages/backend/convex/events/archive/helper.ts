import type { Doc } from "../../_generated/dataModel";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { withDeleted } from "../../deletions/database";
import { internalQuery, type QueryCtx, query } from "../../functions";

const MAX_IMPORTED = 2000;
const BATCH_SIZE = 10;

export function splitBatches<T>(items: readonly T[]) {
	return Array.from({ length: Math.ceil(items.length / BATCH_SIZE) }, (_, index) =>
		items.slice(index * BATCH_SIZE, (index + 1) * BATCH_SIZE),
	);
}

export const isArchivedEvent = (event: Pick<Doc<"events">, "importedTurnout">) =>
	event.importedTurnout !== undefined;

export const listImportedEvents = (ctx: QueryCtx) =>
	withDeleted(ctx)
		.query("events")
		.withIndex("by_importKey", (q) => q.gt("importKey", ""))
		.take(MAX_IMPORTED);

const countImported = async (ctx: QueryCtx, table: "events" | "companies" | "feedbackCampaigns") =>
	(
		await withDeleted(ctx)
			.query(table)
			.withIndex("by_importKey", (q) => q.gt("importKey", ""))
			.take(MAX_IMPORTED)
	).length;

export const requireAdmin = internalQuery({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
	},
});

export const getStatus = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		const [events, companies, feedback] = await Promise.all([
			countImported(ctx, "events"),
			countImported(ctx, "companies"),
			countImported(ctx, "feedbackCampaigns"),
		]);
		return { events, companies, feedback };
	},
});
