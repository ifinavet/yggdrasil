import { internalRoles, requireRole } from "../auth/accessRights";
import { mutation, query } from "../functions";

export const pending = query({
	args: {},
	handler: async (ctx): Promise<boolean> => {
		await requireRole(ctx, internalRoles);
		return false;
	},
});

export const importOutcome = query({
	args: {},
	handler: async (ctx): Promise<{ state: string } | null> => {
		await requireRole(ctx, internalRoles);
		return null;
	},
});

export const setup = mutation({
	args: {},
	handler: async (ctx): Promise<null> => {
		await requireRole(ctx, internalRoles);
		return null;
	},
});
