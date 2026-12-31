import { getFileType, isImage, MAX_IMAGE_BYTES } from "@workspace/shared/files";
import { z } from "zod";
import type { Id } from "../../_generated/dataModel";

const READABLE_SUBTYPES = new Set([undefined, "file_share"]);
export const PROPOSAL_RESPONSES = ["confirm", "cancel", "undo"] as const;
export type ProposalResponse = (typeof PROPOSAL_RESPONSES)[number];

const OLD_UNDO_ID = "undoStraffepils";

const slackFile = z.object({
	name: z.string().optional(),
	size: z.number().optional(),
	url_private_download: z.string().optional(),
	thumb_1024: z.string().optional(),
});

const SLACK_FILES_URL = "https://files.slack.com/";

function readFile({ name = "fil", size = 0, ...urls }: z.infer<typeof slackFile>) {
	const isLargeImage = isImage(getFileType(name) ?? "") && size > MAX_IMAGE_BYTES;
	const url = (isLargeImage && urls.thumb_1024) || urls.url_private_download;
	return { name, url: url?.startsWith(SLACK_FILES_URL) ? url : undefined };
}

const eventRequest = z.discriminatedUnion("type", [
	z.object({ type: z.literal("url_verification"), challenge: z.string() }),
	z.object({
		type: z.literal("event_callback"),
		is_ext_shared_channel: z.boolean().optional(),
		event: z.object({
			type: z.string(),
			channel_type: z.string().optional(),
			subtype: z.string().optional(),
			bot_id: z.string().optional(),
			user: z.string().optional(),
			text: z.string().optional(),
			channel: z.string().optional(),
			ts: z.string().optional(),
			thread_ts: z.string().optional(),
			files: z.array(slackFile).optional(),
		}),
	}),
]);

export function parseEventRequest(body: string) {
	const request = eventRequest.safeParse(JSON.parse(body)).data;
	if (!request) return null;
	if (request.type === "url_verification") return { challenge: request.challenge };
	const {
		type,
		channel_type,
		subtype,
		bot_id,
		user,
		channel,
		ts,
		thread_ts,
		text,
		files = [],
	} = request.event;
	const isBotRequest = type === "app_mention" || (type === "message" && channel_type === "im");
	if (!isBotRequest || bot_id || !READABLE_SUBTYPES.has(subtype)) return null;
	if (!user || !channel || !ts) return null;
	return {
		isExternal: request.is_ext_shared_channel === true,
		message: {
			channel,
			threadTs: thread_ts ?? ts,
			messageTs: ts,
			slackUserId: user,
			text: text ?? "",
			files: files.map(readFile),
		},
	};
}

const BUTTON_VALUE = /^(\w+):(\d+)$/;

export const formatButtonValue = (proposalId: string, cardVersion = 0) =>
	`${proposalId}:${cardVersion}`;

const buttonRequest = z.object({
	type: z.literal("block_actions"),
	user: z.object({ id: z.string() }),
	channel: z.object({ id: z.string() }),
	message: z.object({ ts: z.string(), thread_ts: z.string() }),
	actions: z.tuple([
		z.object({
			action_id: z.preprocess(
				(id) => (id === OLD_UNDO_ID ? "undo" : id),
				z.enum(PROPOSAL_RESPONSES),
			),
			value: z.string(),
		}),
	]),
});

export function parseButtonRequest(body: string) {
	const payload = new URLSearchParams(body).get("payload");
	const request = payload && buttonRequest.safeParse(JSON.parse(payload)).data;
	if (!request) return null;
	const [{ action_id: response, value }] = request.actions;
	const [, proposalId, cardVersion] = BUTTON_VALUE.exec(value) ?? [];
	if (!proposalId) return null;
	return {
		channel: request.channel.id,
		threadTs: request.message.thread_ts,
		messageTs: request.message.ts,
		slackUserId: request.user.id,
		response,
		proposalId: proposalId as Id<"assistantProposals">,
		cardVersion: Number(cardVersion),
	};
}
