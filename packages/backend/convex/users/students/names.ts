import { v } from "convex/values";
import { omit } from "convex-helpers";
import { internal } from "../../_generated/api";
import { requireRole, superAdminRoles } from "../../auth/accessRights";
import { mutation } from "../../functions";
import { migrations } from "../../migrations";
import { fullName, PENDING_NAME } from "../names";

export const moveNames = migrations.define({
	table: "students",
	migrateOne: async (ctx, { userId, name }) => {
		if (name === undefined) return;
		const user = await ctx.db.get(userId);
		if (user && name.trim() && (!fullName(user) || user.firstName === PENDING_NAME)) {
			const [lastName = "", ...firstNames] = name.trim().split(/\s+/).reverse();
			await ctx.db.patch(userId, { firstName: firstNames.reverse().join(" "), lastName });
		}
		return { name: undefined };
	},
});

export const clearApplicationNames = migrations.define({
	table: "admissionApplications",
	migrateOne: (_ctx, { studentProfile }) => {
		if (studentProfile?.name === undefined) return;
		return { studentProfile: omit(studentProfile, ["name"]) };
	},
});

export const moveAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		await migrations.runSerially(ctx, [
			internal.users.students.names.moveNames,
			internal.users.students.names.clearApplicationNames,
		]);
		return null;
	},
});
