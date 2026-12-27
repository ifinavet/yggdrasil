import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { requireRole, superAdminRoles } from "../../auth/accessRights";
import { withDeleted } from "../../deletions/database";
import { mutation, type QueryCtx } from "../../functions";
import { migrations } from "../../migrations";
import {
	heldPosition,
	NO_POSITION_TEXT,
	positionByName,
	positionText,
	UNRANKED,
} from "./heldPosition";

async function positionNamed(ctx: QueryCtx, name: string) {
	const positions = await withDeleted(ctx)
		.query("boardPositions")
		.withIndex("by_name", (q) => q.eq("name", name))
		.collect();
	return positions.find(({ deletedAt }) => deletedAt === undefined) ?? positions[0];
}

export const linkMembers = migrations.define({
	table: "internals",
	migrateOne: async (ctx, member) => {
		const name = positionText(member);
		if (member.positionId || !name) return { ...NO_POSITION_TEXT };
		const positionId =
			(await positionNamed(ctx, name))?._id ??
			(await ctx.db.insert("boardPositions", {
				name,
				email: member.positionEmail || undefined,
				rank: member.rank ?? 0,
				deletedAt: Date.now(),
			}));
		return { ...NO_POSITION_TEXT, positionId };
	},
});

export const linkAll = mutation({
	args: {},
	returns: v.object({ created: v.array(v.string()) }),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		const members = await ctx.db.query("internals").collect();
		const unlinked = members
			.filter((member) => !member.positionId && positionText(member))
			.sort((a, b) => (a.rank ?? UNRANKED) - (b.rank ?? UNRANKED));
		const last = await ctx.db.query("boardPositions").withIndex("by_rank").order("desc").first();
		const created: string[] = [];
		for (const member of unlinked) {
			const { name, email } = await heldPosition(ctx, member);
			if (await positionByName(ctx, name)) continue;
			created.push(name);
			await ctx.db.insert("boardPositions", {
				name,
				email,
				rank: (last?.rank ?? 0) + created.length,
			});
		}
		await migrations.runSerially(ctx, [internal.users.organization.positionText.linkMembers]);
		return { created };
	},
});
