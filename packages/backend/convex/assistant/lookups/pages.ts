import { matchesSearch } from "@workspace/shared/utils";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import type { ActionCtx } from "../../functions";
import { getMidgardOrigin } from "../../lib/origins";
import { formatHtml } from "../actions/targets";
import { defineLookup, type Lookup, type LookupResult } from "./define";

const MAX_WHOLE = 3;
const PAGES_PATH = "/pages";
const RESOURCES_PATH = "/resources";

async function loadPages(ctx: ActionCtx, isChannel: boolean) {
	const [webPages, { unpublishedResources }] = await Promise.all([
		ctx.runQuery(api.pages.queries.getAll, {}),
		ctx.runQuery(api.pages.queries.getAllGroupedByTag, {}),
	]);
	return isChannel
		? { webPages: webPages.filter(({ published }) => published), drafts: [] }
		: { webPages, drafts: unpublishedResources };
}

const getPagePath = ({ _id, identifier, published }: Doc<"externalPages">) =>
	published ? `${getMidgardOrigin()}/info/${identifier}` : `${PAGES_PATH}/${_id}`;

const hasDraft = (rows: readonly { published: boolean }[]) =>
	rows.some(({ published }) => !published);

async function listPages(ctx: ActionCtx, isChannel: boolean): Promise<LookupResult[]> {
	const { webPages, drafts } = await loadPages(ctx, isChannel);
	return [
		{
			title: "Sider på ifinavet.no",
			path: getMidgardOrigin(),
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

async function findPages(
	ctx: ActionCtx,
	title: string,
	isChannel: boolean,
): Promise<LookupResult[]> {
	const { webPages, drafts } = await loadPages(ctx, isChannel);
	const matches = [
		...webPages.map((page) => ({ page, path: getPagePath(page), details: {} })),
		...drafts.map((page) => ({
			page,
			path: `${RESOURCES_PATH}/${page._id}`,
			details: pick(page, ["excerpt", "tag", "owner"]),
		})),
	].filter(({ page }) => matchesSearch([page.title], title));
	return matches.slice(0, MAX_WHOLE).map(({ page, path, details }) => ({
		title: page.title,
		path,
		isRestricted: !page.published,
		data: { ...details, published: page.published, text: formatHtml(page.content) },
	}));
}

export const pages: Lookup = defineLookup({
	description:
		"Hent sidene på ifinavet.no og artiklene i Ressurser som ikke er publisert. Med title får du hele teksten. Bruk det før du endrer en side eller et utkast. Publiserte artikler leser du med read_document. Bare de som kan redigere, ser det som ikke er publisert, og aldri i en kanal.",
	input: z.object({
		title: z.string().trim().min(1).max(200).optional().describe("Ord fra tittelen."),
	}),
	find: (ctx, { title }, isChannel) =>
		title ? findPages(ctx, title, isChannel) : listPages(ctx, isChannel),
});
