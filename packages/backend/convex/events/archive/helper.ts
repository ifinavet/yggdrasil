import type { Doc } from "../../_generated/dataModel";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { withDeleted } from "../../deletions/database";
import { internalQuery, type MutationCtx, type QueryCtx, query } from "../../functions";

export const MAX_IMPORTED = 2000;
const LISTING_COMPANY_PREFIX = "annonse-";

export type ArchiveKind = "events" | "listings";

export const isArchivedEvent = (event: Pick<Doc<"events">, "importedTurnout">) =>
	event.importedTurnout !== undefined;

export const isArchivedListing = (listing: Pick<Doc<"jobListings">, "importKey">) =>
	listing.importKey !== undefined;

export const buildCompanyKey = (kind: ArchiveKind, orgNumber: number) =>
	`${kind === "listings" ? LISTING_COMPANY_PREFIX : ""}${orgNumber}`;

export const queryArchivedCompanies = (ctx: QueryCtx | MutationCtx, kind: ArchiveKind) =>
	withDeleted(ctx)
		.query("companies")
		.withIndex("by_importKey", (q) =>
			kind === "listings"
				? q.gte("importKey", LISTING_COMPANY_PREFIX)
				: q.gt("importKey", "").lt("importKey", LISTING_COMPANY_PREFIX),
		);

export const countCompanies = async (ctx: QueryCtx, kind: ArchiveKind) =>
	(await queryArchivedCompanies(ctx, kind).take(MAX_IMPORTED)).length;

export const countImported = async (
	ctx: QueryCtx,
	table: "events" | "feedbackCampaigns" | "jobListings",
) =>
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
			countCompanies(ctx, "events"),
			countImported(ctx, "feedbackCampaigns"),
		]);
		return { events, companies, feedback };
	},
});
