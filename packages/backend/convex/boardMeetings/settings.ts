import {
	type MeetingSettings,
	meetingDates,
	meetingSettingsSchema,
} from "@workspace/shared/board-meetings";
import { osloToday } from "@workspace/shared/time";
import { v } from "convex/values";
import { type MutationCtx, mutation, query } from "../functions";
import { parseOrThrow } from "../lib/validators";
import { requireBoard } from "./access";
import { currentSettings, upcomingMeetings } from "./helper";
import type { Meeting } from "./rules";
import { settingsFields } from "./schema";

export const get = query({
	args: {},
	returns: v.union(v.object(settingsFields), v.null()),
	handler: async (ctx) => {
		await requireBoard(ctx);
		const settings = await currentSettings(ctx);
		if (!settings) return null;
		const { _id, _creationTime, ...fields } = settings;
		return fields;
	},
});

function isUntouched({ date, time, room, slot, cancelled }: Meeting, settings: MeetingSettings) {
	return slot === date && !cancelled && time === settings.time && room === settings.room;
}

async function rebuildSeries(
	ctx: MutationCtx,
	settings: MeetingSettings,
	replaced: MeetingSettings | null,
) {
	const now = Date.now();
	const today = osloToday(now);
	const upcoming = await upcomingMeetings(ctx, today);
	const replaceable = upcoming.filter(
		(meeting) =>
			replaced &&
			isUntouched(meeting, replaced) &&
			!meeting.announced &&
			(meeting.leaseUntil ?? 0) <= now,
	);
	const kept = upcoming.filter((meeting) => !replaceable.includes(meeting));
	const occupied = new Set(kept.flatMap(({ slot, date }) => [slot, date]));
	const { time, room } = settings;

	await Promise.all(replaceable.map(({ _id }) => ctx.db.delete(_id)));
	await Promise.all(
		meetingDates(settings)
			.filter((date) => date > today && !occupied.has(date))
			.map((date) => ctx.db.insert("boardMeetings", { date, slot: date, time, room })),
	);
}

export const save = mutation({
	args: settingsFields,
	returns: v.null(),
	handler: async (ctx, args) => {
		await requireBoard(ctx);
		const settings = parseOrThrow(meetingSettingsSchema, args, "Innstillingene er ugyldige.");
		const current = await currentSettings(ctx);
		if (current) await ctx.db.replace(current._id, settings);
		else await ctx.db.insert("boardMeetingSettings", settings);
		await rebuildSeries(ctx, settings, current);
		return null;
	},
});
