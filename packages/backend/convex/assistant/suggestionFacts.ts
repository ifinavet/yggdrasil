import { getOsloDay } from "@workspace/shared/time";
import { type ObjectType, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { isBoardCaller } from "../boardMeetings/access";
import { internalQuery, type MutationCtx, type QueryCtx } from "../functions";
import { callerProfile, loadCaller } from "./caller";
import { loadEventTasks } from "./eventTasks";
import { listPublishedResources } from "./library";
import { listTopicSuggestions, listUpcomingEvents } from "./suggestionTopics";
import { listRecentTurns, listUserConversations } from "./turns";

const MAX_ASKED_QUESTIONS = 25;
const MAX_ASKED_LENGTH = 300;
const MAX_EVENTS = 5;
const MAX_STEPS = 5;
const MAX_ROUTINES = 60;

export const factFields = {
	today: v.string(),
	member: v.object({
		position: callerProfile.fields.position,
		groups: callerProfile.fields.groups,
		access: callerProfile.fields.access,
		canPlanSemester: callerProfile.fields.canPlanSemester,
	}),
	events: v.array(
		v.object({
			title: v.string(),
			day: v.string(),
			remainingSteps: v.array(v.object({ label: v.string(), dueDate: v.optional(v.string()) })),
		}),
	),
	upcomingEvents: v.array(v.object({ title: v.string(), day: v.string() })),
	timelyQuestions: v.array(v.string()),
	askedQuestions: v.array(v.string()),
	usedQuestions: v.array(v.string()),
	routines: v.array(v.string()),
	isBoard: v.boolean(),
};

export type SuggestionFacts = ObjectType<typeof factFields>;

export const findSuggestions = (ctx: QueryCtx | MutationCtx, userId: Id<"users">) =>
	ctx.db
		.query("assistantSuggestions")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.unique();

export const load = internalQuery({
	args: { now: v.number() },
	returns: v.object(factFields),
	handler: async (ctx, { now }): Promise<SuggestionFacts> => {
		const caller = await loadCaller(ctx);
		const { position, groups, access, canPlanSemester } = caller.profile;
		const situation = { ...caller, now, today: getOsloDay(now) };
		const conversations = await listUserConversations(ctx, caller.userId);
		const [turns, topics, { events }, upcomingEvents, saved, resources, isBoard] =
			await Promise.all([
				listRecentTurns(ctx, conversations),
				listTopicSuggestions(ctx, situation),
				loadEventTasks(ctx, situation),
				listUpcomingEvents(ctx, now, MAX_EVENTS),
				findSuggestions(ctx, caller.userId),
				listPublishedResources(ctx),
				isBoardCaller(ctx),
			]);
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
			routines: resources.slice(0, MAX_ROUTINES).map(({ title }) => title),
			isBoard,
		};
	},
});
