import type { SlackClient } from "../../iam/slack";
import type { threadMessage } from "../thread";
import { readQuestion } from "./question";

const MAX_REPLIES = 50;
const BOT_NAME = "Spør Navet";
const UNKNOWN_NAME = "Ukjent";

type LoadName = (slackUserId: string) => Promise<string>;

export function createNameLoader(slack: SlackClient): LoadName {
	const names = new Map<string, Promise<string>>();
	return (slackUserId) => {
		const name =
			names.get(slackUserId) ??
			slack.loadUser(slackUserId).then(
				(user) => user.name,
				(error) => {
					console.error("Could not load a name from Slack", error);
					return UNKNOWN_NAME;
				},
			);
		names.set(slackUserId, name);
		return name;
	};
}

export async function loadThreadMessages(
	slack: SlackClient,
	message: { channel: string; threadTs: string; messageTs: string },
	botUserId: string,
	loadName: LoadName,
): Promise<(typeof threadMessage.type)[]> {
	if (message.threadTs === message.messageTs) return [];
	const [parent, ...replies] = await slack.listThreadMessages(message);
	if (!parent) return [];
	const messages = await Promise.all(
		[parent, ...replies.slice(-MAX_REPLIES)].map(async ({ user, username, text = "" }) => ({
			author:
				user === botUserId ? BOT_NAME : user ? await loadName(user) : (username ?? UNKNOWN_NAME),
			text: await readQuestion(text, botUserId, loadName),
		})),
	);
	return messages.filter(({ text }) => text);
}
