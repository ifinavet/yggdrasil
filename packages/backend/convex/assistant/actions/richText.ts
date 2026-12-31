import { escapeHtml, renderMarkdown, unescapeHtml } from "@workspace/shared/markdown";
import { ConvexError } from "convex/values";
import { z } from "zod";
import type { MutationCtx } from "../../functions";
import { type Action, buildTextInput, defineAction } from "./define";
import { formatHtml } from "./targets";

const MAX_QUOTED_LENGTH = 10_000;
const TAG = /(<[^<>]*>)/;
const CHARACTER = /&(?:amp|lt|gt|quot|#39|nbsp);|[\s\S]/g;
const SECTION = /(?=<h[1-6][\s>])/;
const HEADING = /^<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/;

type Article = { title: string; content: string };

type ArticleSource<Row extends Article> = {
	areaName: string;
	advice: string;
	isAllowed: Parameters<typeof defineAction>[0]["isAllowed"];
	findArticle: (ctx: MutationCtx, title: string) => Promise<Row>;
	getPath: (row: Row) => string;
	saveContent: (ctx: MutationCtx, row: Row, content: string) => Promise<unknown>;
};

export const textInput = buildTextInput(10_000).describe("Teksten i markdown.");

export const buildArticleInput = (areaName: string) =>
	buildTextInput(200).describe(`Tittelen på artikkelen i ${areaName}.`);

const getHeadingText = (section: string) =>
	unescapeHtml(
		(HEADING.exec(section)?.[1] ?? "")
			.split(TAG)
			.filter((part) => !TAG.test(part))
			.join(""),
	).trim();

function replaceNodeText(html: string, oldText: string, newText: string) {
	const characters = (html.match(CHARACTER) ?? []).map((source) => ({
		source,
		text: unescapeHtml(source),
	}));
	const start = characters
		.map(({ text }) => text)
		.join("")
		.indexOf(oldText);
	const sources = characters.map(({ source }) => source);
	sources.splice(start, oldText.length, escapeHtml(newText));
	return sources.join("");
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
			`Fant ikke teksten i artikkelen. Gjengi den tegn for tegn, og velg et kort utdrag uten linjeskift, lenker eller utheving.\n\nTeksten er nå:\n${formatHtml(html).slice(0, MAX_QUOTED_LENGTH)}`,
		);
	if (matchIndexes.length > 1)
		throw new ConvexError("Teksten står flere steder. Ta med mer av setningen rundt.");
	return parts
		.map(({ html }, partIndex) =>
			partIndex === index ? replaceNodeText(html, oldText, newText) : html,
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

export function createTextActions<Row extends Article>({
	areaName,
	advice,
	isAllowed,
	findArticle,
	getPath,
	saveContent,
}: ArticleSource<Row>): Record<"replaceText" | "addText", Action> {
	const articleInput = buildArticleInput(areaName);
	return {
		replaceText: defineAction({
			description: `Rett eller bytt ut tekst i en artikkel i ${areaName}. ${advice}`,
			input: z.object({
				article: articleInput,
				oldText: buildTextInput(2000).describe("Teksten som står der nå, tegn for tegn."),
				newText: buildTextInput(2000).describe("Ren tekst som skal stå i stedet."),
			}),
			isAllowed,
			plan: async (ctx, { article, oldText, newText }) => {
				const row = await findArticle(ctx, article);
				const content = replaceHtmlText(row.content, oldText, newText);
				return {
					title: `Endre ${row.title}`,
					changes: oldText === newText ? [] : [{ label: "Tekst", from: oldText, to: newText }],
					path: getPath(row),
					save: () => saveContent(ctx, row, content),
				};
			},
		}),
		addText: defineAction({
			description: `Legg til tekst i en artikkel i ${areaName}, til slutt eller under en overskrift. ${advice}`,
			input: z.object({
				article: articleInput,
				text: textInput,
				heading: buildTextInput(200)
					.optional()
					.describe("Overskriften teksten skal stå under. Uten den havner teksten til slutt."),
			}),
			isAllowed,
			plan: async (ctx, { article, text, heading }) => {
				const row = await findArticle(ctx, article);
				const content = insertSectionText(row.content, renderMarkdown(text), heading);
				return {
					title: heading ? `Legg til under ${heading} i ${row.title}` : `Legg til i ${row.title}`,
					changes: [{ label: "Tekst", to: text }],
					path: getPath(row),
					save: () => saveContent(ctx, row, content),
				};
			},
		}),
	};
}
