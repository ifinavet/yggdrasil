import { getFolderName } from "@workspace/shared/constants";
import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { getVisibleResources } from "./queries";

const queryFavorites = (ctx: QueryCtx | MutationCtx, userId: Id<"users">) =>
	ctx.db
		.query("resourceFavorites")
		.withIndex("by_userId_and_target", (q) => q.eq("userId", userId));

export const listUserFavorites = query({
	args: {},
	handler: async (ctx) => {
		const user = await requireRole(ctx, internalRoles);
		const favoriteByTarget = new Map(
			(await queryFavorites(ctx, user._id).collect()).map((row) => [row.target, row.favorite]),
		);
		const resources = await getVisibleResources(ctx);
		const folderNames = new Set(
			resources.filter(({ published }) => published).map((resource) => getFolderName(resource)),
		);
		return {
			folders: [...folderNames].filter((folder) => favoriteByTarget.get(folder)),
			resources: resources.filter(({ _id, favorite }) => favoriteByTarget.get(_id) ?? favorite),
		};
	},
});

export const set = mutation({
	args: { target: v.string(), favorite: v.boolean() },
	handler: async (ctx, { target, favorite }) => {
		const user = await requireRole(ctx, internalRoles);
		const resources = await getVisibleResources(ctx);
		if (
			!resources.some((resource) => resource._id === target || getFolderName(resource) === target)
		) {
			throw new ConvexError("Fant ikke ressursen eller mappen.");
		}
		const row = await ctx.db
			.query("resourceFavorites")
			.withIndex("by_userId_and_target", (q) => q.eq("userId", user._id).eq("target", target))
			.unique();
		if (row) await ctx.db.patch(row._id, { favorite });
		else await ctx.db.insert("resourceFavorites", { userId: user._id, target, favorite });
	},
});

export async function removeFavorites(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
	const rows = await queryFavorites(ctx, userId).collect();
	await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
}

export { listUserFavorites as mine };
