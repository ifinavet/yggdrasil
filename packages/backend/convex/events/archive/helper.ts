import type { Doc } from "../../_generated/dataModel";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { withDeleted } from "../../deletions/database";
import { internalQuery, type QueryCtx, query } from "../../functions";

const MAX_IMPORTED = 2000;

export const isArchivedEvent = (event: Pick<Doc<"events">, "importedTurnout">) =>
	event.importedTurnout !== undefined;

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
