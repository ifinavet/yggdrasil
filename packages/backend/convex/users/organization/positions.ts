import { isWebsitePosition, positionSchema } from "@workspace/shared/organization/position";
import { ConvexError, v } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import { internalRoles, requireRole, superAdminRoles } from "../../auth/accessRights";
import { deletionReceipt, softDelete } from "../../deletions/softDelete";
import { type MutationCtx, mutation, type QueryCtx, query } from "../../functions";
import { isCompleteOrdering } from "../../lib/ordering";
import { parseOrThrow } from "../../lib/validators";
import { findPositionByName } from "./heldPosition";

export const MAX_BOARD_POSITIONS = 50;

async function listRankedPositions(ctx: QueryCtx) {
	return await ctx.db.query("boardPositions").withIndex("by_rank").take(MAX_BOARD_POSITIONS);
}

export async function requireUniquePosition(
	ctx: MutationCtx,
	name: string,
	excludedId?: Id<"boardPositions">,
) {
	const existing = await findPositionByName(ctx, name);
	if (existing && existing._id !== excludedId)
		throw new ConvexError(`Vervet «${name}» finnes allerede.`);
}

function requireHiddenPosition(name: string) {
	if (isWebsitePosition(name))
		throw new ConvexError(
			`ifinavet.no viser kontaktpersonen med vervet «${name}», så navnet kan ikke endres eller slettes.`,
		);
}

export const list = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		return await listRankedPositions(ctx);
	},
});

export const names = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);
		return (await listRankedPositions(ctx)).map(({ name }) => name);
	},
});

export const save = mutation({
	args: {
		positionId: v.optional(v.id("boardPositions")),
		name: v.string(),
		email: v.string(),
	},
	returns: v.id("boardPositions"),
	handler: async (ctx, { positionId, ...input }) => {
		await requireRole(ctx, superAdminRoles);
		const { name, email } = parseOrThrow(positionSchema, input, "Ugyldig verv.");
		await requireUniquePosition(ctx, name, positionId);
		const fields = { name, email: email || undefined };
		if (positionId) {
			const position = await ctx.db.get(positionId);
			if (!position) throw new ConvexError("Fant ikke vervet.");
			if (name !== position.name) requireHiddenPosition(position.name);
			await ctx.db.patch(positionId, fields);
			return positionId;
		}
		const positions = await listRankedPositions(ctx);
		if (positions.length >= MAX_BOARD_POSITIONS)
			throw new ConvexError("Maksimalt antall verv er nådd.");
		return await ctx.db.insert("boardPositions", {
			...fields,
			rank: (positions.at(-1)?.rank ?? 0) + 1,
		});
	},
});

export const reorder = mutation({
	args: { positionIds: v.array(v.id("boardPositions")) },
	returns: v.null(),
	handler: async (ctx, { positionIds }) => {
		await requireRole(ctx, superAdminRoles);
		if (!isCompleteOrdering(positionIds, await listRankedPositions(ctx)))
			throw new ConvexError("Rekkefølgen må inneholde alle vervene nøyaktig én gang.");
		await Promise.all(positionIds.map((id, index) => ctx.db.patch(id, { rank: index + 1 })));
		return null;
	},
});

export const remove = mutation({
	args: { positionId: v.id("boardPositions") },
	returns: v.union(deletionReceipt, v.null()),
	handler: async (ctx, { positionId }) => {
		const caller = await requireRole(ctx, superAdminRoles);
		const position = await ctx.db.get(positionId);
		if (!position) return null;
		requireHiddenPosition(position.name);
		const holder = await ctx.db
			.query("internals")
			.withIndex("by_positionId", (q) => q.eq("positionId", positionId))
			.first();
		if (holder)
			throw new ConvexError("Fjern eller overfør den som har vervet, før du sletter det.");
		return await softDelete(ctx, {
			kind: "boardPosition",
			actor: caller._id,
			rows: { boardPositions: [position] },
		});
	},
});
