import { ConvexError, type ObjectType, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { editorRoles, requireRole } from "../auth/accessRights";
import { type MutationCtx, mutation } from "../functions";

function buildPageIdentifier(title: string) {
	return title
		.toLowerCase()
		.replaceAll("æ", "ae")
		.replaceAll("ø", "o")
		.replaceAll("å", "a")
		.replaceAll(/\s+/g, "-");
}

async function requireFreeIdentifier(
	ctx: MutationCtx,
	title: string,
	pageId?: Id<"externalPages">,
) {
	const identifier = buildPageIdentifier(title);
	const pages = await ctx.db
		.query("externalPages")
		.withIndex("by_identifier", (q) => q.eq("identifier", identifier))
		.collect();
	if (pages.length > 0 && !pages.some(({ _id }) => _id === pageId))
		throw new ConvexError("Det finnes allerede en side med denne adressen. Velg en annen tittel.");
	return identifier;
}

const resourceArgs = {
	title: v.string(),
	excerpt: v.string(),
	content: v.string(),
	tag: v.optional(v.string()),
	owner: v.optional(v.string()),
	reviewed: v.optional(v.boolean()),
	favorite: v.optional(v.boolean()),
	icon: v.string(),
	published: v.boolean(),
};

function buildResourceFields(args: ObjectType<typeof resourceArgs>) {
	return {
		title: args.title,
		excerpt: args.excerpt,
		content: args.content,
		tag: args.tag,
		owner: args.owner,
		...(args.reviewed && { reviewedAt: Date.now() }),
		...(args.favorite !== undefined && { favorite: args.favorite }),
		icon: args.icon,
		published: args.published,
		updatedAt: Date.now(),
	};
}

export const createResource = mutation({
	args: resourceArgs,
	handler: async (ctx, args) => {
		await requireRole(ctx, editorRoles);
		await ctx.db.insert("resources", buildResourceFields(args));
	},
});

export const updateResource = mutation({
	args: { id: v.id("resources"), ...resourceArgs },
	handler: async (ctx, { id, ...args }) => {
		await requireRole(ctx, editorRoles);
		await ctx.db.patch(id, buildResourceFields(args));
	},
});

export const updateExternalPage = mutation({
	args: {
		id: v.id("externalPages"),
		title: v.string(),
		content: v.string(),
		published: v.boolean(),
	},
	handler: async (ctx, { id, title, content, published }) => {
		await requireRole(ctx, editorRoles);

		await ctx.db.patch(id, {
			title,
			identifier: await requireFreeIdentifier(ctx, title, id),
			content,
			published,
			updatedAt: Date.now(),
		});
	},
});

export const createExternalPage = mutation({
	args: {
		title: v.string(),
		content: v.string(),
		published: v.boolean(),
	},
	handler: async (ctx, { title, content, published }) => {
		await requireRole(ctx, editorRoles);

		await ctx.db.insert("externalPages", {
			identifier: await requireFreeIdentifier(ctx, title),
			title,
			content,
			published,
			updatedAt: Date.now(),
		});
	},
});
