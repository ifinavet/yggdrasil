import type { Id } from "../_generated/dataModel";
import { withDeleted } from "../deletions/database";
import type { MutationCtx, QueryCtx } from "../functions";

export async function isLogoReferenced(ctx: QueryCtx, storageId: Id<"_storage">) {
	const references = await Promise.all([
		ctx.db
			.query("companyLogos")
			.withIndex("by_image", (q) => q.eq("image", storageId))
			.first(),
		ctx.db
			.query("jobListingOrders")
			.withIndex("by_newCompany_logo", (q) => q.eq("newCompany.logo", storageId))
			.first(),
		ctx.db
			.query("jobListingOrders")
			.withIndex("by_companyChanges_logo", (q) => q.eq("companyChanges.logo", storageId))
			.first(),
		withDeleted(ctx)
			.query("pendingCompanyApplications")
			.withIndex("by_form_newCompany_logo", (q) => q.eq("form.newCompany.logo", storageId))
			.first(),
		withDeleted(ctx)
			.query("pendingCompanyApplications")
			.withIndex("by_form_companyChanges_logo", (q) => q.eq("form.companyChanges.logo", storageId))
			.first(),
		withDeleted(ctx)
			.query("companyApplications")
			.withIndex("by_newCompany_logo", (q) => q.eq("newCompany.logo", storageId))
			.first(),
		ctx.db
			.query("companyUpdateRequests")
			.withIndex("by_changes_logo", (q) => q.eq("changes.logo", storageId))
			.first(),
	]);
	return references.some((reference) => reference !== null);
}

export async function deleteUnreferencedLogo(
	ctx: MutationCtx,
	storageId: Id<"_storage"> | undefined,
) {
	if (storageId && !(await isLogoReferenced(ctx, storageId))) await ctx.storage.delete(storageId);
}
