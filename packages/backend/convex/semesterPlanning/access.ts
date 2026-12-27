import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalRoles, superAdminRoles, userHasRole } from "../auth/accessRights";
import { getCurrentUser, getCurrentUserOrThrow } from "../auth/currentUser";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { internalForCaller } from "../users/organization/helper";
import { updateMember } from "../users/organization/history";
import { groupName } from "../users/organization/membership";

const BOARD_GROUP = "Styret";

async function getPlanRights(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
	if (await userHasRole(ctx, userId, superAdminRoles))
		return { canPlan: true, canManageAccess: true };
	if (!(await userHasRole(ctx, userId, internalRoles)))
		return { canPlan: false, canManageAccess: false };
	const internal = await internalForCaller(ctx, userId);
	const onBoard = internal !== null && (await groupName(ctx, internal)) === BOARD_GROUP;
	return { canPlan: onBoard || internal?.semesterPlanAccess === true, canManageAccess: onBoard };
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

export async function requireBoardGroupAccess(
	ctx: MutationCtx,
	callerId: Id<"users">,
	groups: (string | undefined)[],
) {
	if (groups.includes(BOARD_GROUP) && !(await userHasRole(ctx, callerId, superAdminRoles))) {
		throw new ConvexError(
			"Unauthorized: Bare super-admin kan legge til eller fjerne noen i Styret.",
		);
	}
}

export const myRights = query({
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
		for (const internal of await ctx.db.query("internals").take(1000)) {
			const granted = internalIds.includes(internal._id);
			if ((internal.semesterPlanAccess === true) !== granted) {
				await updateMember(
					ctx,
					internal._id,
					{ semesterPlanAccess: granted || undefined },
					caller._id,
				);
			}
		}
		return null;
	},
});
