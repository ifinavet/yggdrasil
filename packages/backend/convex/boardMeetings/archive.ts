import { docUrl } from "@workspace/shared/constants";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../functions";
import { requireBoard } from "./access";
import type { Person } from "./schema";
import { secretaryNames } from "./secretaries";

const MAX_MEETINGS = 500;

const archivedRow = v.object({
	_id: v.id("boardMeetingArchive"),
	date: v.string(),
	secretary: v.optional(v.string()),
	chair: v.optional(v.string()),
	name: v.optional(v.string()),
	docUrl: v.string(),
});

const listPeople = new Intl.ListFormat("nb", { type: "conjunction" });

async function toRows(ctx: QueryCtx, meetings: readonly Doc<"boardMeetingArchive">[]) {
	const people = meetings.flatMap(({ secretaries = [], chairs = [] }) => [
		...secretaries,
		...chairs,
	]);
	const names = await secretaryNames(
		ctx,
		[],
		people.flatMap((person) => ("userId" in person ? person.userId : [])),
	);
	const label = (group: readonly Person[] = []) =>
		listPeople.format(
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
		docUrl: docUrl(docId),
	}));
}

async function newestFirst(ctx: QueryCtx) {
	return await ctx.db
		.query("boardMeetingArchive")
		.withIndex("by_date")
		.order("desc")
		.take(MAX_MEETINGS);
}

export async function latestArchived(ctx: QueryCtx) {
	return await ctx.db.query("boardMeetingArchive").withIndex("by_date").order("desc").first();
}

export const list = query({
	args: {},
	returns: v.array(archivedRow),
	handler: async (ctx) => {
		await requireBoard(ctx);
		return await toRows(ctx, await newestFirst(ctx));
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
