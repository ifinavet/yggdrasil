import { ConvexError, v } from "convex/values";
import { getCurrentUser } from "../auth/currentUser";
import { internalQuery, type QueryCtx, query } from "../functions";
import { getPlanRights } from "../semesterPlanning/access";

async function isBoardCaller(ctx: QueryCtx) {
	const user = await getCurrentUser(ctx);
	return user !== null && (await getPlanRights(ctx, user._id)).canManageAccess;
}

export async function requireBoard(ctx: QueryCtx) {
	if (!(await isBoardCaller(ctx)))
		throw new ConvexError("Unauthorized: Bare styret har tilgang til styremøtene.");
}

export const canManage = query({ args: {}, returns: v.boolean(), handler: isBoardCaller });

export const requireAccess = internalQuery({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireBoard(ctx);
		return null;
	},
});
