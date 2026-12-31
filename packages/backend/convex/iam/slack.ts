import { SLACK_API_URL } from "@workspace/shared/constants";
import { normalizeEmail } from "@workspace/shared/iam";
import { buildDirectoryUrl, type SlackConfig } from "./config";

const TIMEOUT_MS = 15_000;
const MAX_PAGES = 20;

export type SlackChannel = Readonly<{ id: string; name: string }>;

export type SlackMember = Readonly<{
	id: string;
	email: string;
	name: string;
	deactivated: boolean;
}>;

type SlackUser = {
	id: string;
	deleted?: boolean;
	is_bot?: boolean;
	is_restricted?: boolean;
	is_ultra_restricted?: boolean;
	is_email_confirmed?: boolean;
	team_id?: string;
	real_name?: string;
	profile?: { email?: string; real_name?: string };
};

type SlackResponse = {
	ok: boolean;
	error?: string;
	response_metadata?: { next_cursor?: string };
};

type PrivateChannel = {
	id: string;
	name: string;
	creator: string;
	is_private: boolean;
	purpose?: { value: string };
};

export type SlackMessage = Readonly<{ text: string; blocks?: readonly object[] }>;

type ThreadMessage = { user?: string; username?: string; text?: string };

export type SlackClient = ReturnType<typeof createSlackClient>;

const formatMessage = ({ text, blocks }: SlackMessage) => ({
	text,
	...(blocks && { blocks: JSON.stringify(blocks) }),
});

export class SlackError extends Error {}

// Stops just past the limit, so the caller can refuse the file by its size without loading all of it.
async function readLimitedBlob(response: Response, maxBytes: number) {
	const reader = response.body?.getReader();
	const chunks: BlobPart[] = [];
	let size = 0;
	while (reader && size <= maxBytes) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		size += value.length;
	}
	if (size > maxBytes) await reader?.cancel();
	return new Blob(chunks);
}

export function createSlackClient(config: SlackConfig) {
	async function callSlack<T>(method: string, params: Record<string, string>) {
		const response = await fetch(buildDirectoryUrl(`${SLACK_API_URL}/${method}`), {
			method: "POST",
			headers: {
				Authorization: `Bearer ${config.botToken}`,
				"Content-Type": "application/x-www-form-urlencoded",
			},
			body: new URLSearchParams(params),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!response.ok) throw new SlackError(`Slack svarte ${response.status} på ${method}.`);
		return (await response.json()) as SlackResponse & T;
	}

	async function paginate<Item>(
		method: string,
		params: Record<string, string>,
		key: "channels" | "members" | "messages",
	): Promise<Item[]> {
		const items: Item[] = [];
		let cursor = "";
		for (let page = 0; page < MAX_PAGES; page++) {
			const body = await callSlack<{ [K in typeof key]?: Item[] }>(method, {
				...params,
				limit: "200",
				...(cursor && { cursor }),
			});
			if (!body.ok) throw new SlackError(`Slack avviste ${method}: ${body.error}.`);
			items.push(...(body[key] ?? []));
			cursor = body.response_metadata?.next_cursor ?? "";
			if (!cursor) return items;
		}
		throw new SlackError(`Slack returnerte for mange sider fra ${method}.`);
	}

	async function identifyBot() {
		const body = await callSlack<{ user_id: string; team_id: string }>("auth.test", {});
		if (!body.ok) throw new SlackError("Kunne ikke identifisere Slack-boten.");
		return { userId: body.user_id, teamId: body.team_id };
	}

	async function findOwnedPrivateChannels(
		names: readonly (string | undefined)[],
		owner: string,
		isMissingOwnerAllowed = false,
	): Promise<string[]> {
		const [channels, bot] = await Promise.all([
			paginate<PrivateChannel>(
				"conversations.list",
				{ types: "private_channel", exclude_archived: "false" },
				"channels",
			),
			identifyBot(),
		]);
		return channels
			.filter(
				(channel) =>
					names.includes(channel.name) &&
					channel.is_private &&
					channel.creator === bot.userId &&
					(channel.purpose?.value === owner || (isMissingOwnerAllowed && !channel.purpose?.value)),
			)
			.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name))
			.map((channel) => channel.id);
	}

	return {
		async ensurePrivateChannel(
			name: string,
			owner: string,
			fallbackName?: string,
		): Promise<string> {
			const created = await callSlack<{ channel?: { id: string } }>("conversations.create", {
				name,
				is_private: "true",
			});
			if (created.ok && created.channel) return created.channel.id;
			if (created.error !== "name_taken")
				throw new SlackError(`Slack avviste kanalen: ${created.error}.`);
			const [channel] = await findOwnedPrivateChannels([name], owner, true);
			if (!channel) {
				if (fallbackName) return this.ensurePrivateChannel(fallbackName, owner);
				throw new SlackError("Kanalnavnet er i bruk av en annen kanal.");
			}
			return channel;
		},
		async findOwnedPrivateChannels(names: readonly (string | undefined)[], owner: string) {
			return findOwnedPrivateChannels(names, owner);
		},
		async renameChannel(channel: string, name: string, currentName?: string) {
			const suffix = `-${channel.toLowerCase()}`;
			const fallbackName = `${name.slice(0, 80 - suffix.length)}${suffix}`;
			if (currentName === name || currentName === fallbackName) return currentName;
			let body = await callSlack("conversations.rename", { channel, name });
			if (!body.ok && body.error === "name_taken") {
				name = fallbackName;
				body = await callSlack("conversations.rename", { channel, name });
			}
			if (!body.ok) throw new SlackError(`Slack avviste kanalnavnet: ${body.error}.`);
			return name;
		},
		async setChannelPurpose(channel: string, purpose: string) {
			const body = await callSlack("conversations.setPurpose", { channel, purpose });
			if (!body.ok) throw new SlackError(`Slack avviste kanalbeskrivelsen: ${body.error}.`);
		},
		async loadChannelInfo(channel: string) {
			const body = await callSlack<{
				channel?: { is_archived?: boolean; name: string; purpose?: { value: string } };
			}>("conversations.info", {
				channel,
			});
			if (!body.ok || !body.channel)
				throw new SlackError(`Slack avviste kanaloppslaget: ${body.error}.`);
			return body.channel;
		},
		async listJoinedChannels(): Promise<SlackChannel[]> {
			const channels = await paginate<SlackChannel>(
				"users.conversations",
				{ types: "public_channel,private_channel", exclude_archived: "true" },
				"channels",
			);
			return channels.map(({ id, name }) => ({ id, name }));
		},
		async archiveChannel(channel: string) {
			const body = await callSlack("conversations.archive", { channel });
			if (!body.ok && body.error !== "already_archived" && body.error !== "channel_not_found")
				throw new SlackError(`Slack avviste arkiveringen: ${body.error}.`);
		},
		async reconcileChannelMembers(
			channel: string,
			desired: string[],
			managed: string[],
			persistManagedMembers: (users: string[]) => Promise<unknown>,
			canAdoptMembers = false,
		) {
			const bot = await identifyBot();
			const currentMemberIds = await paginate<string>(
				"conversations.members",
				{ channel },
				"members",
			);
			const missingMemberIds = desired.filter((user) => !currentMemberIds.includes(user));
			const persistedMemberIds = [
				...new Set([...managed, ...(canAdoptMembers ? desired : missingMemberIds)]),
			];
			await persistManagedMembers(persistedMemberIds);
			await currentMemberIds.reduce(async (previous, user) => {
				await previous;
				if (user === bot.userId || desired.includes(user) || !managed.includes(user)) return;
				const body = await callSlack("conversations.kick", { channel, user });
				if (!body.ok && body.error !== "not_in_channel" && body.error !== "user_not_in_channel")
					throw new SlackError(`Slack avviste fjerningen: ${body.error}.`);
			}, Promise.resolve());
			await missingMemberIds.reduce(async (previous, user) => {
				await previous;
				const body = await callSlack("conversations.invite", { channel, users: user });
				if (!body.ok && body.error !== "already_in_channel")
					throw new SlackError(`Slack avviste invitasjonen: ${body.error}.`);
			}, Promise.resolve());
			await persistManagedMembers(persistedMemberIds.filter((user) => desired.includes(user)));
		},
		async hasMessage(channel: string, clientMsgId: string, since: number) {
			type Message = {
				client_msg_id?: string;
				metadata?: { event_type?: string; event_payload?: { key?: string } };
			};
			const hasMessageOnPage = async (cursor = ""): Promise<boolean> => {
				const body = await callSlack<{ messages?: Message[] }>("conversations.history", {
					channel,
					include_all_metadata: "true",
					oldest: String(Math.max(0, since - 1000) / 1000),
					limit: "100",
					...(cursor && { cursor }),
				});
				if (!body.ok && body.error === "missing_scope") return false;
				if (!body.ok) throw new SlackError(`Slack avviste meldingsoppslaget: ${body.error}.`);
				if (
					(body.messages ?? []).some(
						(message) =>
							message.client_msg_id === clientMsgId ||
							(message.metadata?.event_type === "yggdrasil_event_notice" &&
								message.metadata.event_payload?.key === clientMsgId),
					)
				)
					return true;
				const next = body.response_metadata?.next_cursor;
				return next ? hasMessageOnPage(next) : false;
			};
			return hasMessageOnPage();
		},

		async listThreadMessages({
			channel,
			threadTs,
			messageTs,
		}: {
			channel: string;
			threadTs: string;
			messageTs: string;
		}) {
			return await paginate<ThreadMessage>(
				"conversations.replies",
				{ channel, ts: threadTs, latest: messageTs },
				"messages",
			);
		},

		async postMessage(channel: string, text: string, clientMsgId: string, recoverable = false) {
			const body = await callSlack("chat.postMessage", {
				channel,
				text,
				client_msg_id: clientMsgId,
				...(recoverable && {
					metadata: JSON.stringify({
						event_type: "yggdrasil_event_notice",
						event_payload: { key: clientMsgId },
					}),
				}),
			});
			if (!body.ok) throw new SlackError(`Slack avviste meldingen: ${body.error}.`);
		},

		async postReply(channel: string, threadTs: string, message: SlackMessage) {
			const body = await callSlack<{ ts: string }>("chat.postMessage", {
				channel,
				thread_ts: threadTs,
				unfurl_links: "false",
				unfurl_media: "false",
				...formatMessage(message),
			});
			if (!body.ok) throw new SlackError(`Slack avviste svaret: ${body.error}.`);
			return body.ts;
		},

		async postPrivateReply(channel: string, threadTs: string, user: string, text: string) {
			const body = await callSlack("chat.postEphemeral", {
				channel,
				thread_ts: threadTs,
				user,
				text,
			});
			if (!body.ok) throw new SlackError(`Slack avviste svaret: ${body.error}.`);
		},

		async updateMessage(channel: string, ts: string, message: SlackMessage) {
			const body = await callSlack("chat.update", { channel, ts, ...formatMessage(message) });
			if (!body.ok) throw new SlackError(`Slack avviste endringen: ${body.error}.`);
		},

		async setThreadStatus(channel: string, threadTs: string, status: string) {
			const body = await callSlack("assistant.threads.setStatus", {
				channel_id: channel,
				thread_ts: threadTs,
				status,
			});
			if (!body.ok) throw new SlackError(`Slack avviste statusen: ${body.error}.`);
		},

		async downloadFile(url: string, maxBytes: number) {
			const response = await fetch(buildDirectoryUrl(url), {
				headers: { Authorization: `Bearer ${config.botToken}` },
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (!response.ok || response.headers.get("Content-Type")?.startsWith("text/html"))
				throw new SlackError(`Slack avviste nedlastingen med ${response.status}.`);
			return await readLimitedBlob(response, maxBytes);
		},

		identifyBot,

		async loadUser(id: string) {
			const { ok, error, user } = await callSlack<{ user?: SlackUser }>("users.info", { user: id });
			if (!ok || !user) throw new SlackError(`Slack avviste oppslaget: ${error}.`);
			return {
				name: user.profile?.real_name ?? user.real_name ?? "",
				email: user.profile?.email,
				teamId: user.team_id,
				isMember:
					!user.deleted &&
					!user.is_bot &&
					!user.is_restricted &&
					!user.is_ultra_restricted &&
					user.is_email_confirmed !== false,
			};
		},

		async lookupByEmail(email: string): Promise<string | null> {
			const body = await callSlack<{ user?: SlackUser }>("users.lookupByEmail", { email });
			if (body.ok) return body.user?.id ?? null;
			if (body.error === "users_not_found") return null;
			throw new SlackError(`Slack avviste oppslaget: ${body.error}.`);
		},

		async listMembers(): Promise<SlackMember[]> {
			const users = await paginate<SlackUser>("users.list", {}, "members");
			return users
				.filter((user) => !user.is_bot && user.id !== "USLACKBOT" && user.profile?.email)
				.map((user) => ({
					id: user.id,
					email: normalizeEmail(user.profile?.email ?? ""),
					name: user.profile?.real_name ?? user.real_name ?? "",
					deactivated: user.deleted === true,
				}));
		},
	};
}

export async function postSlackNotice(
	slack: ReturnType<typeof createSlackClient>,
	channel: string,
	key: string,
	since: number,
	text: string,
) {
	if (!(await slack.hasMessage(channel, key, since)))
		await slack.postMessage(channel, text, key, true);
}
