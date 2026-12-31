import { renderMarkdown } from "@workspace/shared/markdown";
import { resourceSchema } from "@workspace/shared/resources";
import { buildNameKey } from "@workspace/shared/utils";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { editorRoles, hasUserRole } from "../../auth/accessRights";
import type { MutationCtx, QueryCtx } from "../../functions";
import { type Action, defineAction, getChange, listValues, requireNameMatch } from "./define";
import { buildArticleInput, createTextActions, textInput } from "./richText";
import { getPublishState } from "./targets";

const PLACE = "Ressurser";
const isAllowed = (ctx: QueryCtx, userId: Id<"users">) => hasUserRole(ctx, userId, editorRoles);

const { title, excerpt, tag, owner } = resourceSchema.shape;
const articleInput = buildArticleInput(PLACE);
const titleInput = z.string().trim().pipe(title);
const excerptInput = z
	.string()
	.trim()
	.pipe(excerpt)
	.describe("Én setning om hva artikkelen handler om, 10 til 200 tegn.");
const folderInput = z.string().trim().pipe(tag).describe("Mappen artikkelen ligger i.");
const ownerInput = z
	.string()
	.trim()
	.min(1)
	.pipe(owner)
	.describe("Den som har ansvar for artikkelen.");

const getArticlePath = ({ _id }: Doc<"resources">) => `/resources/${_id}`;

async function findArticle(ctx: MutationCtx, title: string) {
	return requireNameMatch(
		await ctx.db.query("resources").collect(),
		(resource) => resource.title,
		title,
		"Fant ikke artikkelen. Se titlene i list_documents uten område.",
	);
}

async function resolveFolder(ctx: QueryCtx, name: string) {
	const resources = await ctx.db.query("resources").collect();
	const folder = resources.find((row) => row.tag && buildNameKey(row.tag) === buildNameKey(name));
	return folder?.tag
		? { tag: folder.tag, label: folder.tag }
		: { tag: name, label: `${name} (ny mappe)` };
}

const saveArticle = (
	ctx: MutationCtx,
	resource: Doc<"resources">,
	changes: Partial<
		Pick<Doc<"resources">, "title" | "excerpt" | "content" | "tag" | "owner" | "published">
	>,
): Promise<unknown> =>
	ctx.runMutation(api.pages.mutations.updateResource, {
		id: resource._id,
		title: resource.title,
		excerpt: resource.excerpt,
		content: resource.content,
		tag: resource.tag,
		owner: resource.owner,
		icon: resource.icon ?? "pencil",
		published: resource.published,
		...changes,
	});

export const { replaceText, addText } = createTextActions({
	place: PLACE,
	advice: "Les artikkelen med read_document først.",
	isAllowed,
	findArticle,
	getPath: getArticlePath,
	saveContent: (ctx, resource, content) => saveArticle(ctx, resource, { content }),
});

export const create: Action = defineAction({
	description:
		"Skriv en ny artikkel i Ressurser. Den lagres som et utkast, med mindre brukeren ber om at den publiseres.",
	input: z.object({
		title: titleInput,
		excerpt: excerptInput,
		text: textInput,
		folder: folderInput,
		isPublished: z.boolean().default(false),
	}),
	isAllowed,
	plan: async (ctx, { title, excerpt, text, folder, isPublished }) => {
		const { tag, label } = await resolveFolder(ctx, folder);
		return {
			title: isPublished ? "Publiser ny artikkel i Ressurser" : "Nytt utkast i Ressurser",
			changes: listValues({ Tittel: title, Sammendrag: excerpt, Mappe: label, Innhold: text }),
			path: "/resources",
			save: () =>
				ctx.runMutation(api.pages.mutations.createResource, {
					title,
					excerpt,
					content: renderMarkdown(text),
					tag,
					icon: "pencil",
					published: isPublished,
				}),
		};
	},
});

export const update: Action = defineAction({
	description:
		"Endre tittel, sammendrag, mappe eller ansvarlig på en artikkel i Ressurser. Ta bare med det som skal endres.",
	input: z.object({
		article: articleInput,
		title: titleInput.optional(),
		excerpt: excerptInput.optional(),
		folder: folderInput.optional(),
		owner: ownerInput.optional(),
	}),
	isAllowed,
	plan: async (ctx, { article, folder, ...edits }) => {
		const resource = await findArticle(ctx, article);
		const { title, excerpt, owner } = { ...resource, ...edits };
		const { tag, label } = folder
			? await resolveFolder(ctx, folder)
			: { tag: resource.tag, label: resource.tag };
		return {
			title: `Endre ${resource.title}`,
			changes: [
				...getChange("Tittel", resource.title, title),
				...getChange("Sammendrag", resource.excerpt, excerpt),
				...getChange("Mappe", resource.tag, label),
				...getChange("Ansvarlig", resource.owner, owner),
			],
			path: getArticlePath(resource),
			save: () => saveArticle(ctx, resource, { title, excerpt, tag, owner }),
		};
	},
});

export const setPublished: Action = defineAction({
	description: "Publiser eller avpubliser en artikkel i Ressurser.",
	input: z.object({ article: articleInput, isPublished: z.boolean() }),
	isAllowed,
	plan: async (ctx, { article, isPublished }) => {
		const resource = await findArticle(ctx, article);
		return {
			...getPublishState(resource, isPublished),
			path: getArticlePath(resource),
			save: () => saveArticle(ctx, resource, { published: isPublished }),
		};
	},
});
