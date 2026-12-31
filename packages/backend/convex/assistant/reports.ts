import { assistantReportSchema } from "@workspace/shared/validation";
import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { adminRoles, internalRoles, requireRole } from "../auth/accessRights";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { removePrivateNumbers } from "../lib/redaction";
import { parseOrThrow } from "../lib/validators";
import { listReportableTurns } from "./reportAccess";
import { answerFields } from "./schema";
import { findOwnConversation, getTurns, requireOwnConversation } from "./turns";

const MAX_LISTED_REPORTS = 50;
const MAX_COUNTED_ANSWERS = 500;

const turnId = v.id("assistantTurns");
const reportId = v.id("assistantReports");

const findReport = (ctx: QueryCtx | MutationCtx, id: Id<"assistantTurns">) =>
	ctx.db
		.query("assistantReports")
		.withIndex("by_turnId", (q) => q.eq("turnId", id))
		.unique();

async function requireOwnTurn(ctx: MutationCtx, id: Id<"assistantTurns">) {
	await requireRole(ctx, internalRoles);
	const turn = await ctx.db.get(id);
	if (!turn) throw new ConvexError("Samtalen er slettet. Start en ny samtale.");
	await requireOwnConversation(ctx, turn.conversationId);
	return turn;
}

export const submit = mutation({
	args: { turnId, comment: v.optional(v.string()) },
	returns: v.null(),
	handler: async (ctx, args) => {
		const { _id, conversationId } = await requireOwnTurn(ctx, args.turnId);
		const reportableTurns = listReportableTurns(await getTurns(ctx, conversationId));
		if (!reportableTurns.some((turn) => turn._id === _id))
			throw new ConvexError(
				"Svaret kan ikke meldes, fordi samtalen har brukt noe ikke alle administratorer skal se, en vedlagt fil eller en Slack-tråd, eller laget et forslag til endring.",
			);
		const { comment } = parseOrThrow(
			assistantReportSchema,
			{ comment: args.comment },
			"Ugyldig kommentar.",
		);
		const fields = { comment: comment ? removePrivateNumbers(comment) : undefined };
		const report = await findReport(ctx, _id);
		if (report) await ctx.db.patch(report._id, fields);
		else await ctx.db.insert("assistantReports", { turnId: _id, ...fields });
		return null;
	},
});

export async function removeReport(ctx: MutationCtx, id: Id<"assistantTurns">) {
	const report = await findReport(ctx, id);
	if (report) await ctx.db.delete(report._id);
}

export const withdraw = mutation({
	args: { turnId },
	returns: v.null(),
	handler: async (ctx, args) => {
		await removeReport(ctx, (await requireOwnTurn(ctx, args.turnId))._id);
		return null;
	},
});

export const listByConversation = query({
	args: { conversationId: v.id("assistantConversations") },
	returns: v.array(v.object({ turnId, isReportable: v.boolean(), isReported: v.boolean() })),
	handler: async (ctx, { conversationId }) => {
		if (!(await findOwnConversation(ctx, conversationId))) return [];
		const turns = await getTurns(ctx, conversationId);
		const reportableTurns = listReportableTurns(turns);
		return await Promise.all(
			turns.map(async ({ _id }, index) => ({
				turnId: _id,
				isReportable: index < reportableTurns.length,
				isReported: (await findReport(ctx, _id)) !== null,
			})),
		);
	},
});

export const list = query({
	args: { isHandled: v.boolean() },
	returns: v.object({
		hasMore: v.boolean(),
		reports: v.array(
			v.object({
				reportId,
				reportedAt: v.number(),
				comment: v.optional(v.string()),
				question: v.string(),
				text: v.string(),
				sources: answerFields.sources,
				charts: answerFields.charts,
			}),
		),
	}),
	handler: async (ctx, { isHandled }) => {
		await requireRole(ctx, adminRoles);
		const rows = await ctx.db
			.query("assistantReports")
			.withIndex("by_handledAt", (q) =>
				isHandled ? q.gt("handledAt", 0) : q.eq("handledAt", undefined),
			)
			.order("desc")
			.take(MAX_LISTED_REPORTS + 1);
		const reports = await Promise.all(
			rows.slice(0, MAX_LISTED_REPORTS).map(async ({ _id, _creationTime, comment, ...report }) => {
				const turn = await ctx.db.get(report.turnId);
				if (!turn) return [];
				const { text, sources, charts } = turn.answer;
				return [
					{
						reportId: _id,
						reportedAt: _creationTime,
						comment,
						question: turn.question,
						text,
						sources,
						charts,
					},
				];
			}),
		);
		return { hasMore: rows.length > MAX_LISTED_REPORTS, reports: reports.flat() };
	},
});

export const setHandled = mutation({
	args: { reportId, isHandled: v.boolean() },
	returns: v.null(),
	handler: async (ctx, { isHandled, ...args }) => {
		await requireRole(ctx, adminRoles);
		if (!(await ctx.db.get(args.reportId)))
			throw new ConvexError("Meldingen er trukket tilbake eller slettet.");
		await ctx.db.patch(args.reportId, { handledAt: isHandled ? Date.now() : undefined });
		return null;
	},
});

export const countLookups = query({
	args: {},
	returns: v.object({
		answers: v.number(),
		lookups: v.array(v.object({ name: v.string(), empty: v.number(), failed: v.number() })),
	}),
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		const turns = await ctx.db.query("assistantTurns").order("desc").take(MAX_COUNTED_ANSWERS);
		const countsByName = new Map<string, { empty: number; failed: number }>();
		for (const { name, outcome } of turns.flatMap(({ answer }) => answer.toolCalls ?? [])) {
			if (!outcome) continue;
			const counts = countsByName.get(name) ?? { empty: 0, failed: 0 };
			counts[outcome]++;
			countsByName.set(name, counts);
		}
		const lookups = [...countsByName].map(([name, counts]) => ({ name, ...counts }));
		lookups.sort((a, b) => b.empty + b.failed - (a.empty + a.failed));
		return { answers: turns.length, lookups };
	},
});
