import { admissionsChannelAliases } from "@workspace/shared/slack/channels";
import type { Doc } from "../../_generated/dataModel";
import { slackConfig } from "../../iam/config";
import { slackClient } from "../../iam/slack";

export type Slack = ReturnType<typeof slackClient>;
type Period = Doc<"admissionPeriods">;
type Person = Readonly<{ email: string }>;

export async function ensureAdmissionsChannel(
	slack: Slack,
	period: Period,
	people: Person[],
	persistManaged: (users: string[]) => Promise<unknown>,
) {
	const owner = `admissions:${period._id}`;
	const aliases = admissionsChannelAliases(period.applicationStartAt, period._id);
	const [name, fallbackName, ...legacy] = aliases;
	const existing = legacy.length ? await slack.findOwnedPrivateChannels(aliases, owner) : [];
	const primary = existing[0] ?? (await slack.ensurePrivateChannel(name, owner, fallbackName));
	const owned = existing.length ? existing : [primary];
	const channels = await activeChannels(slack, owned, owner);
	const syncsEveryChannel = channels.length === owned.length;
	const members = await Promise.all(people.map(({ email }) => slack.lookupByEmail(email)));
	if (members.some((id) => !id))
		throw new Error(
			"En eller flere intervjuere mangler en aktiv Slack-konto med samme e-postadresse.",
		);
	const managed = period.slackManagedMemberIds ?? [];
	const keepManaged = (users: string[]) => persistManaged([...new Set([...managed, ...users])]);
	for (const [index, channel] of channels.entries())
		await slack.reconcileChannelMembers(
			channel,
			[...new Set(members as string[])],
			managed,
			syncsEveryChannel && index === channels.length - 1 ? persistManaged : keepManaged,
			true,
		);
	return channels[0] ?? primary;
}

async function activeChannels(slack: Slack, channels: string[], owner: string) {
	const infos = await Promise.all(
		channels.map(async (channel) => ({ channel, info: await slack.channelInfo(channel) })),
	);
	const active = infos.filter(({ info }) => !info.is_archived);
	const usable = active.length ? active : infos.slice(0, 1);
	for (const { channel, info } of usable)
		if (info.purpose?.value !== owner) await slack.setChannelPurpose(channel, owner);
	return usable.map(({ channel }) => channel);
}

export async function archiveAdmissionsChannel(slack: Slack, period: Period) {
	const channels = await slack.findOwnedPrivateChannels(
		admissionsChannelAliases(period.applicationStartAt, period._id),
		`admissions:${period._id}`,
	);
	for (const channel of channels) await slack.archiveChannel(channel);
}

export function admissionsSlack() {
	const config = slackConfig();
	if (!config) throw new Error("SLACK_BOT_TOKEN er ikke satt for opptaksvarsler.");
	return slackClient(config);
}
