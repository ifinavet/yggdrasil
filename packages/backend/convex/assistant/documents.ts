import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { internalMutation, type MutationCtx, type QueryCtx, query } from "../functions";
import { fileFields } from "./schema";

const MAX_DOCUMENTS = 1500;
const MAX_TEXT_LENGTH = 60_000;
const CUT_NOTICE = "\n\n[Dokumentet er lengre enn dette. Resten er ikke med her.]";

export async function textFor(ctx: QueryCtx, documentId: Id<"assistantDocuments">) {
	return await ctx.db
		.query("assistantTexts")
		.withIndex("by_documentId", (q) => q.eq("documentId", documentId))
		.unique();
}

async function removeText(ctx: MutationCtx, documentId: Id<"assistantDocuments">) {
	const text = await textFor(ctx, documentId);
	if (text) await ctx.db.delete(text._id);
}

async function meetingDates(ctx: MutationCtx) {
	const [archived, planned] = await Promise.all([
		ctx.db.query("boardMeetingArchive").collect(),
		ctx.db.query("boardMeetings").collect(),
	]);
	return new Map(
		[...archived, ...planned].flatMap(({ docId, date }) => (docId ? [[docId, date]] : [])),
	);
}

export const reconcile = internalMutation({
	args: { files: v.array(v.object(fileFields)) },
	returns: v.array(v.object({ id: v.id("assistantDocuments"), file: v.object(fileFields) })),
	handler: async (ctx, { files }) => {
		const dates = await meetingDates(ctx);
		const rows = await ctx.db.query("assistantDocuments").take(MAX_DOCUMENTS);
		const stored = new Map(rows.map((row) => [row.driveId, row]));
		const unread: { id: Id<"assistantDocuments">; file: (typeof files)[number] }[] = [];
		for (const file of files) {
			const row = stored.get(file.driveId);
			stored.delete(file.driveId);
			const fields = { ...file, meetingDate: dates.get(file.driveId) };
			if (!row) {
				unread.push({ id: await ctx.db.insert("assistantDocuments", fields), file });
				continue;
			}
			const changed = Object.entries(fields).some(
				([name, value]) => row[name as keyof typeof fields] !== value,
			);
			if (changed) await ctx.db.patch(row._id, fields);
			if (changed || row.readVersion !== file.modifiedAt) unread.push({ id: row._id, file });
		}
		for (const { _id } of stored.values()) {
			await removeText(ctx, _id);
			await ctx.db.delete(_id);
		}

		const previous = await ctx.db.query("assistantSyncs").first();
		const sync = { checkedAt: Date.now() };
		if (previous) await ctx.db.replace(previous._id, sync);
		else await ctx.db.insert("assistantSyncs", sync);
		return unread;
	},
});

export const saveText = internalMutation({
	args: { id: v.id("assistantDocuments"), version: v.number(), text: v.string() },
	returns: v.null(),
	handler: async (ctx, { id, version, text }) => {
		const row = await ctx.db.get(id);
		if (!row) return null;
		const hasText = text !== "";
		await ctx.db.patch(id, { readVersion: version, hasText });
		if (!hasText) {
			await removeText(ctx, id);
			return null;
		}
		const cut = text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) + CUT_NOTICE : text;
		const fields = {
			documentId: id,
			area: row.area,
			content: `${row.title}\n${row.path}\n\n${cut}`,
		};
		const previous = await textFor(ctx, id);
		if (previous) await ctx.db.replace(previous._id, fields);
		else await ctx.db.insert("assistantTexts", fields);
		return null;
	},
});

export const checkedAt = query({
	args: {},
	returns: v.union(v.null(), v.number()),
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);
		return (await ctx.db.query("assistantSyncs").first())?.checkedAt ?? null;
	},
});
