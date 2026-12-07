import { ConvexError, v } from "convex/values";
import { query } from "../_generated/server";
import { currentUserHasRole, editorRoles, internalRoles, requireRole } from "../auth/accessRights";

/**
 * Fetches all resources grouped by tag alongside unpublished resources.
 *
 * Groups are a list rather than an object keyed by tag, since Convex only allows ASCII field names.
 *
 * @throws - An error if the caller does not have an internal role.
 * @returns {{ groupedByTag: { tag: string, resources: Doc<"resources">[] }[], unpublishedResources: Doc<"resources">[] }} - Published resources grouped by tag and the unpublished resources list.
 */
export const getAllGroupedByTag = query({
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);
		const resources = await ctx.db.query("resources").collect();

		const publishedResources = resources.filter((resource) => resource.published);
		const maySeeUnpublished = await currentUserHasRole(ctx, editorRoles);
		const unpublishedResources = maySeeUnpublished
			? resources.filter((resource) => !resource.published)
			: [];

		const resourcesByTag = new Map<string, typeof publishedResources>();
		for (const resource of publishedResources) {
			const tag = resource.tag || "uncategorized";
			const group = resourcesByTag.get(tag);
			if (group) {
				group.push(resource);
			} else {
				resourcesByTag.set(tag, [resource]);
			}
		}
		const groupedByTag = Array.from(resourcesByTag, ([tag, resources]) => ({ tag, resources }));

		return { groupedByTag, unpublishedResources };
	},
});

/**
 * Fetches a resource by id.
 *
 * @param {Id<"resources">} id - The id of the resource to fetch.
 *
 * @throws - An error if the caller does not have an internal role or the resource does not exist.
 * @returns {Doc<"resources">} - The matching resource document.
 */
export const getResourceById = query({
	args: { id: v.id("resources") },
	handler: async (ctx, args) => {
		await requireRole(ctx, internalRoles);
		const resource = await ctx.db.get(args.id);
		if (!resource) {
			throw new ConvexError("Ressursen ble ikke funnet.");
		}

		if (!resource.published && !(await currentUserHasRole(ctx, editorRoles))) {
			throw new ConvexError("Ressursen ble ikke funnet.");
		}

		return resource;
	},
});

/**
 * Fetches an external page by id.
 *
 * @param {Id<"externalPages">} id - The id of the external page to fetch.
 *
 * @throws - An error if the page does not exist.
 * @returns {Doc<"externalPages">} - The matching external page document.
 */
export const getExternalPageById = query({
	args: {
		id: v.id("externalPages"),
	},
	handler: async (ctx, { id }) => {
		const page = await ctx.db.get(id);
		if (!page) {
			throw new ConvexError("Siden ble ikke funnet.");
		}

		if (!page.published && !(await currentUserHasRole(ctx, editorRoles))) {
			throw new ConvexError("Siden ble ikke funnet.");
		}

		return page;
	},
});

/**
 * Fetches all favorite resources ordered by most recently updated.
 *
 * @throws - An error if the caller does not have an internal role.
 * @returns {Doc<"resources">[]} - The list of favorite resources.
 */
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

/**
 * Fetches all external pages.
 *
 * @returns {Doc<"externalPages">[]} - All external page documents.
 */
export const getAll = query({
	handler: async (ctx) => {
		const externalPages = await ctx.db.query("externalPages").collect();

		if (await currentUserHasRole(ctx, editorRoles)) return externalPages;

		return externalPages.filter((externalPage) => externalPage.published);
	},
});

/**
 * Fetches an external page by its identifier.
 *
 * @param {string} identifier - The identifier to look up.
 *
 * @throws - An error if the page does not exist.
 * @returns {Doc<"externalPages">} - The matching external page document.
 */
export const getByIdentifier = query({
	args: {
		identifier: v.string(),
	},
	handler: async (ctx, { identifier }) => {
		const page = await ctx.db
			.query("externalPages")
			.withIndex("by_identifier", (q) => q.eq("identifier", identifier))
			.first();

		if (!page) {
			throw new ConvexError("Siden ble ikke funnet.");
		}

		if (!page.published && !(await currentUserHasRole(ctx, editorRoles))) {
			throw new ConvexError("Siden ble ikke funnet.");
		}

		return page;
	},
});
