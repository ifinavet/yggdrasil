import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { hasUserRole, internalRoles, superAdminRoles } from "../auth/accessRights";
import { getCurrentUser, getCurrentUserOrThrow } from "../auth/currentUser";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { isOnBoard } from "../users/organization/heldPosition";
import { findCallerInternal } from "../users/organization/helper";
import { updateMember } from "../users/organization/history";

export async function getPlanRights(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
	if (await hasUserRole(ctx, userId, superAdminRoles))
		return { canPlan: true, canManageAccess: true };
	if (!(await hasUserRole(ctx, userId, internalRoles)))
		return { canPlan: false, canManageAccess: false };
	const internalMember = await findCallerInternal(ctx, userId);
	const isBoardMember = internalMember !== null && isOnBoard(internalMember);
	return {
		canPlan: isBoardMember || internalMember?.semesterPlanAccess === true,
		canManageAccess: isBoardMember,
	};
}

export async function requireSemesterPlanner(
	ctx: QueryCtx | MutationCtx,
	right: "canPlan" | "canManageAccess" = "canPlan",
) {
	const user = await getCurrentUserOrThrow(ctx);
	if (!(await getPlanRights(ctx, user._id))[right]) {
		throw new ConvexError("Unauthorized: Du har ikke tilgang til dette i semesterplanen.");
	}
	return user;
}

export const getPlanningRights = query({
	args: {},
	returns: v.object({ canPlan: v.boolean(), canManageAccess: v.boolean() }),
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (!user) return { canPlan: false, canManageAccess: false };
		return await getPlanRights(ctx, user._id);
	},
});

export const setPlanners = mutation({
	args: { internalIds: v.array(v.id("internals")) },
	returns: v.null(),
	handler: async (ctx, { internalIds }) => {
		const caller = await requireSemesterPlanner(ctx, "canManageAccess");
		for (const internalMember of await ctx.db.query("internals").take(1000)) {
			const hasAccess = internalIds.includes(internalMember._id);
			if ((internalMember.semesterPlanAccess === true) !== hasAccess) {
				await updateMember(
					ctx,
					internalMember._id,
					{ semesterPlanAccess: hasAccess || undefined },
					caller._id,
				);
			}
		}
		return null;
	},
});

export { getPlanningRights as myRights };
