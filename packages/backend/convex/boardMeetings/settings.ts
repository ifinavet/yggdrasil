import {
	buildMeetingDates,
	type MeetingSettings,
	meetingSettingsSchema,
} from "@workspace/shared/board-meetings";
import { getOsloDay } from "@workspace/shared/time";
import { v } from "convex/values";
import { type MutationCtx, mutation, query } from "../functions";
import { parseOrThrow } from "../lib/validators";
import { requireBoard } from "./access";
import { findSettings, findUpcomingMeetings } from "./helper";
import type { Meeting } from "./rules";
import { settingsFields } from "./schema";
import { buildSecretaryOverrides, listBoardMembers } from "./secretaries";

export const get = query({
	args: {},
	returns: v.union(v.object(settingsFields), v.null()),
	handler: async (ctx) => {
		await requireBoard(ctx);
		const settings = await findSettings(ctx);
		if (!settings) return null;
		const { _id, _creationTime, secretaryOverrides: _overrides, ...fields } = settings;
		return fields;
	},
});

function isUntouched(meeting: Meeting, { time, room }: MeetingSettings) {
	const { date, slot, cancelled, secretary } = meeting;
	return (
		slot === date && !cancelled && !secretary && meeting.time === time && meeting.room === room
	);
}

export const secretaries = query({
	args: {},
	returns: v.array(
		v.object({
			userId: v.id("users"),
			name: v.string(),
			position: v.string(),
			included: v.boolean(),
		}),
	),
	handler: async (ctx) => {
		await requireBoard(ctx);
		return await listBoardMembers(ctx, (await findSettings(ctx))?.secretaryOverrides);
	},
});

async function rebuildSeries(
	ctx: MutationCtx,
	settings: MeetingSettings,
	previousSettings: MeetingSettings | null,
) {
	const now = Date.now();
	const today = getOsloDay(now);
	const upcoming = await findUpcomingMeetings(ctx, today);
	const replaceableMeetings = upcoming.filter(
		(meeting) =>
			previousSettings &&
			isUntouched(meeting, previousSettings) &&
			!meeting.announced &&
			(meeting.leaseUntil ?? 0) <= now,
	);
	const retainedMeetings = upcoming.filter((meeting) => !replaceableMeetings.includes(meeting));
	const occupied = new Set(retainedMeetings.flatMap(({ slot, date }) => [slot, date]));
	const { time, room } = settings;

	await Promise.all(replaceableMeetings.map(({ _id }) => ctx.db.delete(_id)));
	await Promise.all(
		buildMeetingDates(settings)
			.filter((date) => date > today && !occupied.has(date))
			.map((date) => ctx.db.insert("boardMeetings", { date, slot: date, time, room })),
	);
}

export const save = mutation({
	args: { ...settingsFields, secretaries: v.array(v.id("users")) },
	returns: v.null(),
	handler: async (ctx, { secretaries, ...args }) => {
		await requireBoard(ctx);
		const settings = parseOrThrow(meetingSettingsSchema, args, "Innstillingene er ugyldige.");
		const stored = {
			...settings,
			secretaryOverrides: buildSecretaryOverrides(await listBoardMembers(ctx), secretaries),
		};
		const savedSettings = await findSettings(ctx);
		if (savedSettings) await ctx.db.replace(savedSettings._id, stored);
		else await ctx.db.insert("boardMeetingSettings", stored);
		await rebuildSeries(ctx, settings, savedSettings);
		return null;
	},
});
