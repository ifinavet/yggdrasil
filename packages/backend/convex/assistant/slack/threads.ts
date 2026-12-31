import { DAY_MS, MINUTE_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../../functions";
import { slackCard, slackFile, slackThreadKey } from "../schema";

const MAX_ANSWER_MS = 10 * MINUTE_MS;
const MAX_ERASED_THREADS = 500;
const BUSY_NOTICE = "Jeg svarer fortsatt på det forrige spørsmålet. Skriv igjen når svaret er her.";

export const receiveMessage = internalMutation({
	args: { ...slackThreadKey, messageTs: v.string(), text: v.string(), files: v.array(slackFile) },
	returns: v.null(),
	handler: async (ctx, { messageTs, text, files, ...threadKey }) => {
		const { channel, threadTs, slackUserId } = threadKey;
		const thread = await ctx.db
			.query("assistantSlackThreads")
			.withIndex("by_channel_and_threadTs_and_slackUserId", (q) =>
				q.eq("channel", channel).eq("threadTs", threadTs).eq("slackUserId", slackUserId),
			)
			.unique();
		if (thread && messageTs <= thread.latestMessageTs) return;
		if (thread?.answeringSince && thread.answeringSince > Date.now() - MAX_ANSWER_MS) {
			await ctx.db.patch(thread._id, { latestMessageTs: messageTs });
			await ctx.scheduler.runAfter(0, internal.assistant.slack.replies.sendNotice, {
				channel,
				threadTs,
				text: BUSY_NOTICE,
			});
			return;
		}
		const progress = { latestMessageTs: messageTs, answeringSince: Date.now() };
		if (thread) await ctx.db.patch(thread._id, progress);
		const threadId =
			thread?._id ??
			(await ctx.db.insert("assistantSlackThreads", { ...threadKey, ...progress, cards: [] }));
		await ctx.scheduler.runAfter(0, internal.assistant.slack.replies.answerMessage, {
			threadId,
			...threadKey,
			messageTs,
			text,
			files,
			conversationId: thread?.conversationId,
			earlierCards: thread?.cards ?? [],
		});
	},
});

export const saveAnswer = internalMutation({
	args: {
		threadId: v.id("assistantSlackThreads"),
		conversationId: v.optional(v.id("assistantConversations")),
		cards: v.array(slackCard),
	},
	returns: v.null(),
	handler: async (ctx, { threadId, ...answer }) => {
		if (await ctx.db.get(threadId))
			await ctx.db.patch(threadId, { ...answer, answeringSince: undefined });
		return null;
	},
});

export async function removeSlackThreads(
	ctx: MutationCtx,
	conversationId: Id<"assistantConversations">,
) {
	const threads = await ctx.db
		.query("assistantSlackThreads")
		.withIndex("by_conversationId", (q) => q.eq("conversationId", conversationId))
		.collect();
	for (const { _id } of threads) await ctx.db.delete(_id);
}

export async function removeUnansweredThreads(ctx: MutationCtx) {
	const threads = await ctx.db
		.query("assistantSlackThreads")
		.withIndex("by_conversationId", (q) =>
			q.eq("conversationId", undefined).lt("_creationTime", Date.now() - DAY_MS),
		)
		.take(MAX_ERASED_THREADS);
	for (const { _id } of threads) await ctx.db.delete(_id);
}
