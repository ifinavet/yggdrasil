import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { requireRole, superAdminRoles } from "./auth/accessRights";
import { hideDeletedFromWriter, withDeleted } from "./deletions/database";
import { mutation, type QueryCtx } from "./functions";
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

async function unlinkedGroups(ctx: QueryCtx) {
	const db = withDeleted(ctx);
	const [members, accounts, offers] = await Promise.all([
		db.query("internals").collect(),
		db.query("memberAccounts").collect(),
		db.query("admissionApplications").collect(),
	]);
	return [
		...[...members, ...accounts].filter(({ groupId }) => !groupId).map(({ group }) => group),
		...offers
			.filter(({ reviewedGroupId }) => !reviewedGroupId)
			.map(({ reviewedGroup }) => reviewedGroup),
	].filter((name) => name?.trim());
}

export const run = mutation({
	args: { dropUnlinkedGroups: v.optional(v.boolean()) },
	returns: v.null(),
	handler: async (ctx, { dropUnlinkedGroups }) => {
		await requireRole(ctx, superAdminRoles);
		const unlinked = dropUnlinkedGroups ? [] : await unlinkedGroups(ctx);
		if (unlinked.length > 0) {
			throw new ConvexError(`${unlinked.length} uten gruppe: ${unlinked.join(", ")}`);
		}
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
