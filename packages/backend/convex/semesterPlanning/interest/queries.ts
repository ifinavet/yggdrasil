import { v } from "convex/values";
import { adminRoles, hasUserRole } from "../../auth/accessRights";
import { query } from "../../functions";
import { requireSemesterPlanner } from "../access";
import { MAX_INTERESTED } from "../rules";

export const list = query({
	args: {},
	returns: v.array(
		v.object({
			_id: v.id("companyInterest"),
			companyName: v.string(),
			email: v.string(),
			companyId: v.union(v.id("companies"), v.null()),
		}),
	),
	handler: async (ctx) => {
		const user = await requireSemesterPlanner(ctx);
		const canSeeCompanies = await hasUserRole(ctx, user._id, adminRoles);
		const interested = await ctx.db.query("companyInterest").order("desc").take(MAX_INTERESTED);
		return Promise.all(
			interested.map(async ({ _id, companyName, email, companyId }) => {
				const company = canSeeCompanies && companyId ? await ctx.db.get(companyId) : null;
				return { _id, companyName, email, companyId: company?._id ?? null };
			}),
		);
	},
});
