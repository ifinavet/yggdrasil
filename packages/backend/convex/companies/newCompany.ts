import type { NewCompany } from "@workspace/shared/job-listing-orders";
import type { Infer } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../functions";
import { sanitizeRichText } from "../jobListingOrders/sanitize";
import { linkApplications } from "./applications";
import { findCompanyByOrgNumber, requireLogo } from "./helper";
import type { companyProfile, newCompany } from "./schema";

export async function requireCompanyProfile(
	ctx: MutationCtx,
	{ displayName, description, logo }: NewCompany,
): Promise<Infer<typeof companyProfile>> {
	return {
		displayName,
		description: sanitizeRichText(description),
		logo: await requireLogo(ctx, logo),
	};
}

export async function registerCompany(
	ctx: MutationCtx,
	draft: Infer<typeof newCompany>,
): Promise<Id<"companies">> {
	const orgNumber = Number(draft.orgNumber);
	const registered = await findCompanyByOrgNumber(ctx, orgNumber);
	if (registered) return registered._id;
	const companyId = await insertCompany(ctx, draft);
	await linkApplications(ctx, { _id: companyId, orgNumber });
	return companyId;
}

export async function insertCompany(
	ctx: MutationCtx,
	draft: Infer<typeof newCompany>,
	importKey?: string,
): Promise<Id<"companies">> {
	const logo = await ctx.db.insert("companyLogos", {
		name: `${draft.displayName} logo`,
		image: draft.logo,
	});
	return await ctx.db.insert("companies", {
		orgNumber: Number(draft.orgNumber),
		name: draft.displayName,
		registryName: draft.registryName,
		description: draft.description,
		mainSponsor: false,
		logo,
		importKey,
	});
}
