import { archivedMeetingsSchema, MAX_ARCHIVED_MEETINGS } from "@workspace/shared/board-meetings";
import { docUrl } from "@workspace/shared/constants";
import { osloToday } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation, type QueryCtx, query } from "../functions";
import { parseOrThrow } from "../lib/validators";
import { requireBoard } from "./access";
import { archiveFields } from "./schema";

const { docId: _docId, ...shownFields } = archiveFields;
const archivedRow = v.object({
	_id: v.id("boardMeetingArchive"),
	...shownFields,
	docUrl: v.string(),
});

function toRow({ _id, _creationTime, docId, ...fields }: Doc<"boardMeetingArchive">) {
	return { _id, ...fields, docUrl: docUrl(docId) };
}

async function newestFirst(ctx: QueryCtx) {
	return await ctx.db
		.query("boardMeetingArchive")
		.withIndex("by_date")
		.order("desc")
		.take(MAX_ARCHIVED_MEETINGS);
}

export async function latestArchived(ctx: QueryCtx) {
	return await ctx.db.query("boardMeetingArchive").withIndex("by_date").order("desc").first();
}

export const list = query({
	args: {},
	returns: v.array(archivedRow),
	handler: async (ctx) => {
		await requireBoard(ctx);
		return (await newestFirst(ctx)).map(toRow);
	},
});

export const get = query({
	args: { archiveId: v.string() },
	returns: v.union(v.null(), archivedRow),
	handler: async (ctx, args) => {
		await requireBoard(ctx);
		const archiveId = ctx.db.normalizeId("boardMeetingArchive", args.archiveId);
		const meeting = archiveId && (await ctx.db.get(archiveId));
		return meeting ? toRow(meeting) : null;
	},
});

export const add = mutation({
	args: { meetings: v.array(v.object(archiveFields)) },
	returns: v.object({ added: v.number(), updated: v.number() }),
	handler: async (ctx, args) => {
		await requireBoard(ctx);
		const meetings = parseOrThrow(archivedMeetingsSchema, args.meetings, "Møtene er ugyldige.");
		const today = osloToday(Date.now());
		if (meetings.some(({ date }) => date >= today))
			throw new ConvexError("Bare møter som er holdt, kan legges i arkivet.");
		const stored = new Map((await newestFirst(ctx)).map(({ _id, docId }) => [docId, _id]));
		const latest = new Map(meetings.map((meeting) => [meeting.docId, meeting]));
		const added = [...latest.keys()].filter((docId) => !stored.has(docId)).length;
		if (stored.size + added > MAX_ARCHIVED_MEETINGS)
			throw new ConvexError(`Arkivet har plass til ${MAX_ARCHIVED_MEETINGS} møter.`);

		await Promise.all(
			[...latest].map(([docId, meeting]) => {
				const archiveId = stored.get(docId);
				return archiveId
					? ctx.db.replace(archiveId, meeting)
					: ctx.db.insert("boardMeetingArchive", meeting);
			}),
		);
		return { added, updated: latest.size - added };
	},
});
