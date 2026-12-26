import { ConvexError } from "convex/values";
import {
	adminRoles,
	getAssignedAccessRole,
	requireRole,
	superAdminRoles,
} from "../../auth/accessRights";
import {
	type Deletion,
	deletedRows,
	type KindRules,
	requireDeletedRow,
} from "../../deletions/rules";
import type { MutationCtx } from "../../functions";
import { startOffboarding } from "../../iam/lifecycle";
import { requireUniqueName } from "./groups";

async function requireRightToGrantRole(ctx: MutationCtx, deletion: Deletion) {
	const rights = await deletedRows(ctx, deletion, "accessRights");
	const onlyInternal = rights.every(({ role }) => role === "internal");
	await requireRole(ctx, onlyInternal ? adminRoles : superAdminRoles);
}

async function requireNoNewAccess(ctx: MutationCtx, deletion: Deletion) {
	const { userId } = await requireDeletedRow(ctx, deletion, "internals");
	if ((await getAssignedAccessRole(ctx, userId)) !== null) {
		throw new ConvexError("Personen har fått tilgang på nytt i mellomtiden.");
	}
}

async function offboard(ctx: MutationCtx, deletion: Deletion) {
	const [internal] = await deletedRows(ctx, deletion, "internals");
	if (!internal || (await getAssignedAccessRole(ctx, internal.userId)) !== null) return;
	await startOffboarding(ctx, internal, await ctx.db.get(internal.userId));
}

export const internalMemberRules: KindRules = {
	requireRightToUndo: requireRightToGrantRole,
	requireRestorable: requireNoNewAccess,
	consequences: offboard,
};

export const internalGroupRules: KindRules = {
	requireRightToUndo: (ctx) => requireRole(ctx, adminRoles),
	requireRestorable: async (ctx, deletion) => {
		const { name } = await requireDeletedRow(ctx, deletion, "internalGroups");
		await requireUniqueName(ctx, name);
	},
};
