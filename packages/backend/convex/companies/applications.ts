import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../functions";
import { deleteUnreferencedLogo } from "./logos";

export async function linkApplications(
	ctx: MutationCtx,
	{ _id, orgNumber }: Pick<Doc<"companies">, "_id" | "orgNumber">,
): Promise<void> {
	const applications = await ctx.db
		.query("companyApplications")
		.withIndex("by_orgNumber", (q) => q.eq("orgNumber", String(orgNumber)))
		.collect();
	for (const { _id: applicationId, companyId, newCompany } of applications) {
		if (companyId && (await ctx.db.get(companyId))) continue;
		await ctx.db.patch(applicationId, { companyId: _id, newCompany: undefined });
		await deleteUnreferencedLogo(ctx, newCompany?.logo);
	}
}
