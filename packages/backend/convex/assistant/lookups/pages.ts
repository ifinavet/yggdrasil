import { matchesSearch } from "@workspace/shared/utils";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { ActionCtx } from "../../functions";
import { formatHtml } from "../actions/targets";
import { defineLookup, type Found, type Lookup } from "./define";

const MAX_WHOLE = 3;
const PAGES_PATH = "/pages";
const RESOURCES_PATH = "/resources";

async function loadPages(ctx: ActionCtx) {
	const [webPages, { unpublishedResources }] = await Promise.all([
		ctx.runQuery(api.pages.queries.getAll, {}),
		ctx.runQuery(api.pages.queries.getAllGroupedByTag, {}),
	]);
	return { webPages, drafts: unpublishedResources };
}

const hasDraft = (rows: readonly { published: boolean }[]) =>
	rows.some(({ published }) => !published);

async function listPages(ctx: ActionCtx): Promise<Found[]> {
	const { webPages, drafts } = await loadPages(ctx);
	return [
		{
			title: "Sider på ifinavet.no",
			path: PAGES_PATH,
			isRestricted: hasDraft(webPages),
			data: webPages.map((page) => pick(page, ["title", "published"])),
		},
		...(drafts.length > 0
			? [
					{
						title: "Utkast i Ressurser",
						path: RESOURCES_PATH,
						isRestricted: true,
						data: drafts.map((draft) => pick(draft, ["title", "excerpt", "tag", "owner"])),
					},
				]
			: []),
	];
}

async function findPages(ctx: ActionCtx, title: string): Promise<Found[]> {
	const { webPages, drafts } = await loadPages(ctx);
	const matches = [
		...webPages.map((page) => ({ page, path: PAGES_PATH, details: {} })),
		...drafts.map((page) => ({
			page,
			path: RESOURCES_PATH,
			details: pick(page, ["excerpt", "tag", "owner"]),
		})),
	].filter(({ page }) => matchesSearch([page.title], title));
	return matches.slice(0, MAX_WHOLE).map(({ page, path, details }) => ({
		title: page.title,
		path: `${path}/${page._id}`,
		isRestricted: !page.published,
		data: { ...details, published: page.published, text: formatHtml(page.content) },
	}));
}

export const pages: Lookup = defineLookup({
	description:
		"Hent sidene på ifinavet.no og artiklene i Ressurser som ikke er publisert. Med title får du hele teksten. Bruk det før du endrer en side eller et utkast. Publiserte artikler leser du med read_document. Bare de som kan redigere, ser det som ikke er publisert.",
	input: z.object({
		title: z.string().trim().min(1).max(200).optional().describe("Ord fra tittelen."),
	}),
	find: (ctx, { title }) => (title ? findPages(ctx, title) : listPages(ctx)),
});
