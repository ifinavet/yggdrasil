import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../functions";

export async function linkApplications(
	ctx: MutationCtx,
	{ _id, orgNumber }: Pick<Doc<"companies">, "_id" | "orgNumber">,
): Promise<number> {
	const applications = await ctx.db
		.query("companyApplications")
		.withIndex("by_orgNumber", (q) => q.eq("orgNumber", String(orgNumber)))
		.collect();
	let linked = 0;
	for (const { _id: applicationId, companyId } of applications) {
		if (companyId && (await ctx.db.get(companyId))) continue;
		await ctx.db.patch(applicationId, { companyId: _id });
		linked++;
	}
	return linked;
}
