import { getConvexErrorMessage, retry } from "@workspace/shared/utils";
import { ConvexHttpClient } from "convex/browser";
import { ConvexError, type Infer, v } from "convex/values";
import { api, internal } from "../../_generated/api";
import { type ActionCtx, internalAction } from "../../functions";
import { readSlackConfig } from "../../iam/config";
import { createSlackClient, type SlackClient } from "../../iam/slack";
import { buildLiteralUnion } from "../../lib/validators";
import { type Chart, slackCard, slackThreadKey } from "../schema";
import { createNameLoader, loadThreadMessages } from "./context";
import { buildAnswerMessages, buildChartMessage, buildProposalMessage } from "./messages";
import { readQuestion } from "./question";
import { PROPOSAL_RESPONSES } from "./requests";
import { createUserToken } from "./token";

const MAX_ASK_TRIES = 3;
const STATUS = "leter etter svaret …";
const NO_ACCESS = "Jeg finner ingen med tilgang til Bifrost på e-posten du har i Slack.";
const MISSING_PROPOSAL = "Forslaget er slettet eller hører til noen andre.";

type Card = Infer<typeof slackCard>;

const isDirectMessage = (channel: string) => channel.startsWith("D");

function createBotClient() {
	const config = readSlackConfig();
	if (!config) throw new Error("SLACK_BOT_TOKEN is not set");
	return createSlackClient(config);
}

async function createUserClient(
	ctx: ActionCtx,
	slack: SlackClient,
	{ slackUserId, teamId }: { slackUserId: string; teamId: string },
) {
	const user = await slack.loadUser(slackUserId);
	if (user.isMember && !user.email) console.error("Slack returned no email for a member");
	const externalId =
		user.isMember && user.teamId === teamId && user.email
			? await ctx.runQuery(internal.assistant.slack.access.findExternalId, { email: user.email })
			: null;
	if (!externalId) throw new ConvexError(NO_ACCESS);
	const client = new ConvexHttpClient(String(process.env.CONVEX_CLOUD_URL), { logger: false });
	client.setAuth(await createUserToken(externalId));
	return client;
}

function describeProblem(error: unknown) {
	if (!(error instanceof ConvexError)) console.error("The assistant failed in Slack", error);
	return getConvexErrorMessage(error);
}

async function closeCards(
	slack: SlackClient,
	client: ConvexHttpClient,
	channel: string,
	cards: readonly Card[],
) {
	for (const { proposalId, messageTs } of cards) {
		const proposal = await client.query(api.assistant.proposals.get, { proposalId });
		if (proposal?.status === "superseded")
			await slack
				.updateMessage(channel, messageTs, buildProposalMessage(proposal, proposalId))
				.catch(console.error);
	}
}

async function postChart(slack: SlackClient, channel: string, threadTs: string, chart: Chart) {
	const message = buildChartMessage(chart);
	try {
		await slack.postReply(channel, threadTs, message);
	} catch (error) {
		console.error("Could not post a chart in Slack", error);
		await slack.postReply(channel, threadTs, { text: message.text }).catch(console.error);
	}
}

export const answerMessage = internalAction({
	args: {
		...slackThreadKey,
		threadId: v.id("assistantSlackThreads"),
		messageTs: v.string(),
		text: v.string(),
		conversationId: v.optional(v.id("assistantConversations")),
		earlierCards: v.array(slackCard),
	},
	returns: v.null(),
	handler: async (ctx, { threadId, channel, threadTs, slackUserId, earlierCards, ...message }) => {
		const slack = createBotClient();
		let { conversationId } = message;
		let cards = earlierCards;
		try {
			await slack.setThreadStatus(channel, threadTs, STATUS).catch(console.error);
			const bot = await slack.identifyBot();
			const client = await createUserClient(ctx, slack, { slackUserId, teamId: bot.teamId });
			const loadName = createNameLoader(slack);
			const { messageTs } = message;
			const [question, thread] = await Promise.all([
				readQuestion(message.text, bot.userId, loadName),
				loadThreadMessages(slack, { channel, threadTs, messageTs }, bot.userId, loadName).catch(
					(error) => {
						console.error("Could not read the Slack thread", error);
						return [];
					},
				),
			]);
			const request = {
				conversationId,
				question,
				questionId: `${channel}:${messageTs}`,
				thread,
				isChannel: !isDirectMessage(channel),
			};
			const reply = await retry(() => client.action(api.assistant.chat.ask, request), {
				maxTries: MAX_ASK_TRIES,
			});
			conversationId = reply.conversationId;
			for (const part of buildAnswerMessages(reply.answer))
				await slack.postReply(channel, threadTs, part);
			for (const chart of reply.answer.charts ?? [])
				await postChart(slack, channel, threadTs, chart);
			await closeCards(slack, client, channel, earlierCards);
			cards = [];
			for (const proposalId of reply.answer.proposals ?? []) {
				const proposal = await client.query(api.assistant.proposals.get, { proposalId });
				if (!proposal) continue;
				const card = buildProposalMessage(proposal, proposalId);
				cards.push({ proposalId, messageTs: await slack.postReply(channel, threadTs, card) });
			}
		} catch (error) {
			await slack.postReply(channel, threadTs, { text: describeProblem(error) });
		} finally {
			await ctx.runMutation(internal.assistant.slack.threads.saveAnswer, {
				threadId,
				conversationId,
				cards,
			});
		}
		return null;
	},
});

export const respondToProposal = internalAction({
	args: {
		...slackThreadKey,
		messageTs: v.string(),
		proposalId: v.id("assistantProposals"),
		cardVersion: v.number(),
		response: buildLiteralUnion(PROPOSAL_RESPONSES),
	},
	returns: v.null(),
	handler: async (ctx, { channel, threadTs, messageTs, slackUserId, response, ...card }) => {
		const { proposalId, cardVersion } = card;
		const slack = createBotClient();
		const sendPrivateNotice = (text: string) =>
			slack.postPrivateReply(channel, threadTs, slackUserId, text);
		try {
			const { teamId } = await slack.identifyBot();
			const client = await createUserClient(ctx, slack, { slackUserId, teamId });
			const problem = await client
				.mutation(api.assistant.proposals[response], {
					proposalId,
					...(response === "confirm" && { cardVersion }),
				})
				.then(() => undefined, describeProblem);
			const proposal = await client.query(api.assistant.proposals.get, { proposalId });
			if (proposal)
				await slack.updateMessage(
					channel,
					messageTs,
					buildProposalMessage(proposal, proposalId, problem),
				);
			else await sendPrivateNotice(MISSING_PROPOSAL);
		} catch (error) {
			await sendPrivateNotice(describeProblem(error));
		}
		return null;
	},
});

export const sendNotice = internalAction({
	args: { channel: v.string(), threadTs: v.string(), text: v.string() },
	returns: v.null(),
	handler: async (_ctx, { channel, threadTs, text }) => {
		await createBotClient().postReply(channel, threadTs, { text });
		return null;
	},
});
