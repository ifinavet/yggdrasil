import type { CompanyChanges } from "@workspace/shared/job-listing-orders";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../functions";
import { sanitizeRichText } from "../jobListingOrders/sanitize";
import { requireLogo } from "./helper";
import type { companyChanges } from "./schema";

type CompanyChangesDoc = Infer<typeof companyChanges>;

type RequestSource =
	{ orderId: Id<"jobListingOrders"> } | { applicationId: Id<"companyApplications"> };

export async function sanitizeCompanyChanges(
	ctx: MutationCtx,
	requested: CompanyChanges | undefined,
): Promise<CompanyChangesDoc | undefined> {
	const changes: CompanyChangesDoc = {
		displayName: requested?.displayName,
		description:
			requested?.description === undefined ? undefined : sanitizeRichText(requested.description),
		logo: requested?.logo === undefined ? undefined : await requireLogo(ctx, requested.logo),
	};
	const hasChanges = Object.values(changes).some((value) => value !== undefined);
	return hasChanges ? changes : undefined;
}

export async function openUpdateRequest(
	ctx: MutationCtx,
	source: RequestSource,
	companyId: Id<"companies">,
	changes: CompanyChangesDoc,
) {
	const company = await ctx.db.get(companyId);
	if (!company) return;
	const logo = await ctx.db.get(company.logo);
	await ctx.db.insert("companyUpdateRequests", {
		companyId,
		...source,
		changes,
		previous: {
			displayName: changes.displayName === undefined ? undefined : company.name,
			description: changes.description === undefined ? undefined : company.description,
			logo: changes.logo === undefined ? undefined : logo?.image,
		},
		status: "pending",
	});
}

const changesView = v.object({
	displayName: v.optional(v.string()),
	description: v.optional(v.string()),
	logoUrl: v.optional(v.union(v.string(), v.null())),
});

export const updateRequestView = v.object({
	_id: v.id("companyUpdateRequests"),
	status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected")),
	changes: changesView,
	previous: changesView,
});

async function viewChanges(
	ctx: QueryCtx,
	{ displayName, description, logo }: CompanyChangesDoc,
): Promise<Infer<typeof changesView>> {
	return {
		displayName,
		description,
		logoUrl: logo ? await ctx.storage.getUrl(logo) : undefined,
	};
}

export async function viewUpdateRequest(
	ctx: QueryCtx,
	request: Doc<"companyUpdateRequests"> | null,
): Promise<Infer<typeof updateRequestView> | null> {
	if (!request) return null;
	return {
		_id: request._id,
		status: request.status,
		changes: await viewChanges(ctx, request.changes),
		previous: await viewChanges(ctx, request.previous),
	};
}
