import { escapeHtml, renderMarkdown, unescapeHtml } from "@workspace/shared/markdown";
import { matchesSearch } from "@workspace/shared/utils";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { editorRoles, userHasRole } from "../../auth/accessRights";
import type { MutationCtx, QueryCtx } from "../../functions";
import { type Action, defineAction, requireMatch } from "./define";

const TAG = /(<[^<>]*>)/;
const SECTION = /(?=<h[1-6][\s>])/;
const HEADING = /^<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/;

const isAllowed = (ctx: QueryCtx, userId: Id<"users">) => userHasRole(ctx, userId, editorRoles);

const articleInput = z
	.string()
	.trim()
	.min(1)
	.max(200)
	.describe("Tittelen på artikkelen i Ressurser.");
const textInput = z.string().trim().min(1).max(10_000).describe("Teksten i markdown.");

const getHeadingText = (section: string) =>
	unescapeHtml(
		(HEADING.exec(section)?.[1] ?? "")
			.split(TAG)
			.filter((part) => !TAG.test(part))
			.join(""),
	).trim();

async function findArticle(ctx: MutationCtx, title: string) {
	const resources = await ctx.db.query("resources").collect();
	const exactMatches = resources.filter((resource) => resource.title === title);
	return requireMatch(
		exactMatches.length > 0
			? exactMatches
			: resources.filter((row) => matchesSearch([row.title], title)),
		(resource) => resource.title,
		"Fant ikke artikkelen. Se titlene i list_documents uten område.",
	);
}

function replaceHtmlText(html: string, oldText: string, newText: string) {
	const parts = html
		.split(TAG)
		.map((part) => (TAG.test(part) ? { html: part } : { html: part, text: unescapeHtml(part) }));
	const matchIndexes = parts.flatMap(({ text = "" }, index) =>
		text
			.split(oldText)
			.slice(1)
			.map(() => index),
	);
	const [index] = matchIndexes;
	if (index === undefined)
		throw new ConvexError(
			"Fant ikke teksten i artikkelen. Gjengi den tegn for tegn, og velg et kort utdrag uten linjeskift, lenker eller utheving.",
		);
	if (matchIndexes.length > 1)
		throw new ConvexError("Teksten står flere steder. Ta med mer av setningen rundt.");
	return parts
		.map(({ html, text = "" }, partIndex) =>
			partIndex === index ? escapeHtml(text.split(oldText).join(newText)) : html,
		)
		.join("");
}

function insertSectionText(html: string, addedHtml: string, heading?: string) {
	if (!heading) return html + addedHtml;
	const sections = html.split(SECTION);
	const headingKey = heading.toLocaleLowerCase("nb");
	const index = sections.findIndex(
		(section) => getHeadingText(section).toLocaleLowerCase("nb") === headingKey,
	);
	if (index < 0)
		throw new ConvexError(
			`Fant ikke overskriften. Artikkelen har: ${sections.map(getHeadingText).filter(Boolean).join(", ") || "ingen overskrifter"}.`,
		);
	return sections
		.map((section, sectionIndex) => (sectionIndex === index ? section + addedHtml : section))
		.join("");
}

function planUpdate(ctx: MutationCtx, resource: Doc<"resources">, content: string) {
	return {
		title: `Endre ${resource.title}`,
		path: `/resources/${resource._id}`,
		save: () =>
			ctx.runMutation(api.pages.mutations.updateResource, {
				id: resource._id,
				title: resource.title,
				excerpt: resource.excerpt,
				content,
				tag: resource.tag,
				owner: resource.owner,
				icon: resource.icon ?? "pencil",
				published: resource.published,
			}),
	};
}

export const replaceText: Action = defineAction({
	description:
		"Rett eller bytt ut tekst i en artikkel i Ressurser. Les artikkelen med read_document først.",
	input: z.object({
		article: articleInput,
		oldText: z.string().trim().min(1).max(2000).describe("Teksten som står der nå, tegn for tegn."),
		newText: z.string().trim().min(1).max(2000).describe("Ren tekst som skal stå i stedet."),
	}),
	isAllowed,
	plan: async (ctx, { article, oldText, newText }) => {
		const resource = await findArticle(ctx, article);
		const content = replaceHtmlText(resource.content, oldText, newText);
		return {
			...planUpdate(ctx, resource, content),
			changes: oldText === newText ? [] : [{ label: "Tekst", from: oldText, to: newText }],
		};
	},
});

export const addText: Action = defineAction({
	description:
		"Legg til tekst i en artikkel i Ressurser, til slutt eller under en overskrift. Les artikkelen med read_document først.",
	input: z.object({
		article: articleInput,
		text: textInput,
		heading: z
			.string()
			.trim()
			.min(1)
			.max(200)
			.optional()
			.describe("Overskriften teksten skal stå under. Uten den havner teksten til slutt."),
	}),
	isAllowed,
	plan: async (ctx, { article, text, heading }) => {
		const resource = await findArticle(ctx, article);
		const content = insertSectionText(resource.content, renderMarkdown(text), heading);
		return {
			...planUpdate(ctx, resource, content),
			title: heading
				? `Legg til under ${heading} i ${resource.title}`
				: `Legg til i ${resource.title}`,
			changes: [{ label: "Tekst", to: text }],
		};
	},
});

export const create: Action = defineAction({
	description: "Skriv en ny artikkel i Ressurser. Den lagres som et utkast som ikke er publisert.",
	input: z.object({
		title: z.string().trim().min(2).max(80),
		excerpt: z
			.string()
			.trim()
			.min(10)
			.max(200)
			.describe("Én setning om hva artikkelen handler om."),
		text: textInput,
		tag: z.string().trim().min(1).max(100).optional().describe("Kategorien artikkelen står under."),
	}),
	isAllowed,
	plan: (ctx, { title, excerpt, text, tag }) => ({
		title: "Nytt utkast i Ressurser",
		changes: [
			{ label: "Tittel", to: title },
			{ label: "Sammendrag", to: excerpt },
			...(tag ? [{ label: "Tag", to: `Tag: ${tag}` }] : []),
			{ label: "Innhold", to: text },
		],
		path: "/resources",
		save: () =>
			ctx.runMutation(api.pages.mutations.createResource, {
				title,
				excerpt,
				content: renderMarkdown(text),
				tag,
				icon: "pencil",
				published: false,
			}),
	}),
});
