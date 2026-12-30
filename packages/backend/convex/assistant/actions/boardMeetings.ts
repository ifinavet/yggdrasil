import { formatDay, getOsloDay } from "@workspace/shared/time";
import { matchesSearch } from "@workspace/shared/utils";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { findSettings, loadSeries } from "../../boardMeetings/helper";
import { calculateNoticeDate, type Meeting, type Plan } from "../../boardMeetings/rules";
import { loadSecretaryNames } from "../../boardMeetings/secretaries";
import { findNextMeeting, listInternalNames } from "../../boardMeetings/straffepils";
import type { MutationCtx, QueryCtx } from "../../functions";
import { getPlanRights } from "../../semesterPlanning/access";
import { type Action, dateInput, defineAction, getChange, requireMatch, timeInput } from "./define";

const { meetings } = api.boardMeetings;

const isAllowed = async (ctx: QueryCtx, userId: Id<"users">) =>
	(await getPlanRights(ctx, userId)).canManageAccess;

const meeting = dateInput.describe("Datoen møtet har nå, som ÅÅÅÅ-MM-DD.");
const room = z.string().trim().min(1).max(60).describe("Rommet møtet er i.");

const formatMeetingTime = ({ date, time }: Pick<Plan, "date" | "time">) =>
	`${formatDay(date, "longNoYear")} kl. ${time}`;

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
	input: z.object({ date: dateInput, time: timeInput, room }),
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
		meeting,
		date: dateInput.optional(),
		time: timeInput.optional(),
		room: room.optional(),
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
			save: () => ctx.runMutation(meetings.reschedule, { meetingId: currentMeeting._id, ...plan }),
		};
	},
});

export const setSecretary: Action = defineAction({
	description: "Bytt referent på et styremøte.",
	input: z.object({
		meeting,
		secretary: z.string().trim().min(1).max(100).describe("Navnet på en i styret."),
	}),
	isAllowed,
	plan: async (ctx, input) => {
		const currentMeeting = await requireMeeting(ctx, input.meeting);
		const { board, findSecretary } = await loadSeries(ctx, Date.now());
		const newSecretary = requireMatch(
			board.filter(({ name }) => matchesSearch([name], input.secretary)),
			({ name }) => name,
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
			save: () =>
				ctx.runMutation(meetings.setSecretary, {
					meetingId: currentMeeting._id,
					userId: newSecretary.userId,
				}),
		};
	},
});

export const cancel: Action = defineAction({
	description: "Avlys et styremøte.",
	input: z.object({ meeting }),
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
			save: () => ctx.runMutation(meetings.cancel, { meetingId: currentMeeting._id }),
		};
	},
});

export const giveStraffepils: Action = defineAction({
	description: "Gi en intern en straffepils til neste styremøte.",
	input: z.object({
		person: z.string().trim().min(1).max(100).describe("Navnet på den som får straffepilsen."),
		reason: z.string().trim().min(1).max(200).optional().describe("Grunnen, hvis brukeren sa den."),
	}),
	isAllowed,
	plan: async (ctx, { person, reason }) => {
		const { userId, name } = requireMatch(
			(await listInternalNames(ctx)).filter(({ name }) => matchesSearch([name], person)),
			({ name }) => name,
			"Fant ingen interne med det navnet.",
		);
		const nextMeeting = await findNextMeeting(ctx, Date.now());
		if (!nextMeeting) throw new ConvexError("Det er ikke satt opp noe nytt styremøte.");
		return {
			title: `Straffepils til ${name}`,
			changes: [
				...(reason ? [{ label: "Grunn", to: reason }] : []),
				{ label: "Styremøte", to: `Styremøtet ${formatDay(nextMeeting.date, "longNoYear")}` },
			],
			path: getMeetingPath(nextMeeting),
			save: () => ctx.db.insert("straffepils", { userId }),
		};
	},
});
