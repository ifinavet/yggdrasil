import { ConvexError, v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import {
	accessRoles,
	adminRoles,
	assignAccessRole,
	findRevocableAccessRight,
	requireRightToManageRole,
	requireRole,
	superAdminRoles,
} from "../../auth/accessRights";
import { deletionReceipt, softDelete } from "../../deletions/softDelete";
import { type MutationCtx, mutation } from "../../functions";
import { requireBoardGroupAccess } from "../../semesterPlanning/access";
import { internalForUser } from "./helper";

async function stepDown(ctx: MutationCtx, caller: Doc<"users">, member: Doc<"internals">) {
	await ctx.db.patch(member._id, {
		group: "",
		positionEmail: "",
		position: "Intern",
		rank: undefined,
	});
	if (member.userId !== caller._id) await assignAccessRole(ctx, member.userId, "internal");
}

export const vacatePosition = mutation({
	args: { id: v.id("internals") },
	returns: v.null(),
	handler: async (ctx, { id }) => {
		const caller = await requireRole(ctx, superAdminRoles);
		const member = await ctx.db.get(id);
		if (!member) throw new ConvexError("Fant ikke styremedlemmet.");
		await stepDown(ctx, caller, member);
		return null;
	},
});

export const upsertBoardMember = mutation({
	args: {
		id: v.id("internals"),
		userId: v.id("users"),
		position: v.string(),
		group: v.string(),
		positionEmail: v.optional(v.string()),
		role: accessRoles,
	},
	handler: async (ctx, { id, userId, position, group, positionEmail, role }) => {
		const caller = await requireRole(ctx, superAdminRoles);

		const currentBoardMember = await ctx.db.get(id);
		if (!currentBoardMember) throw new ConvexError(`Fant ikke styremedlemmet med ID: ${id}.`);

		await assignAccessRole(ctx, userId, role);

		if (currentBoardMember.userId === userId) {
			await ctx.db.patch(id, {
				position,
				group,
				positionEmail,
			});
		} else {
			await stepDown(ctx, caller, currentBoardMember);

			const newBoardMember = await internalForUser(ctx, userId);
			if (!newBoardMember)
				throw new ConvexError(`Fant ikke det nye styremedlemmet for bruker-ID: ${userId}.`);

			await ctx.db.patch(newBoardMember._id, {
				group,
				positionEmail,
				position,
				rank: currentBoardMember.rank,
			});
		}
	},
});

export const removeInternal = mutation({
	args: {
		id: v.id("internals"),
	},
	returns: deletionReceipt,
	handler: async (ctx, { id }) => {
		const caller = await requireRole(ctx, adminRoles);

		const internalToRemove = await ctx.db.get(id);
		if (!internalToRemove) {
			throw new ConvexError(`Fant ikke det interne medlemmet med ID: ${id}.`);
		}

		if (internalToRemove.userId === caller._id) {
			throw new ConvexError("Unauthorized: Du kan ikke fjerne deg selv.");
		}

		await requireRightToManageRole(ctx, internalToRemove.userId);

		const accessRight = await findRevocableAccessRight(ctx, internalToRemove.userId);
		return await softDelete(ctx, {
			kind: "internalMember",
			actor: caller._id,
			rows: { internals: [internalToRemove], accessRights: accessRight ? [accessRight] : [] },
		});
	},
});

export const updateInternal = mutation({
	args: {
		id: v.id("internals"),
		group: v.string(),
	},
	handler: async (ctx, { id, group }) => {
		const caller = await requireRole(ctx, adminRoles);
		await requireBoardGroupAccess(ctx, caller._id, [group, (await ctx.db.get(id))?.group]);

		await ctx.db.patch(id, { group });
	},
});
