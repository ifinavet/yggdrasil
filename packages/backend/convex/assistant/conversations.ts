import { ASSISTANT_RETENTION_DAYS } from "@workspace/shared/constants";
import { DAY_MS } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../functions";
import {
	attachFiles,
	eraseUserFiles,
	listFileNames,
	removeFiles,
	removeUnattachedFiles,
} from "./files";
import { getProgress, removeStaleProgress, STOPPED } from "./progress";
import { attachProposals, eraseProposals, removeProposals } from "./proposals";
import { removeReport } from "./reports";
import { answerFields, attachedFile } from "./schema";
import { removeSlackThreads, removeUnansweredThreads } from "./slack/threads";
import { eraseSuggestions } from "./suggestions";
import {
	buildConversationTitle,
	getTurns,
	listUserConversations,
	requireOwnConversation,
} from "./turns";

const MAX_TURNS = 50;
const ERASE_BATCH_SIZE = 5;

const conversationId = v.id("assistantConversations");
const turnId = v.id("assistantTurns");
const turnFields = { question: v.string(), answer: v.object(answerFields) };
const turn = v.object({ turnId, ...turnFields, files: v.array(v.object(attachedFile)) });

async function getOwnTurns(ctx: QueryCtx, id: Id<"assistantConversations">) {
	await requireOwnConversation(ctx, id);
	return await Promise.all(
		(await getTurns(ctx, id)).map(async ({ _id, question, answer, fileIds }) => ({
			turnId: _id,
			question,
			answer,
			files: await listFileNames(ctx, fileIds),
		})),
	);
}

export const list = query({
	args: {},
	returns: v.array(v.object({ _id: conversationId, title: v.string(), updatedAt: v.number() })),
	handler: async (ctx) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const conversations = await listUserConversations(ctx, userId);
		return conversations.map(({ _id, title, updatedAt }) => ({ _id, title, updatedAt }));
	},
});

export const turns = query({
	args: { conversationId },
	returns: v.array(turn),
	handler: (ctx, args) => getOwnTurns(ctx, args.conversationId),
});

export const history = internalQuery({
	args: { conversationId },
	returns: v.array(turn),
	handler: async (ctx, args) => {
		const previousTurns = await getOwnTurns(ctx, args.conversationId);
		if (previousTurns.length >= MAX_TURNS)
			throw new ConvexError("Samtalen er blitt for lang. Start en ny samtale.");
		return previousTurns;
	},
});

export const save = internalMutation({
	args: {
		conversationId: v.optional(conversationId),
		questionId: v.string(),
		hasThread: v.optional(v.boolean()),
		fileIds: v.optional(v.array(v.id("assistantFiles"))),
		...turnFields,
	},
	returns: v.object({ conversationId, turnId }),
	handler: async (ctx, { conversationId: existing, questionId, ...turnContent }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const progress = await getProgress(ctx, { userId, questionId });
		if (progress?.stopped) throw new ConvexError(STOPPED);
		const savedTurn = progress?.turnId && (await ctx.db.get(progress.turnId));
		if (savedTurn) return { conversationId: savedTurn.conversationId, turnId: savedTurn._id };
		const updatedAt = Date.now();
		if (existing) {
			await requireOwnConversation(ctx, existing);
			await ctx.db.patch(existing, { updatedAt });
		}
		const id =
			existing ??
			(await ctx.db.insert("assistantConversations", {
				userId,
				title: buildConversationTitle(turnContent.question),
				updatedAt,
			}));
		const savedTurnId = await ctx.db.insert("assistantTurns", {
			conversationId: id,
			...turnContent,
		});
		await attachProposals(ctx, turnContent.answer.proposals);
		await attachFiles(ctx, userId, turnContent.fileIds);
		if (progress) await ctx.db.replace(progress._id, { userId, questionId, turnId: savedTurnId });
		return { conversationId: id, turnId: savedTurnId };
	},
});

async function eraseConversation(ctx: MutationCtx, id: Id<"assistantConversations">) {
	for (const { _id, answer, fileIds } of await getTurns(ctx, id)) {
		await removeProposals(ctx, answer.proposals);
		await removeReport(ctx, _id);
		await removeFiles(ctx, fileIds);
		await ctx.db.delete(_id);
	}
	await removeSlackThreads(ctx, id);
	await ctx.db.delete(id);
}

type Erasure = { userId?: Id<"users">; until: number };

export async function eraseConversations(ctx: MutationCtx, { userId, until }: Erasure) {
	const conversations = ctx.db.query("assistantConversations");
	const expiredConversations = await (userId
		? conversations.withIndex("by_userId", (q) =>
				q.eq("userId", userId).lt("_creationTime", until + 1),
			)
		: conversations.withIndex("by_updatedAt", (q) => q.lte("updatedAt", until))
	).take(ERASE_BATCH_SIZE);
	for (const { _id } of expiredConversations) await eraseConversation(ctx, _id);
	await eraseSuggestions(ctx, { userId, until });
	const hasMoreProposals = await eraseProposals(ctx, { userId, until });
	const hasMoreFiles = userId !== undefined && (await eraseUserFiles(ctx, { userId, until }));
	if (expiredConversations.length === ERASE_BATCH_SIZE || hasMoreProposals || hasMoreFiles)
		await ctx.scheduler.runAfter(0, internal.assistant.conversations.erase, { userId, until });
}

export const erase = internalMutation({
	args: { userId: v.optional(v.id("users")), until: v.number() },
	returns: v.null(),
	handler: async (ctx, erasure) => {
		await eraseConversations(ctx, erasure);
		return null;
	},
});

export const eraseExpired = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await eraseConversations(ctx, { until: Date.now() - ASSISTANT_RETENTION_DAYS * DAY_MS });
		await removeStaleProgress(ctx);
		await removeUnansweredThreads(ctx);
		await removeUnattachedFiles(ctx);
		return null;
	},
});

export const remove = mutation({
	args: { conversationId },
	returns: v.null(),
	handler: async (ctx, args) => {
		const { _id, userId } = await requireOwnConversation(ctx, args.conversationId);
		await eraseConversation(ctx, _id);
		await eraseSuggestions(ctx, { userId, until: Date.now() });
		return null;
	},
});

export const removeAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		await eraseConversations(ctx, { userId, until: Date.now() });
		return null;
	},
});
