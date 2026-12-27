import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { requireRole, superAdminRoles } from "../../auth/accessRights";
import { withDeleted } from "../../deletions/database";
import { mutation, type QueryCtx } from "../../functions";
import { migrations } from "../../migrations";

async function groupIdFor(ctx: QueryCtx, name: string) {
	const groups = await withDeleted(ctx)
		.query("internalGroups")
		.withIndex("by_name", (q) => q.eq("name", name.trim()))
		.collect();
	return (groups.find(({ deletedAt }) => deletedAt === undefined) ?? groups[0])?._id;
}

async function linkText(
	ctx: QueryCtx,
	groupId: Id<"internalGroups"> | undefined,
	text: string | undefined,
) {
	if (text === undefined) return null;
	const linked = groupId ?? (text.trim() ? await groupIdFor(ctx, text) : undefined);
	return linked || !text.trim() ? { groupId: linked } : null;
}

export const linkInternals = migrations.define({
	table: "internals",
	migrateOne: async (ctx, { groupId, group }) => {
		const link = await linkText(ctx, groupId, group);
		if (link) return { ...link, group: undefined };
	},
});

export const linkAccounts = migrations.define({
	table: "memberAccounts",
	migrateOne: async (ctx, { groupId, group }) => {
		const link = await linkText(ctx, groupId, group);
		if (link) return { ...link, group: undefined };
	},
});

export const linkOffers = migrations.define({
	table: "admissionApplications",
	migrateOne: async (ctx, { reviewedGroupId, reviewedGroup }) => {
		const link = await linkText(ctx, reviewedGroupId, reviewedGroup);
		if (link) return { reviewedGroupId: link.groupId, reviewedGroup: undefined };
	},
});

const LINKS = [
	internal.users.organization.groupText.linkInternals,
	internal.users.organization.groupText.linkAccounts,
	internal.users.organization.groupText.linkOffers,
];

export const linkAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		await migrations.runSerially(ctx, LINKS);
		return null;
	},
});
