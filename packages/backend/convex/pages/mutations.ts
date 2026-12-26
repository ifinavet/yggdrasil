import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { editorRoles, requireRole } from "../auth/accessRights";

function externalPageIdentifier(title: string) {
	return title
		.toLowerCase()
		.replaceAll("æ", "ae")
		.replaceAll("ø", "o")
		.replaceAll("å", "a")
		.replaceAll(/\s+/g, "-");
}

export const createResource = mutation({
	args: {
		title: v.string(),
		excerpt: v.string(),
		content: v.string(),
		tag: v.optional(v.string()),
		icon: v.string(),
		gradient: v.string(),
		published: v.boolean(),
	},
	handler: async (ctx, args) => {
		await requireRole(ctx, editorRoles);

		await ctx.db.insert("resources", {
			title: args.title,
			excerpt: args.excerpt,
			content: args.content,
			tag: args.tag,
			favorite: false,
			icon: args.icon,
			gradient: args.gradient,
			published: args.published,
			updatedAt: Date.now(),
		});
	},
});

export const updateResource = mutation({
	args: {
		id: v.id("resources"),
		title: v.string(),
		excerpt: v.string(),
		content: v.string(),
		tag: v.optional(v.string()),
		icon: v.string(),
		published: v.boolean(),
	},
	handler: async (ctx, args) => {
		await requireRole(ctx, editorRoles);

		await ctx.db.patch(args.id, {
			title: args.title,
			excerpt: args.excerpt,
			content: args.content,
			tag: args.tag,
			icon: args.icon,
			published: args.published,
			updatedAt: Date.now(),
		});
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
			identifier: externalPageIdentifier(title),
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
			identifier: externalPageIdentifier(title),
			title,
			content,
			published,
			updatedAt: Date.now(),
		});
	},
});
