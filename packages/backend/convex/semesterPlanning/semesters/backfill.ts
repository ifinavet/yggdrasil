import { v } from "convex/values";
import { requireRole, superAdminRoles } from "../../auth/accessRights";
import { mutation } from "../../functions";
import { semesterForEvent } from "./helper";

const BATCH_SIZE = 200;

export const linkEvents = mutation({
	args: {},
	returns: v.object({ linked: v.number() }),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);

		const events = await ctx.db
			.query("events")
			.withIndex("by_semesterId_and_eventStart", (q) => q.eq("semesterId", undefined))
			.take(BATCH_SIZE);
		for (const event of events) {
			await ctx.db.patch(event._id, { semesterId: await semesterForEvent(ctx, event.eventStart) });
		}
		return { linked: events.length };
	},
});
