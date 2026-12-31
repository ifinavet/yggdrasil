import { toPlainText } from "@react-email/render";
import { DATE_PATTERNS, formatDay, formatOsloDate, getOsloDay } from "@workspace/shared/time";
import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalQuery, type QueryCtx } from "../functions";
import { getBifrostOrigin } from "../lib/origins";
import { formatFullName } from "../users/names";
import { loadBoard } from "../users/organization/queries";
import { getText } from "./documents";
import { area, sourceFields } from "./schema";
import { AREAS, type Area } from "./scope";

const RESOURCES = "Ressurser i Bifrost";
const MAX_SEARCH_WORDS = 16;
const HITS_PER_QUERY = 8;
const MAX_HITS = 12;
const MAX_LISTED_DOCUMENTS = 150;
const SNIPPET_LENGTH = 600;
const RANK_OFFSET = 10;
const RESOURCE_WEIGHT = 1.5;
const WORDS_WEIGHT = 0.8;

const entry = v.object({ ...sourceFields, key: v.string(), text: v.optional(v.string()) });
export type Entry = Infer<typeof entry>;

const formatDate = (timestamp: number) => formatOsloDate(timestamp, DATE_PATTERNS.numericDate);
const describeChange = (timestamp: number) => `sist endret ${formatDate(timestamp)}`;

function describeDocument(row: Doc<"assistantDocuments">): Entry {
	const meeting = row.meetingDate && `møte ${formatDay(row.meetingDate, "numeric")}`;
	return {
		key: row._id,
		title: row.title,
		url: row.url,
		detail: [AREAS[row.area], row.path, meeting, describeChange(row.modifiedAt)]
			.filter(Boolean)
			.join(", "),
	};
}

function describeResource(row: Doc<"resources">): Entry {
	return {
		key: row._id,
		title: row.title,
		url: `${getBifrostOrigin()}/resources/${row._id}`,
		detail: [
			RESOURCES,
			row.owner && `ansvarlig ${row.owner}`,
			row.reviewedAt && `gjennomgått ${formatDate(row.reviewedAt)}`,
			describeChange(row.updatedAt),
		]
			.filter(Boolean)
			.join(", "),
	};
}

export const splitWords = (text: string): string[] =>
	text.toLocaleLowerCase("nb").match(/[\p{L}\p{N}]+/gu) ?? [];

const getSearchWords = (query: string) => splitWords(query).slice(0, MAX_SEARCH_WORDS);

function getSnippet(text: string, query: string) {
	const lower = text.toLocaleLowerCase("nb");
	const longestFirst = getSearchWords(query).sort((a, b) => b.length - a.length);
	const matchIndex =
		longestFirst.map((word) => lower.indexOf(word)).find((index) => index >= 0) ?? 0;
	const start = Math.max(0, matchIndex - SNIPPET_LENGTH / 3);
	return text.slice(start, start + SNIPPET_LENGTH).trim();
}

const DOCUMENT_FIELDS = [
	{ field: "content", weight: 1 },
	{ field: "words", weight: WORDS_WEIGHT },
] as const;

async function searchDocuments(
	ctx: QueryCtx,
	field: (typeof DOCUMENT_FIELDS)[number]["field"],
	query: string,
	areaFilter?: Doc<"assistantTexts">["area"],
) {
	const texts = await ctx.db
		.query("assistantTexts")
		.withSearchIndex(`search_${field}`, (q) => {
			const search = q.search(field, query);
			return areaFilter ? search.eq("area", areaFilter) : search;
		})
		.take(HITS_PER_QUERY);
	return await Promise.all(
		texts.map(async ({ documentId, content }) => {
			const row = await ctx.db.get(documentId);
			return row && { ...describeDocument(row), text: getSnippet(content, query) };
		}),
	);
}

async function searchResources(ctx: QueryCtx, query: string) {
	const rows = await ctx.db
		.query("resources")
		.withSearchIndex("search_content", (q) => q.search("content", query).eq("published", true))
		.take(HITS_PER_QUERY);
	return rows.map((row) => ({
		...describeResource(row),
		text: getSnippet(toPlainText(row.content), query),
	}));
}

type Hit = { foundEntry: Entry; score: number };

function selectBestHits(lists: readonly { entries: (Entry | null)[]; weight: number }[]) {
	const hits = new Map<string, Hit>();
	for (const { entries, weight } of lists)
		for (const [rank, foundEntry] of entries.entries()) {
			if (!foundEntry) continue;
			const score = weight / (RANK_OFFSET + rank);
			if (score > (hits.get(foundEntry.key)?.score ?? 0))
				hits.set(foundEntry.key, { foundEntry, score });
		}
	return [...hits.values()];
}

export const search = internalQuery({
	args: { queries: v.array(v.string()), area: v.optional(area) },
	returns: v.array(entry),
	handler: async (ctx, args) => {
		const queries = args.queries.map((query) => getSearchWords(query).join(" ")).filter(Boolean);
		const results = await Promise.all(
			queries.map((query) =>
				Promise.all([
					...DOCUMENT_FIELDS.map(async ({ field, weight }) => ({
						entries: await searchDocuments(ctx, field, query, args.area),
						weight,
					})),
					searchResources(ctx, query).then((entries) => ({ entries, weight: RESOURCE_WEIGHT })),
				]),
			),
		);
		const hits = new Map<string, Hit>();
		for (const { foundEntry, score } of results.flatMap(selectBestHits)) {
			const hit = hits.get(foundEntry.key) ?? { foundEntry, score: 0 };
			hits.set(foundEntry.key, { ...hit, score: hit.score + score });
		}
		return [...hits.values()]
			.sort((a, b) => b.score - a.score)
			.slice(0, MAX_HITS)
			.map(({ foundEntry }) => foundEntry);
	},
});

const getDocumentDay = (row: Doc<"assistantDocuments">) =>
	row.meetingDate ?? getOsloDay(row.modifiedAt);

export async function listAreaDocuments(ctx: QueryCtx, area: Area) {
	const rows = await ctx.db
		.query("assistantDocuments")
		.withIndex("by_area_and_modifiedAt", (q) => q.eq("area", area))
		.order("desc")
		.collect();
	return rows
		.filter(({ hasText }) => hasText)
		.sort((a, b) => getDocumentDay(b).localeCompare(getDocumentDay(a)));
}

export async function listPublishedResources(ctx: QueryCtx) {
	const resources = await ctx.db.query("resources").collect();
	return resources.filter(({ published }) => published).sort((a, b) => b.updatedAt - a.updatedAt);
}

export const list = internalQuery({
	args: { area: v.optional(area) },
	returns: v.array(entry),
	handler: async (ctx, args) => {
		if (!args.area) {
			const resources = await listPublishedResources(ctx);
			return resources.slice(0, MAX_LISTED_DOCUMENTS).map(describeResource);
		}
		const documents = await listAreaDocuments(ctx, args.area);
		return documents.slice(0, MAX_LISTED_DOCUMENTS).map(describeDocument);
	},
});

async function findDocument(ctx: QueryCtx, key: string) {
	const id = ctx.db.normalizeId("assistantDocuments", key);
	if (id) return await ctx.db.get(id);
	return await ctx.db
		.query("assistantDocuments")
		.withIndex("by_driveId", (q) => q.eq("driveId", key))
		.first();
}

export const read = internalQuery({
	args: { key: v.string() },
	returns: v.union(v.null(), entry),
	handler: async (ctx, { key }) => {
		const row = await findDocument(ctx, key);
		if (row) {
			const text = await getText(ctx, row._id);
			return text && { ...describeDocument(row), text: text.content };
		}
		const resourceId = ctx.db.normalizeId("resources", key);
		const resource = resourceId && (await ctx.db.get(resourceId));
		if (!resource?.published) return null;
		return { ...describeResource(resource), text: toPlainText(resource.content) };
	},
});

export const organization = internalQuery({
	args: {},
	returns: v.object({
		internals: v.number(),
		board: v.array(
			v.object({
				position: v.string(),
				name: v.optional(v.string()),
				email: v.optional(v.string()),
			}),
		),
		groups: v.array(
			v.object({
				name: v.string(),
				description: v.string(),
				email: v.optional(v.string()),
				internals: v.number(),
			}),
		),
	}),
	handler: async (ctx) => {
		const [internals, board, groups] = await Promise.all([
			ctx.db.query("internals").collect(),
			loadBoard(ctx),
			ctx.db.query("internalGroups").collect(),
		]);
		return {
			internals: internals.length,
			board: board.map(({ user, position }) => ({
				position: position.name,
				name: user ? formatFullName(user) : undefined,
				email: position.email,
			})),
			groups: groups.map(({ _id, name, description, email }) => ({
				name,
				description,
				email,
				internals: internals.filter(({ groupId }) => groupId === _id).length,
			})),
		};
	},
});
