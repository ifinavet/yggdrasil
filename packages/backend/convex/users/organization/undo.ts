import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	adminRoles,
	getAssignedAccessRole,
	requireRole,
	superAdminRoles,
} from "../../auth/accessRights";
import { withDeleted } from "../../deletions/database";
import {
	type Deletion,
	type KindRules,
	loadDeletedRows,
	requireDeletedRow,
} from "../../deletions/rules";
import type { MutationCtx } from "../../functions";
import { startOffboarding } from "../../iam/lifecycle";
import { requireUniqueName } from "./groups";
import { requireUniquePosition } from "./positions";

async function requireRightToGrantRole(ctx: MutationCtx, deletion: Deletion) {
	const rights = await loadDeletedRows(ctx, deletion, "accessRights");
	const isInternalRole = rights.every(({ role }) => role === "internal");
	await requireRole(ctx, isInternalRole ? adminRoles : superAdminRoles);
}

async function requireGroup(ctx: MutationCtx, groupId: Id<"internalGroups"> | undefined) {
	const group = groupId ? await withDeleted(ctx).get(groupId) : null;
	if (group?.deletedAt !== undefined) {
		throw new ConvexError(
			`Gruppen «${group.name}» er slettet i mellomtiden. Gjenopprett den først.`,
		);
	}
}

async function requirePosition(ctx: MutationCtx, positionId: Id<"boardPositions"> | undefined) {
	const position = positionId ? await withDeleted(ctx).get(positionId) : null;
	if (position?.deletedAt !== undefined) {
		throw new ConvexError(
			`Vervet «${position.name}» er slettet i mellomtiden. Gjenopprett det først.`,
		);
	}
}

async function requireRoomForMember(ctx: MutationCtx, deletion: Deletion) {
	const { userId, groupId, positionId } = await requireDeletedRow(ctx, deletion, "internals");
	if ((await getAssignedAccessRole(ctx, userId)) !== null) {
		throw new ConvexError("Personen har fått tilgang på nytt i mellomtiden.");
	}
	await requireGroup(ctx, groupId);
	await requirePosition(ctx, positionId);
}

async function offboard(ctx: MutationCtx, internal: Doc<"internals"> | undefined) {
	if (!internal || (await getAssignedAccessRole(ctx, internal.userId)) !== null) return;
	await startOffboarding(ctx, internal, await ctx.db.get(internal.userId));
}

export async function offboardIfJustRemoved(ctx: MutationCtx, userId: Id<"users">) {
	const positions = await withDeleted(ctx)
		.query("internals")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();
	const windowStart = Date.now() - UNDO_WINDOW_MS;
	await offboard(
		ctx,
		positions.find(({ deletedAt }) => deletedAt !== undefined && deletedAt > windowStart),
	);
}

export const internalMemberRules: KindRules = {
	requireRightToUndo: requireRightToGrantRole,
	requireRestorable: requireRoomForMember,
	consequences: async (ctx, deletion) => {
		const [internal] = await loadDeletedRows(ctx, deletion, "internals");
		await offboard(ctx, internal);
	},
};

export const internalGroupRules: KindRules = {
	requireRightToUndo: (ctx) => requireRole(ctx, adminRoles),
	requireRestorable: async (ctx, deletion) => {
		const { name } = await requireDeletedRow(ctx, deletion, "internalGroups");
		await requireUniqueName(ctx, name);
	},
};

export const boardPositionRules: KindRules = {
	requireRightToUndo: (ctx) => requireRole(ctx, superAdminRoles),
	requireRestorable: async (ctx, deletion) => {
		const { name } = await requireDeletedRow(ctx, deletion, "boardPositions");
		await requireUniquePosition(ctx, name);
	},
};
