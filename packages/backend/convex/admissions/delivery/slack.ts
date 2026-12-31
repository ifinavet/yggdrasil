import { listAdmissionsChannelAliases } from "@workspace/shared/slack/channels";
import type { Doc } from "../../_generated/dataModel";
import { readSlackConfig } from "../../iam/config";
import { createSlackClient } from "../../iam/slack";

export type Slack = ReturnType<typeof createSlackClient>;
type Period = Doc<"admissionPeriods">;
type Person = Readonly<{ email: string }>;

export async function ensureAdmissionsChannel(
	slack: Slack,
	period: Period,
	people: Person[],
	persistManagedMembers: (users: string[]) => Promise<unknown>,
) {
	const owner = `admissions:${period._id}`;
	const aliases = listAdmissionsChannelAliases(period.applicationStartAt, period._id);
	const [name, fallbackName, ...legacyAliases] = aliases;
	const aliasChannels = legacyAliases.length
		? await slack.findOwnedPrivateChannels(aliases, owner)
		: [];
	const primaryChannel =
		aliasChannels[0] ?? (await slack.ensurePrivateChannel(name, owner, fallbackName));
	const ownedChannels = aliasChannels.length ? aliasChannels : [primaryChannel];
	const channels = await claimActiveChannels(slack, ownedChannels, owner);
	const isFullSync = channels.length === ownedChannels.length;
	const memberIds = await Promise.all(people.map(({ email }) => slack.lookupByEmail(email)));
	if (memberIds.some((id) => !id))
		throw new Error(
			"En eller flere intervjuere mangler en aktiv Slack-konto med samme e-postadresse.",
		);
	const managed = period.slackManagedMemberIds ?? [];
	const keepManaged = (users: string[]) =>
		persistManagedMembers([...new Set([...managed, ...users])]);
	for (const [index, channel] of channels.entries())
		await slack.reconcileChannelMembers(
			channel,
			[...new Set(memberIds as string[])],
			managed,
			isFullSync && index === channels.length - 1 ? persistManagedMembers : keepManaged,
			true,
		);
	return channels[0] ?? primaryChannel;
}

async function claimActiveChannels(slack: Slack, channels: string[], owner: string) {
	const channelInfos = await Promise.all(
		channels.map(async (channel) => ({ channel, info: await slack.loadChannelInfo(channel) })),
	);
	const activeInfos = channelInfos.filter(({ info }) => !info.is_archived);
	const usableInfos = activeInfos.length ? activeInfos : channelInfos.slice(0, 1);
	for (const { channel, info } of usableInfos)
		if (info.purpose?.value !== owner) await slack.setChannelPurpose(channel, owner);
	return usableInfos.map(({ channel }) => channel);
}

export async function archiveAdmissionsChannel(slack: Slack, period: Period) {
	const channels = await slack.findOwnedPrivateChannels(
		listAdmissionsChannelAliases(period.applicationStartAt, period._id),
		`admissions:${period._id}`,
	);
	for (const channel of channels) await slack.archiveChannel(channel);
}

export function createAdmissionsSlack() {
	const config = readSlackConfig();
	if (!config) throw new Error("SLACK_BOT_TOKEN er ikke satt for opptaksvarsler.");
	return createSlackClient(config);
}
