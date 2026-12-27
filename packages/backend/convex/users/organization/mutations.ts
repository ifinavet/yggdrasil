import { boardTermEnd, termEndSchema } from "@workspace/shared/organization/term";
import { osloToday } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	accessRoles,
	adminRoles,
	assignAccessRole,
	findRevocableAccessRight,
	isLastSuperAdmin,
	requireRightToManageRole,
	requireRole,
	superAdminRoles,
} from "../../auth/accessRights";
import { deletionReceipt, softDelete } from "../../deletions/softDelete";
import { internalMutation, type MutationCtx, mutation } from "../../functions";
import { parseOrThrow } from "../../lib/validators";
import { requireBoardGroupAccess } from "../../semesterPlanning/access";
import { internalForUser } from "./helper";
import { updateMember } from "./history";
import { chooseGroup, groupName } from "./membership";

const MAX_ENDED_TERMS = 200;
const UNRANKED = Number.MAX_SAFE_INTEGER;

async function vacate(ctx: MutationCtx, member: Doc<"internals">, changedBy?: Id<"users">) {
	await updateMember(
		ctx,
		member._id,
		{
			groupId: undefined,
			group: undefined,
			positionEmail: "",
			position: "Intern",
			rank: undefined,
			termStartsOn: undefined,
			termEndsOn: undefined,
		},
		changedBy,
	);
}

async function stepDown(ctx: MutationCtx, caller: Doc<"users">, member: Doc<"internals">) {
	await vacate(ctx, member, caller._id);
	if (member.userId !== caller._id)
		await assignAccessRole(ctx, member.userId, "internal", caller._id);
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
		termEndsOn: v.optional(v.string()),
	},
	handler: async (ctx, { id, userId, position, group, positionEmail, role, termEndsOn }) => {
		const caller = await requireRole(ctx, superAdminRoles);

		const currentBoardMember = await ctx.db.get(id);
		if (!currentBoardMember) throw new ConvexError(`Fant ikke styremedlemmet med ID: ${id}.`);

		const membership = await chooseGroup(ctx, group, currentBoardMember);
		await assignAccessRole(ctx, userId, role, caller._id);

		const keepsPosition =
			currentBoardMember.userId === userId && currentBoardMember.position !== "Intern";
		const start = keepsPosition ? currentBoardMember.termStartsOn : osloToday(Date.now());
		const term =
			termEndsOn === undefined && keepsPosition
				? currentBoardMember.termEndsOn
				: parseOrThrow(termEndSchema, termEndsOn ?? boardTermEnd(Date.now()), "Ugyldig dato.") ||
					undefined;

		if (currentBoardMember.userId === userId) {
			await updateMember(
				ctx,
				id,
				{ position, ...membership, positionEmail, termStartsOn: start, termEndsOn: term },
				caller._id,
			);
		} else {
			await stepDown(ctx, caller, currentBoardMember);

			const newBoardMember = await internalForUser(ctx, userId);
			if (!newBoardMember)
				throw new ConvexError(`Fant ikke det nye styremedlemmet for bruker-ID: ${userId}.`);

			await updateMember(
				ctx,
				newBoardMember._id,
				{
					...membership,
					positionEmail,
					position,
					rank: currentBoardMember.rank,
					termStartsOn: start,
					termEndsOn: term,
				},
				caller._id,
			);
		}
	},
});

export const vacateEndedTerms = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const ended = await ctx.db
			.query("internals")
			.withIndex("by_termEndsOn", (q) =>
				q.gt("termEndsOn", "").lte("termEndsOn", osloToday(Date.now())),
			)
			.take(MAX_ENDED_TERMS);
		const leaderLast = ended.sort((a, b) => (b.rank ?? UNRANKED) - (a.rank ?? UNRANKED));
		for (const member of leaderLast) {
			await vacate(ctx, member);
			if (!(await isLastSuperAdmin(ctx, member.userId)))
				await assignAccessRole(ctx, member.userId, "internal", undefined);
		}
		return null;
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
		const member = await ctx.db.get(id);
		if (!member) throw new ConvexError(`Fant ikke det interne medlemmet med ID: ${id}.`);
		await requireBoardGroupAccess(ctx, caller._id, [group, await groupName(ctx, member)]);

		await updateMember(ctx, id, await chooseGroup(ctx, group, member), caller._id);
	},
});
