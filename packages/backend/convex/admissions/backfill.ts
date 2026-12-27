import { osloToday, termOfDay } from "@workspace/shared/time";
import { v } from "convex/values";
import { requireRole, superAdminRoles } from "../auth/accessRights";
import { mutation } from "../functions";
import { findOrInsertSemester } from "../semesterPlanning/semesters/helper";

export const linkSemesters = mutation({
	args: {},
	returns: v.object({ linked: v.number() }),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		const periods = await ctx.db
			.query("admissionPeriods")
			.withIndex("by_semesterId", (q) => q.eq("semesterId", undefined))
			.take(100);
		for (const { _id, applicationStartAt } of periods) {
			await ctx.db.patch(_id, {
				semesterId: await findOrInsertSemester(ctx, termOfDay(osloToday(applicationStartAt))),
			});
		}
		return { linked: periods.length };
	},
});
