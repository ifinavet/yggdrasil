import { hasSemesterEnded } from "@workspace/shared/time";
import { v } from "convex/values";
import { requireRole, superAdminRoles } from "../../auth/accessRights";
import { mutation } from "../../functions";
import { insertSemesterDates, listSemesterDates, semesterForEvent } from "./helper";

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

export const dropStoredPeriods = mutation({
	args: {},
	returns: v.object({ cleared: v.number(), dated: v.number() }),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);

		let cleared = 0;
		let dated = 0;
		for (const semester of await ctx.db.query("semesters").take(BATCH_SIZE)) {
			if (semester.firstDate !== undefined || semester.lastDate !== undefined) {
				await ctx.db.patch(semester._id, { firstDate: undefined, lastDate: undefined });
				cleared++;
			}
			if (hasSemesterEnded(semester, Date.now())) continue;
			if ((await listSemesterDates(ctx, semester._id)).length > 0) continue;
			await insertSemesterDates(ctx, semester._id, semester);
			dated++;
		}
		return { cleared, dated };
	},
});
