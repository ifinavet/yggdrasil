import { CONTACT_FIELDS } from "@workspace/shared/organization/contact";
import { v } from "convex/values";
import { hasUserRole, internalRoles, requireRole } from "../../auth/accessRights";
import { getCurrentUser } from "../../auth/currentUser";
import { mutation, query } from "../../functions";
import { findCallerInternal } from "./helper";

export const missing = query({
	args: {},
	handler: async (ctx) => {
		const caller = await getCurrentUser(ctx);
		if (!caller || !(await hasUserRole(ctx, caller._id, internalRoles))) return null;
		const member = await findCallerInternal(ctx, caller._id);
		const fields = CONTACT_FIELDS.filter((field) => !member?.contact?.[field]);
		if (!member || fields.length === 0) return null;
		return { memberId: member._id, fields, skippedAt: member.contactSkippedAt };
	},
});

export const skip = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const caller = await requireRole(ctx, internalRoles);
		const member = await findCallerInternal(ctx, caller._id);
		if (member) await ctx.db.patch(member._id, { contactSkippedAt: Date.now() });
		return null;
	},
});
