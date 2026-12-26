import { ConvexError, v } from "convex/values";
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
import { mutation } from "../../functions";
import { requireBoardGroupAccess } from "../../semesterPlanning/access";
import { internalForUser } from "./helper";

/**
 * Updates a board member assignment and synchronizes access rights.
 *
 * @param {Id<"internals">} id - The id of the current board member record.
 * @param {Id<"users">} userId - The user that should hold the board position.
 * @param {string} position - The board position title.
 * @param {string} group - The internal group name.
 * @param {string | undefined} positionEmail - The optional role email.
 * @param {"super-admin" | "admin" | "editor" | "internal"} role - The access role to assign.
 *
 * @throws - An error if the current or replacement board member record cannot be found.
 * @returns {null} - Returns null when the board member has been updated successfully.
 */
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
			await ctx.db.patch(id, {
				group: "",
				positionEmail: "",
				position: "Intern",
				rank: undefined,
			});

			if (currentBoardMember.userId !== caller._id) {
				await assignAccessRole(ctx, currentBoardMember.userId, "internal");
			}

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

/**
 * Deletes an internal member record.
 *
 * @param {Id<"internals">} id - The id of the internal record to delete.
 *
 * @throws - An error if the current user cannot be resolved.
 * @returns {null} - Returns null when the internal record is deleted successfully.
 */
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

/**
 * Updates the group on an internal member record.
 *
 * @param {Id<"internals">} id - The id of the internal record to update.
 * @param {string} group - The updated internal group name.
 *
 * @throws - An error if the current user cannot be resolved.
 * @returns {null} - Returns null when the internal record is updated successfully.
 */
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
