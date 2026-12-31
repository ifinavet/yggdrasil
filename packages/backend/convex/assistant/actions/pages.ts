import { renderMarkdown } from "@workspace/shared/markdown";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { editorRoles, hasUserRole } from "../../auth/accessRights";
import type { MutationCtx, QueryCtx } from "../../functions";
import {
	type Action,
	buildTextInput,
	defineAction,
	getChange,
	listValues,
	requireNameMatch,
} from "./define";
import { buildArticleInput, createTextActions, textInput } from "./richText";
import { getPublishState } from "./targets";

const PLACE = "sidene på ifinavet.no";
const isAllowed = (ctx: QueryCtx, userId: Id<"users">) => hasUserRole(ctx, userId, editorRoles);

const articleInput = buildArticleInput(PLACE);
const titleInput = buildTextInput(100).describe("Tittelen, som også blir adressen til siden.");

const getPagePath = ({ _id }: Doc<"externalPages">) => `/pages/${_id}`;

async function findPage(ctx: MutationCtx, title: string) {
	const pages = await ctx.db.query("externalPages").collect();
	return requireNameMatch(
		pages,
		(page) => page.title,
		title,
		`Fant ikke siden. Sidene er ${pages.map((page) => page.title).join(", ")}.`,
	);
}

const savePage = (
	ctx: MutationCtx,
	{ _id, title, content, published }: Doc<"externalPages">,
	changes: Partial<Pick<Doc<"externalPages">, "title" | "content" | "published">>,
): Promise<unknown> =>
	ctx.runMutation(api.pages.mutations.updateExternalPage, {
		id: _id,
		title,
		content,
		published,
		...changes,
	});

export const { replaceText, addText } = createTextActions({
	place: PLACE,
	advice: "Finner du ikke teksten, får du hele siden tilbake og kan prøve igjen.",
	isAllowed,
	findArticle: findPage,
	getPath: getPagePath,
	saveContent: (ctx, page, content) => savePage(ctx, page, { content }),
});

export const create: Action = defineAction({
	description:
		"Skriv en ny side på ifinavet.no. Den lagres som et utkast, med mindre brukeren ber om at den publiseres.",
	input: z.object({ title: titleInput, text: textInput, isPublished: z.boolean().default(false) }),
	isAllowed,
	plan: (ctx, { title, text, isPublished }) => ({
		title: isPublished ? "Publiser ny side på ifinavet.no" : "Nytt utkast til side på ifinavet.no",
		changes: listValues({ Tittel: title, Innhold: text }),
		path: "/pages",
		save: () =>
			ctx.runMutation(api.pages.mutations.createExternalPage, {
				title,
				content: renderMarkdown(text),
				published: isPublished,
			}),
	}),
});

export const rename: Action = defineAction({
	description: "Gi en side på ifinavet.no ny tittel. Da endres også adressen til siden.",
	input: z.object({ article: articleInput, title: titleInput }),
	isAllowed,
	plan: async (ctx, { article, title }) => {
		const page = await findPage(ctx, article);
		return {
			title: `Bytt tittel og adresse på ${page.title}`,
			changes: getChange("Tittel", page.title, title),
			path: getPagePath(page),
			save: () => savePage(ctx, page, { title }),
		};
	},
});

export const setPublished: Action = defineAction({
	description: "Publiser eller avpubliser en side på ifinavet.no.",
	input: z.object({ article: articleInput, isPublished: z.boolean() }),
	isAllowed,
	plan: async (ctx, { article, isPublished }) => {
		const page = await findPage(ctx, article);
		return {
			...getPublishState(page, isPublished),
			path: getPagePath(page),
			save: () => savePage(ctx, page, { published: isPublished }),
		};
	},
});
