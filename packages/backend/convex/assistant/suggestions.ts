import { getOsloDay } from "@workspace/shared/time";
import { v } from "convex/values";
import { query } from "../functions";
import { loadCaller } from "./caller";
import { TOPICS } from "./suggestionTopics";
import { buildConversationTitle, listRecentTurns, listUserConversations } from "./turns";

const MAX_SUGGESTIONS = 3;
const TIMELY_WEIGHT = 2;

export const list = query({
	args: { now: v.number() },
	returns: v.array(v.string()),
	handler: async (ctx, { now }) => {
		const caller = await loadCaller(ctx);
		const situation = { ...caller, now, today: getOsloDay(now) };
		const conversations = await listUserConversations(ctx, caller.userId);
		const [turns, suggestionsByTopic] = await Promise.all([
			listRecentTurns(ctx, conversations),
			Promise.all(
				TOPICS.map(async ({ tools, suggest }) => ({
					tools,
					suggestions: await suggest(ctx, situation),
				})),
			),
		]);
		const askedTitles = new Set(conversations.map(({ title }) => title));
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
			.slice(0, MAX_SUGGESTIONS)
			.map(({ question }) => question);
	},
});
