import { v } from "convex/values";
import { requireRole, superAdminRoles } from "../auth/accessRights";
import { mutation } from "../functions";
import { linkApplications } from "./applications";

const BATCH_SIZE = 1000;

export const linkAll = mutation({
	args: {},
	returns: v.object({ linked: v.number() }),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);

		let linked = 0;
		for (const company of await ctx.db.query("companies").take(BATCH_SIZE)) {
			linked += await linkApplications(ctx, company);
		}
		return { linked };
	},
});
