import { type ObjectType, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "../functions";
import { fileFields } from "./schema";

const MAX_TEXT_LENGTH = 60_000;
const CUT_NOTICE = "\n\n[Dokumentet er lengre enn dette. Resten er ikke med her.]";

export async function getText(ctx: QueryCtx, documentId: Id<"assistantDocuments">) {
	return await ctx.db
		.query("assistantTexts")
		.withIndex("by_documentId", (q) => q.eq("documentId", documentId))
		.unique();
}

async function removeText(ctx: MutationCtx, documentId: Id<"assistantDocuments">) {
	const text = await getText(ctx, documentId);
	if (text) await ctx.db.delete(text._id);
}

async function getMeetingDates(ctx: MutationCtx) {
	const [archived, planned] = await Promise.all([
		ctx.db.query("boardMeetingArchive").collect(),
		ctx.db.query("boardMeetings").collect(),
	]);
	return new Map(
		[...archived, ...planned].flatMap(({ docId, date }) => (docId ? [[docId, date]] : [])),
	);
}

export const reconcile = internalMutation({
	args: { files: v.array(v.object(fileFields)), listedAt: v.number() },
	returns: v.array(v.object({ id: v.id("assistantDocuments"), file: v.object(fileFields) })),
	handler: async (ctx, { files, listedAt }) => {
		const dates = await getMeetingDates(ctx);
		const rows = await ctx.db.query("assistantDocuments").collect();
		const stored = new Map(rows.map((row) => [row.driveId, row]));
		const unread: { id: Id<"assistantDocuments">; file: (typeof files)[number] }[] = [];
		for (const file of files) {
			const row = stored.get(file.driveId);
			stored.delete(file.driveId);
			const meetingDate = dates.get(file.driveId);
			if (!row) {
				const id = await ctx.db.insert("assistantDocuments", { ...file, meetingDate });
				unread.push({ id, file });
				continue;
			}
			if (row.meetingDate !== meetingDate) await ctx.db.patch(row._id, { meetingDate });
			const changed = Object.entries(file).some(
				([name, value]) => row[name as keyof typeof file] !== value,
			);
			if (changed || row.hasText === undefined) unread.push({ id: row._id, file });
		}
		for (const { _id, _creationTime } of stored.values()) {
			if (_creationTime > listedAt) continue;
			await removeText(ctx, _id);
			await ctx.db.delete(_id);
		}
		return unread;
	},
});

async function storeText(
	ctx: MutationCtx,
	id: Id<"assistantDocuments">,
	file: ObjectType<typeof fileFields>,
	text: string,
) {
	const hasText = text !== "";
	await ctx.db.patch(id, { ...file, hasText });
	if (!hasText) return await removeText(ctx, id);
	const truncatedText =
		text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) + CUT_NOTICE : text;
	const fields = {
		documentId: id,
		area: file.area,
		content: `${file.title}\n${file.path}\n\n${truncatedText}`,
	};
	const previous = await getText(ctx, id);
	if (previous?.content === fields.content && previous.area === fields.area) return;
	const queued = { ...fields, wordsDueAt: Date.now() };
	if (previous) await ctx.db.replace(previous._id, queued);
	else await ctx.db.insert("assistantTexts", queued);
}

export const saveText = internalMutation({
	args: { id: v.id("assistantDocuments"), file: v.object(fileFields), text: v.string() },
	returns: v.null(),
	handler: async (ctx, { id, file, text }) => {
		const stored = await ctx.db.get(id);
		if (stored && stored.modifiedAt <= file.modifiedAt) await storeText(ctx, id, file, text);
		return null;
	},
});
