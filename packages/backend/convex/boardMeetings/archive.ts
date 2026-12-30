import { buildDocUrl } from "@workspace/shared/constants";
import { formatList } from "@workspace/shared/utils";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../functions";
import { requireBoard } from "./access";
import type { Person } from "./schema";
import { loadSecretaryNames } from "./secretaries";

const MAX_MEETINGS = 500;

const archivedRow = v.object({
	_id: v.id("boardMeetingArchive"),
	date: v.string(),
	secretary: v.optional(v.string()),
	chair: v.optional(v.string()),
	name: v.optional(v.string()),
	docUrl: v.string(),
});

async function toRows(ctx: QueryCtx, meetings: readonly Doc<"boardMeetingArchive">[]) {
	const people = meetings.flatMap(({ secretaries = [], chairs = [] }) => [
		...secretaries,
		...chairs,
	]);
	const names = await loadSecretaryNames(
		ctx,
		[],
		people.flatMap((person) => ("userId" in person ? person.userId : [])),
	);
	const label = (group: readonly Person[] = []) =>
		formatList(
			group.flatMap((person) =>
				"userId" in person ? (names.get(person.userId) ?? []) : person.name,
			),
		) || undefined;
	return meetings.map(({ _id, date, docId, name, secretaries, chairs }) => ({
		_id,
		date,
		name,
		secretary: label(secretaries),
		chair: label(chairs),
		docUrl: buildDocUrl(docId),
	}));
}

async function listArchivedMeetings(ctx: QueryCtx) {
	return await ctx.db
		.query("boardMeetingArchive")
		.withIndex("by_date")
		.order("desc")
		.take(MAX_MEETINGS);
}

export async function findLatestArchived(ctx: QueryCtx) {
	return await ctx.db.query("boardMeetingArchive").withIndex("by_date").order("desc").first();
}

export const list = query({
	args: {},
	returns: v.array(archivedRow),
	handler: async (ctx) => {
		await requireBoard(ctx);
		return await toRows(ctx, await listArchivedMeetings(ctx));
	},
});

export const get = query({
	args: { archiveId: v.string() },
	returns: v.union(v.null(), archivedRow),
	handler: async (ctx, args) => {
		await requireBoard(ctx);
		const archiveId = ctx.db.normalizeId("boardMeetingArchive", args.archiveId);
		const meeting = archiveId && (await ctx.db.get(archiveId));
		return meeting ? ((await toRows(ctx, [meeting]))[0] ?? null) : null;
	},
});
