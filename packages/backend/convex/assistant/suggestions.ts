import { RateLimiter } from "@convex-dev/rate-limiter";
import { DAY_MS, getOsloDay, HOUR_MS, MINUTE_MS } from "@workspace/shared/time";
import { delay } from "@workspace/shared/utils";
import { v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import {
	type ActionCtx,
	action,
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
	query,
} from "../functions";
import { loadCaller } from "./caller";
import { getErrorCode } from "./model";
import { TOOL_READERS } from "./reportAccess";
import { SourceList } from "./sources";
import { findSuggestions, type SuggestionFacts } from "./suggestionFacts";
import { listTopicSuggestions, type Situation } from "./suggestionTopics";
import { buildQuestionKey, TIMEOUT_MS, writeSuggestions } from "./suggestionWriter";
import { createTools } from "./tools";
import { buildConversationTitle, listRecentTurns, listUserConversations } from "./turns";

const MAX_SUGGESTIONS = 3;
const TIMELY_WEIGHT = 2;
const REFRESH_INTERVAL_MS = 6 * HOUR_MS;
const MAX_AGE_MS = DAY_MS;
const RETRY_DELAY_MS = 10 * MINUTE_MS;
const SAVE_MARGIN_MS = 5000;
const WRITING_CHECK_MS = 500;
const MAX_EARLIER_QUESTIONS = 24;
const MAX_ERASED_ROWS = 500;

const rateLimiter = new RateLimiter(components.rateLimiter, {
	assistantSuggestions: { kind: "token bucket", rate: 5, period: DAY_MS },
});

const isCurrent = (
	saved: Doc<"assistantSuggestions"> | null,
	now: number,
): saved is Doc<"assistantSuggestions"> =>
	saved?.writtenAt !== undefined && saved.writtenAt + MAX_AGE_MS > now;

async function listStandardQuestions(
	ctx: QueryCtx,
	situation: Situation,
	conversations: readonly Doc<"assistantConversations">[],
	askedTitles: ReadonlySet<string>,
) {
	const [turns, suggestionsByTopic] = await Promise.all([
		listRecentTurns(ctx, conversations),
		listTopicSuggestions(ctx, situation),
	]);
	const usedTools = new Set(
		turns.flatMap(({ answer }) => (answer.toolCalls ?? []).map(({ name }) => name)),
	);
	return suggestionsByTopic
		.flatMap(({ tools, suggestions }) => {
			const newSuggestions = suggestions.filter(
				({ question }) => !askedTitles.has(buildConversationTitle(question)),
			);
			const suggestion = newSuggestions.find(({ isTimely }) => isTimely) ?? newSuggestions[0];
			if (!suggestion) return [];
			const hasUsedTools = tools.some((name) => usedTools.has(name));
			const weight = (suggestion.isTimely ? TIMELY_WEIGHT : 0) + (hasUsedTools ? 1 : 0);
			return [{ question: suggestion.question, weight }];
		})
		.sort((a, b) => b.weight - a.weight)
		.map(({ question }) => question);
}

export const list = query({
	args: { now: v.number() },
	returns: v.array(v.string()),
	handler: async (ctx, { now }) => {
		const caller = await loadCaller(ctx);
		const situation = { ...caller, now, today: getOsloDay(now) };
		const [conversations, saved] = await Promise.all([
			listUserConversations(ctx, caller.userId),
			findSuggestions(ctx, caller.userId),
		]);
		const askedTitles = new Set(conversations.map(({ title }) => title));
		const writtenQuestions = (isCurrent(saved, now) ? saved.questions : []).filter(
			(question) => !askedTitles.has(buildConversationTitle(question)),
		);
		if (writtenQuestions.length >= MAX_SUGGESTIONS)
			return writtenQuestions.slice(0, MAX_SUGGESTIONS);
		const writtenKeys = new Set(writtenQuestions.map(buildQuestionKey));
		const standardQuestions = await listStandardQuestions(
			ctx,
			situation,
			conversations,
			askedTitles,
		);
		return [
			...writtenQuestions,
			...standardQuestions.filter((question) => !writtenKeys.has(buildQuestionKey(question))),
		].slice(0, MAX_SUGGESTIONS);
	},
});

export const isReady = query({
	args: { now: v.number() },
	returns: v.boolean(),
	handler: async (ctx, { now }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		return isCurrent(await findSuggestions(ctx, userId), now);
	},
});

const isRefreshDue = ({ claimedAt, writtenAt }: Doc<"assistantSuggestions">, now: number) =>
	claimedAt + (writtenAt === claimedAt ? REFRESH_INTERVAL_MS : RETRY_DELAY_MS) <= now;

export const claim = internalMutation({
	args: {},
	returns: v.union(v.null(), v.number()),
	handler: async (ctx) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const claimedAt = Date.now();
		const saved = await findSuggestions(ctx, userId);
		if (saved && !isRefreshDue(saved, claimedAt)) return null;
		const { ok } = await rateLimiter.limit(ctx, "assistantSuggestions", { key: userId });
		if (!ok) return null;
		const writeDeadline = claimedAt + TIMEOUT_MS + SAVE_MARGIN_MS;
		if (saved) await ctx.db.patch(saved._id, { claimedAt, writeDeadline });
		else
			await ctx.db.insert("assistantSuggestions", {
				userId,
				questions: [],
				earlierQuestions: [],
				claimedAt,
				writeDeadline,
			});
		return claimedAt;
	},
});

export const save = internalMutation({
	args: { claimedAt: v.number(), questions: v.array(v.string()) },
	returns: v.null(),
	handler: async (ctx, { claimedAt, questions }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const saved = await findSuggestions(ctx, userId);
		if (saved?.claimedAt === claimedAt)
			await ctx.db.patch(saved._id, {
				questions,
				earlierQuestions: [...saved.questions, ...saved.earlierQuestions].slice(
					0,
					MAX_EARLIER_QUESTIONS,
				),
				writtenAt: claimedAt,
				writeDeadline: undefined,
			});
		return null;
	},
});

export const release = internalMutation({
	args: { claimedAt: v.number() },
	returns: v.null(),
	handler: async (ctx, { claimedAt }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const saved = await findSuggestions(ctx, userId);
		if (saved?.claimedAt === claimedAt) await ctx.db.patch(saved._id, { writeDeadline: undefined });
		return null;
	},
});

export const isWriting = internalQuery({
	args: { now: v.number() },
	returns: v.boolean(),
	handler: async (ctx, { now }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const saved = await findSuggestions(ctx, userId);
		return saved?.writeDeadline !== undefined && saved.writeDeadline > now;
	},
});

async function waitForSuggestions(ctx: ActionCtx) {
	while (await ctx.runQuery(internal.assistant.suggestions.isWriting, { now: Date.now() }))
		await delay(WRITING_CHECK_MS);
	return null;
}

const listLookups = (ctx: ActionCtx, isBoard: boolean) =>
	Object.entries<{ description?: unknown }>(createTools(ctx, new SourceList(), false))
		.filter(([name]) => isBoard || TOOL_READERS.get(name) === "internals")
		.flatMap(([, { description }]) => (typeof description === "string" ? [description] : []));

export const refresh = action({
	args: {},
	returns: v.null(),
	handler: async (ctx): Promise<null> => {
		if (!process.env.OPENROUTER_API_KEY) return null;
		const claimedAt: number | null = await ctx.runMutation(internal.assistant.suggestions.claim);
		if (claimedAt === null) return await waitForSuggestions(ctx);
		try {
			const facts: SuggestionFacts = await ctx.runQuery(internal.assistant.suggestionFacts.load, {
				now: claimedAt,
			});
			const questions = await writeSuggestions(facts, listLookups(ctx, facts.isBoard));
			if (questions.length === 0) throw new Error("The model wrote no new questions");
			await ctx.runMutation(internal.assistant.suggestions.save, { claimedAt, questions });
		} catch (error) {
			console.error("Could not write suggestions", getErrorCode(error));
			await ctx.runMutation(internal.assistant.suggestions.release, { claimedAt });
		}
		return null;
	},
});

export async function eraseSuggestions(
	ctx: MutationCtx,
	{ userId, until }: Readonly<{ userId?: Id<"users">; until: number }>,
) {
	const suggestions = ctx.db.query("assistantSuggestions");
	const rows = await (userId
		? suggestions.withIndex("by_userId", (q) => q.eq("userId", userId))
		: suggestions.withIndex("by_creation_time", (q) => q.lte("_creationTime", until))
	).take(MAX_ERASED_ROWS);
	for (const { _id } of rows) await ctx.db.delete(_id);
}
