import { meetingPlanSchema } from "@workspace/shared/board-meetings";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { formatDay, getOsloDay } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { findSettings, loadSeries } from "../../boardMeetings/helper";
import { calculateNoticeDate, type Meeting, type Plan } from "../../boardMeetings/rules";
import { loadSecretaryNames } from "../../boardMeetings/secretaries";
import { findNextMeeting } from "../../boardMeetings/straffepils";
import type { MutationCtx, QueryCtx } from "../../functions";
import { getPlanRights } from "../../semesterPlanning/access";
import {
	type Action,
	buildTextInput,
	dateInput,
	defineAction,
	getChange,
	requireMatch,
	requirePersonMatch,
	timeInput,
} from "./define";
import { findInternal } from "./targets";

const { meetings } = api.boardMeetings;

const isAllowed = async (ctx: QueryCtx, userId: Id<"users">) =>
	(await getPlanRights(ctx, userId)).canManageAccess;

const meetingInput = dateInput.describe("Datoen møtet har nå, som ÅÅÅÅ-MM-DD.");
const roomInput = meetingPlanSchema.shape.room.describe("Rommet møtet er i.");

const formatMeetingTime = ({ date, time }: Pick<Plan, "date" | "time">) =>
	`${formatDay(date, "longNoYear")} kl. ${time}`;

async function buildMeetingUndo(ctx: QueryCtx, { _id: meetingId }: Meeting) {
	const { announceAfter = 0 } = (await ctx.db.get(meetingId)) ?? {};
	return { meetingUndo: { meetingId, announceAfter, undoUntil: Date.now() + UNDO_WINDOW_MS } };
}

const getMeetingPath = ({ _id }: Meeting) => `/meetings/${_id}`;

async function requireMeeting(ctx: MutationCtx, date: string) {
	const sameDayMeetings = await ctx.db
		.query("boardMeetings")
		.withIndex("by_date", (q) => q.eq("date", date))
		.take(10);
	return requireMatch(
		sameDayMeetings.filter(({ cancelled }) => !cancelled),
		formatMeetingTime,
		"Det er ikke noe styremøte den dagen. Se datoene i get_board_meetings.",
	);
}

async function isInvitationDue(ctx: MutationCtx, plan: Pick<Plan, "date" | "time" | "room">) {
	const settings = await findSettings(ctx);
	return settings !== null && calculateNoticeDate(plan, settings) <= getOsloDay(Date.now());
}

async function formatTitle(
	ctx: MutationCtx,
	title: string,
	{ announced, plan }: { announced?: unknown; plan: Pick<Plan, "date" | "time" | "room"> },
) {
	if (announced) return `${title} og varsle styret`;
	return (await isInvitationDue(ctx, plan)) ? `${title} og send innkalling` : title;
}

export const create: Action = defineAction({
	description: "Opprett et styremøte.",
	input: z.object({ date: dateInput, time: timeInput, room: roomInput }),
	isAllowed,
	plan: async (ctx, plan) => ({
		title: await formatTitle(ctx, "Opprett styremøte", { plan }),
		changes: [
			{ label: "Tid", to: formatMeetingTime(plan) },
			{ label: "Rom", to: plan.room },
		],
		path: "/meetings",
		save: () => ctx.runMutation(meetings.create, plan),
	}),
});

export const reschedule: Action = defineAction({
	description: "Flytt et styremøte til en annen dag, et annet klokkeslett eller et annet rom.",
	input: z.object({
		meeting: meetingInput,
		date: dateInput.optional(),
		time: timeInput.optional(),
		room: roomInput.optional(),
	}),
	isAllowed,
	plan: async (ctx, { meeting, ...newPlan }) => {
		const currentMeeting = await requireMeeting(ctx, meeting);
		const plan = {
			date: newPlan.date ?? currentMeeting.date,
			time: newPlan.time ?? currentMeeting.time,
			room: newPlan.room ?? currentMeeting.room,
		};
		return {
			title: await formatTitle(ctx, "Flytt styremøte", {
				announced: currentMeeting.announced,
				plan,
			}),
			changes: [
				...getChange("Tid", formatMeetingTime(currentMeeting), formatMeetingTime(plan)),
				...getChange("Rom", currentMeeting.room, plan.room),
			],
			path: getMeetingPath(currentMeeting),
			saveWithUndo: async () => {
				await ctx.runMutation(meetings.reschedule, { meetingId: currentMeeting._id, ...plan });
				return await buildMeetingUndo(ctx, currentMeeting);
			},
		};
	},
});

export const setSecretary: Action = defineAction({
	description: "Bytt referent på et styremøte.",
	input: z.object({
		meeting: meetingInput,
		secretary: buildTextInput(100).describe("Navnet på en i styret."),
	}),
	isAllowed,
	plan: async (ctx, input) => {
		const currentMeeting = await requireMeeting(ctx, input.meeting);
		const { board, findSecretary } = await loadSeries(ctx, Date.now());
		const newSecretary = requirePersonMatch(
			board,
			input.secretary,
			`Fant ingen i styret med det navnet. Styret er ${board.map(({ name }) => name).join(", ")}.`,
		);
		const currentSecretary = findSecretary(currentMeeting);
		const names = await loadSecretaryNames(ctx, board, currentSecretary ? [currentSecretary] : []);
		return {
			title: await formatTitle(
				ctx,
				`Bytt referent ${formatDay(currentMeeting.date, "longNoYear")}`,
				{
					announced: currentMeeting.announced,
					plan: currentMeeting,
				},
			),
			changes:
				currentSecretary === newSecretary.userId
					? []
					: [
							{
								label: "Referent",
								from: currentSecretary && names.get(currentSecretary),
								to: newSecretary.name,
							},
						],
			path: getMeetingPath(currentMeeting),
			saveWithUndo: async () => {
				await ctx.runMutation(meetings.setSecretary, {
					meetingId: currentMeeting._id,
					userId: newSecretary.userId,
				});
				return await buildMeetingUndo(ctx, currentMeeting);
			},
		};
	},
});

export const cancel: Action = defineAction({
	destructiveLabel: "Avlys møtet",
	description: "Avlys et styremøte.",
	input: z.object({ meeting: meetingInput }),
	isAllowed,
	plan: async (ctx, input) => {
		const currentMeeting = await requireMeeting(ctx, input.meeting);
		if (currentMeeting.date < getOsloDay(Date.now()))
			throw new ConvexError("Møtet er allerede holdt.");
		return {
			title: currentMeeting.announced ? "Avlys styremøte og varsle styret" : "Avlys styremøte",
			changes: [
				{ label: "Tid", to: formatMeetingTime(currentMeeting) },
				{ label: "Rom", to: currentMeeting.room },
			],
			path: getMeetingPath(currentMeeting),
			saveWithUndo: async () => {
				await ctx.runMutation(meetings.cancel, { meetingId: currentMeeting._id });
				return await buildMeetingUndo(ctx, currentMeeting);
			},
		};
	},
});

export const giveStraffepils: Action = defineAction({
	description: "Gi en intern en straffepils til neste styremøte.",
	input: z.object({
		person: buildTextInput(100).describe("Navnet på den som får straffepilsen."),
		reason: buildTextInput(200).optional().describe("Grunnen, hvis brukeren sa den."),
	}),
	isAllowed,
	plan: async (ctx, { person, reason }) => {
		const { userId, name } = await findInternal(ctx, person);
		const nextMeeting = await findNextMeeting(ctx, Date.now());
		if (!nextMeeting) throw new ConvexError("Det er ikke satt opp noe nytt styremøte.");
		return {
			title: `Straffepils til ${name}`,
			changes: [
				...(reason ? [{ label: "Grunn", to: reason }] : []),
				{ label: "Styremøte", to: formatDay(nextMeeting.date, "longNoYear") },
			],
			path: getMeetingPath(nextMeeting),
			saveWithUndo: async () => ({ straffepilsId: await ctx.db.insert("straffepils", { userId }) }),
		};
	},
});
