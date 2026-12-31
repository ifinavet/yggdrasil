import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { DAY_MS, getOsloDay, HOUR_MS, MINUTE_MS } from "@workspace/shared/time";
import { delay } from "@workspace/shared/utils";
import { v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { isBoardCaller } from "../boardMeetings/access";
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
import { loadEventTasks } from "./eventTasks";
import { LOOKUPS } from "./lookups";
import { getErrorCode } from "./model";
import { listUpcomingEvents, type Situation, TOPICS } from "./suggestionTopics";
import {
	buildQuestionKey,
	factFields,
	type SuggestionFacts,
	TIMEOUT_MS,
	writeSuggestions,
} from "./suggestionWriter";
import { buildConversationTitle, listRecentTurns, listUserConversations } from "./turns";

const MAX_SUGGESTIONS = 3;
const TIMELY_WEIGHT = 2;
const REFRESH_INTERVAL_MS = 6 * HOUR_MS;
const MAX_AGE_MS = DAY_MS;
const RETRY_DELAY_MS = 10 * MINUTE_MS;
const WRITING_CHECK_MS = 500;
const MAX_EARLIER_QUESTIONS = 24;
const MAX_ASKED_QUESTIONS = 25;
const MAX_ASKED_LENGTH = 300;
const MAX_EVENTS = 5;
const MAX_STEPS = 5;
const MAX_ROUTINES = 60;
const MAX_ERASED_ROWS = 500;

const rateLimiter = new RateLimiter(components.rateLimiter, {
	assistantSuggestions: { kind: "token bucket", rate: 20, period: HOUR, capacity: 10 },
});

const findSuggestions = (ctx: QueryCtx | MutationCtx, userId: Id<"users">) =>
	ctx.db
		.query("assistantSuggestions")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.unique();

const isCurrent = (
	saved: Doc<"assistantSuggestions"> | null,
	now: number,
): saved is Doc<"assistantSuggestions"> =>
	saved?.writtenAt !== undefined && saved.writtenAt + MAX_AGE_MS > now;

const listTopicSuggestions = (ctx: QueryCtx, situation: Situation) =>
	Promise.all(
		TOPICS.map(async ({ tools, suggest }) => ({
			tools,
			suggestions: await suggest(ctx, situation),
		})),
	);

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
			const isFamiliar = tools.some((name) => usedTools.has(name));
			const weight = (suggestion.isTimely ? TIMELY_WEIGHT : 0) + (isFamiliar ? 1 : 0);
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
		if (saved) await ctx.db.patch(saved._id, { claimedAt });
		else
			await ctx.db.insert("assistantSuggestions", {
				userId,
				questions: [],
				earlierQuestions: [],
				claimedAt,
			});
		return claimedAt;
	},
});

async function listLookups(ctx: QueryCtx, canPlanSemester: boolean) {
	const closedLookups = new Set([
		...((await isBoardCaller(ctx)) ? [] : ["get_board_meetings"]),
		...(canPlanSemester ? [] : ["get_semester_plan"]),
	]);
	return Object.entries(LOOKUPS)
		.filter(([name]) => !closedLookups.has(name))
		.map(([, { description }]) => description);
}

async function listRoutines(ctx: QueryCtx) {
	const resources = await ctx.db.query("resources").collect();
	return resources
		.filter(({ published }) => published)
		.sort((a, b) => b.updatedAt - a.updatedAt)
		.slice(0, MAX_ROUTINES)
		.map(({ title }) => title);
}

export const loadFacts = internalQuery({
	args: { now: v.number() },
	returns: v.object(factFields),
	handler: async (ctx, { now }): Promise<SuggestionFacts> => {
		const caller = await loadCaller(ctx);
		const { position, groups, access, canPlanSemester } = caller.profile;
		const situation = { ...caller, now, today: getOsloDay(now) };
		const conversations = await listUserConversations(ctx, caller.userId);
		const [turns, topics, { events }, upcomingEvents, saved, routines, lookups] = await Promise.all(
			[
				listRecentTurns(ctx, conversations),
				listTopicSuggestions(ctx, situation),
				loadEventTasks(ctx, situation),
				listUpcomingEvents(ctx, now, MAX_EVENTS),
				findSuggestions(ctx, caller.userId),
				listRoutines(ctx),
				listLookups(ctx, canPlanSemester),
			],
		);
		const standardSuggestions = topics.flatMap(({ suggestions }) => suggestions);
		return {
			today: situation.today,
			member: { position, groups, access, canPlanSemester },
			events: events.slice(0, MAX_EVENTS).map(({ title, eventStart, remainingSteps }) => ({
				title,
				day: getOsloDay(eventStart),
				remainingSteps: remainingSteps
					.slice(0, MAX_STEPS)
					.map(({ label, dueDate }) => ({ label, dueDate })),
			})),
			upcomingEvents: upcomingEvents.map(({ title, eventStart }) => ({
				title,
				day: getOsloDay(eventStart),
			})),
			timelyQuestions: standardSuggestions
				.filter(({ isTimely }) => isTimely)
				.map(({ question }) => question),
			askedQuestions: turns
				.slice(0, MAX_ASKED_QUESTIONS)
				.map(({ question }) => question.slice(0, MAX_ASKED_LENGTH)),
			usedQuestions: [
				...(saved?.questions ?? []),
				...(saved?.earlierQuestions ?? []),
				...standardSuggestions.filter(({ isTimely }) => !isTimely).map(({ question }) => question),
			],
			routines,
			lookups,
		};
	},
});

export const save = internalMutation({
	args: { claimedAt: v.number(), questions: v.array(v.string()) },
	returns: v.null(),
	handler: async (ctx, { claimedAt, questions }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const saved = await findSuggestions(ctx, userId);
		if (saved?.claimedAt !== claimedAt) return null;
		await ctx.db.patch(saved._id, {
			questions,
			earlierQuestions: [...saved.questions, ...saved.earlierQuestions].slice(
				0,
				MAX_EARLIER_QUESTIONS,
			),
			writtenAt: claimedAt,
		});
		return null;
	},
});

export const isWriting = internalQuery({
	args: {},
	returns: v.boolean(),
	handler: async (ctx) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const saved = await findSuggestions(ctx, userId);
		return (
			saved !== null &&
			saved.writtenAt !== saved.claimedAt &&
			saved.claimedAt + TIMEOUT_MS > Date.now()
		);
	},
});

async function waitForSuggestions(ctx: ActionCtx) {
	while (await ctx.runQuery(internal.assistant.suggestions.isWriting))
		await delay(WRITING_CHECK_MS);
	return null;
}

export const refresh = action({
	args: {},
	returns: v.null(),
	handler: async (ctx): Promise<null> => {
		if (!process.env.OPENROUTER_API_KEY) return null;
		const claimedAt: number | null = await ctx.runMutation(internal.assistant.suggestions.claim);
		if (claimedAt === null) return await waitForSuggestions(ctx);
		try {
			const facts: SuggestionFacts = await ctx.runQuery(internal.assistant.suggestions.loadFacts, {
				now: claimedAt,
			});
			const questions = await writeSuggestions(facts);
			if (questions.length === 0) throw new Error("The model wrote no new questions");
			await ctx.runMutation(internal.assistant.suggestions.save, { claimedAt, questions });
		} catch (error) {
			console.error("Could not write suggestions", getErrorCode(error));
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
		: suggestions.withIndex("by_claimedAt", (q) => q.lte("claimedAt", until))
	).take(MAX_ERASED_ROWS);
	for (const { _id } of rows) await ctx.db.delete(_id);
}
