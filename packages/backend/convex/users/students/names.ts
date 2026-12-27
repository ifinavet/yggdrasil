import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { requireRole, superAdminRoles } from "../../auth/accessRights";
import { mutation } from "../../functions";
import { migrations } from "../../migrations";
import { fullName } from "../names";

export const moveNames = migrations.define({
	table: "students",
	migrateOne: async (ctx, { userId, name }) => {
		if (name === undefined) return;
		const user = await ctx.db.get(userId);
		if (user && !fullName(user)) {
			const [lastName = "", ...firstNames] = name.trim().split(/\s+/).reverse();
			await ctx.db.patch(userId, { firstName: firstNames.reverse().join(" "), lastName });
		}
		return { name: undefined };
	},
});

export const moveAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		await migrations.runOne(ctx, internal.users.students.names.moveNames);
		return null;
	},
});
