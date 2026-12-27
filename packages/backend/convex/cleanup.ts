import { v } from "convex/values";
import { internal } from "./_generated/api";
import { requireRole, superAdminRoles } from "./auth/accessRights";
import { hideDeletedFromWriter } from "./deletions/database";
import { mutation } from "./functions";
import { migrations } from "./migrations";
import { semesterForEvent } from "./semesterPlanning/semesters/helper";

export const linkEvents = migrations.define({
	table: "events",
	migrateOne: async (ctx, { semesterId, eventStart }) => {
		if (semesterId) return;
		const visible = { ...ctx, db: hideDeletedFromWriter(ctx.db) };
		return { semesterId: await semesterForEvent(visible, eventStart) };
	},
});

export const dropPeriods = migrations.define({
	table: "semesters",
	migrateOne: () => ({ firstDate: undefined, lastDate: undefined }),
});

export const dropMemberGroups = migrations.define({
	table: "internals",
	migrateOne: () => ({ group: undefined }),
});

export const dropAccountGroups = migrations.define({
	table: "memberAccounts",
	migrateOne: () => ({ group: undefined }),
});

export const dropOfferedGroups = migrations.define({
	table: "admissionApplications",
	migrateOne: () => ({ reviewedGroup: undefined }),
});

export const run = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		const { cleanup } = internal;
		await migrations.runSerially(ctx, [
			cleanup.linkEvents,
			cleanup.dropPeriods,
			cleanup.dropMemberGroups,
			cleanup.dropAccountGroups,
			cleanup.dropOfferedGroups,
		]);
		return null;
	},
});
