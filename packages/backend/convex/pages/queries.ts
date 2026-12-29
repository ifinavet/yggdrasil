import { ConvexError, v } from "convex/values";
import { currentUserHasRole, editorRoles, internalRoles, requireRole } from "../auth/accessRights";
import { type QueryCtx, query } from "../functions";

const UNTAGGED = "Annet";

async function requireVisible<Page extends { published: boolean }>(
	ctx: QueryCtx,
	page: Page | null,
	missing: string,
): Promise<Page> {
	if (!page || (!page.published && !(await currentUserHasRole(ctx, editorRoles)))) {
		throw new ConvexError(missing);
	}
	return page;
}

/**
 * Fetches all resources grouped by tag alongside unpublished resources, both in alphabetical order.
 *
 * Groups are a list rather than an object keyed by tag, since Convex only allows ASCII field names.
 *
 * @throws - An error if the caller does not have an internal role.
 * @returns {{ groupedByTag: { tag: string, resources: Doc<"resources">[] }[], unpublishedResources: Doc<"resources">[] }} - Published resources grouped by tag and the unpublished resources list.
 */
export const getAllGroupedByTag = query({
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);
		const resources = (await ctx.db.query("resources").collect()).sort((a, b) =>
			a.title.localeCompare(b.title, "nb"),
		);

		const publishedResources = resources.filter((resource) => resource.published);
		const maySeeUnpublished = await currentUserHasRole(ctx, editorRoles);
		const unpublishedResources = maySeeUnpublished
			? resources.filter((resource) => !resource.published)
			: [];

		const resourcesByTag = new Map<string, typeof publishedResources>();
		for (const resource of publishedResources) {
			const tag = resource.tag || UNTAGGED;
			const group = resourcesByTag.get(tag);
			if (group) {
				group.push(resource);
			} else {
				resourcesByTag.set(tag, [resource]);
			}
		}
		const groupedByTag = Array.from(resourcesByTag, ([tag, resources]) => ({
			tag,
			resources,
		})).sort((a, b) => a.tag.localeCompare(b.tag, "nb"));

		return { groupedByTag, unpublishedResources };
	},
});

export const getResourceById = query({
	args: { id: v.id("resources") },
	handler: async (ctx, args) => {
		await requireRole(ctx, internalRoles);
		const resource = await ctx.db.get(args.id);
		return await requireVisible(ctx, resource, "Ressursen ble ikke funnet.");
	},
});

export const getExternalPageById = query({
	args: {
		id: v.id("externalPages"),
	},
	handler: async (ctx, { id }) => {
		const page = await ctx.db.get(id);
		return await requireVisible(ctx, page, "Siden ble ikke funnet.");
	},
});

export const getFavorites = query({
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);
		const resources = await ctx.db
			.query("resources")
			.withIndex("by_favoriteAndUpdated", (q) => q.eq("favorite", true))
			.order("desc")
			.collect();

		if (await currentUserHasRole(ctx, editorRoles)) return resources;

		return resources.filter((resource) => resource.published);
	},
});

export const getAll = query({
	handler: async (ctx) => {
		const externalPages = await ctx.db.query("externalPages").collect();

		if (await currentUserHasRole(ctx, editorRoles)) return externalPages;

		return externalPages.filter((externalPage) => externalPage.published);
	},
});

export const getByIdentifier = query({
	args: {
		identifier: v.string(),
	},
	handler: async (ctx, { identifier }) => {
		const page = await ctx.db
			.query("externalPages")
			.withIndex("by_identifier", (q) => q.eq("identifier", identifier))
			.first();

		return await requireVisible(ctx, page, "Siden ble ikke funnet.");
	},
});
