import type { Id } from "../_generated/dataModel";
import { withDeleted } from "../deletions/database";
import type { MutationCtx } from "../functions";

export async function deleteUnreferencedLogo(
	ctx: MutationCtx,
	storageId: Id<"_storage"> | undefined,
) {
	if (!storageId) return;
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
	if (references.every((reference) => reference === null)) await ctx.storage.delete(storageId);
}
