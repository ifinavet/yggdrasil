"use node";

import {
	buildRoomKey,
	isPrivateDraft,
	MIN_INTERVIEW_NOTICE_MS,
	makeSchedulingDays,
	makeSchedulingSlots,
	matchInterviews,
	type SchedulingCandidate,
	type SchedulingInterviewer,
	suggestSlots,
} from "@workspace/shared/admissions";
import {
	convertOsloDateTime,
	formatClockTime,
	getLocalDateMinute,
	listCalendarDays,
	MINUTE_MS,
} from "@workspace/shared/time";
import type { FunctionReturnType } from "convex/server";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx, action } from "../../functions";
import { readGoogleConfig } from "../../iam/config";
import { createCalendarClient, readExternalBusy } from "../../iam/googleCalendar";
import { buildOwnedEventMap } from "./calendarEvents";

export const sources = action({
	args: { periodId: v.id("admissionPeriods"), interviewerId: v.id("users") },
	handler: async (
		ctx,
		{ periodId, interviewerId },
	): Promise<Array<{ id: string; name: string; selected: boolean; readable: boolean }>> => {
		const access = await ctx.runQuery(internal.admissions.internal.calendarAccess, {
			periodId,
			interviewerId,
		});
		const selectedIds: string[] = access.interviewer.selectedCalendarIds;
		const config = readGoogleConfig();
		const calendarClient = createCalendarClient(config, access.email);
		const calendars = await calendarClient.listCalendars();
		const defaultCalendars = calendars.filter((calendar) =>
			/navet|timeplan|timetable/i.test(calendar.summary ?? ""),
		);
		const selectedDefaultIds = new Set(defaultCalendars.map((calendar) => calendar.id));
		return await Promise.all(
			calendars.map(async (calendar) => {
				let isReadable = true;
				try {
					await calendarClient.queryBusyTimes(
						[calendar.id],
						new Date(access.period.interviewStartAt).toISOString(),
						new Date(access.period.interviewEndAt).toISOString(),
					);
					await calendarClient.listEvents(
						calendar.id,
						new Date(access.period.interviewStartAt).toISOString(),
						new Date(access.period.interviewEndAt).toISOString(),
					);
				} catch {
					isReadable = false;
				}
				return {
					id: calendar.id,
					name: calendar.summary ?? "Google Calendar",
					selected: selectedIds.length
						? selectedIds.includes(calendar.id)
						: selectedDefaultIds.has(calendar.id),
					readable: isReadable,
				};
			}),
		);
	},
});

function buildBusyWindows(
	intervals: ReadonlyArray<{ start: number; end: number }>,
	timeZone: string,
) {
	return intervals.flatMap((interval) => {
		const first = getLocalDateMinute(interval.start, timeZone);
		const last = getLocalDateMinute(interval.end - 1, timeZone);
		return listCalendarDays(first.day, last.day, timeZone).map((day) => ({
			day,
			start: day === first.day ? first.minute : 0,
			end: day === last.day ? last.minute + 1 : 1440,
		}));
	});
}

type ScheduleContext = FunctionReturnType<
	typeof internal.admissions.interviews.schedule.scheduleContext
>;
type ExistingInterview = ScheduleContext["existingInterviews"][number];

async function loadSchedulingInputs(context: ScheduleContext, pinned: ExistingInterview[]) {
	const { period } = context;
	const config = readGoogleConfig();
	if (!config)
		throw new ConvexError("Google Calendar mangler tjenestekonto eller Workspace-konfigurasjon.");
	if (context.interviewers.filter((person) => person.selectedCalendarIds.length > 0).length < 2)
		throw new ConvexError(
			"Velg kalendere for minst to intervjuere under Kalendere før du finner tider.",
		);
	const schedulingInterviewers: SchedulingInterviewer[] = await Promise.all(
		context.interviewers.map(async (person) => {
			const calendarIds = person.selectedCalendarIds;
			if (!calendarIds.length) return { id: person.userId, busy: null };
			const client = createCalendarClient(config, person.email);
			const ownedEvents = await buildOwnedEventMap(
				context.existingInterviews.filter((interview) =>
					interview.interviewerIds.includes(person.userId),
				),
				period._id,
			);
			const externalBusy = await readExternalBusy(
				client,
				calendarIds,
				new Date(period.interviewStartAt).toISOString(),
				new Date(period.interviewEndAt).toISOString(),
				ownedEvents,
			);
			const published = pinned
				.filter((interview) => interview.interviewerIds.includes(person.userId))
				.map(({ startAt, endAt }) => ({
					start: startAt,
					end: endAt + period.buffer * MINUTE_MS,
				}));
			return {
				id: person.userId,
				busy: buildBusyWindows([...externalBusy.flat(), ...published], period.timezone),
			};
		}),
	);
	const days = makeSchedulingDays(period.interviewStartAt, period.interviewEndAt, period.timezone);
	const startAtByKey = new Map<string, number>();
	const rooms = pinned.map((interview) => ({ ...interview, key: buildRoomKey(interview.room) }));
	const slots = makeSchedulingSlots(period, days).flatMap((slot) => {
		const slotKey = `${slot.day}/${slot.start}`;
		const startAt =
			startAtByKey.get(slotKey) ?? convertOsloDateTime(slot.day, formatClockTime(slot.start));
		startAtByKey.set(slotKey, startAt);
		if (
			startAt < Math.max(period.interviewStartAt, Date.now() + MIN_INTERVIEW_NOTICE_MS) ||
			startAt + period.duration * MINUTE_MS > period.interviewEndAt
		)
			return [];
		const key = buildRoomKey(slot.room);
		if (
			rooms.some(
				(interview) =>
					interview.key === key &&
					interview.startAt < startAt + period.duration * MINUTE_MS &&
					startAt < interview.endAt,
			)
		)
			return [];
		return [{ ...slot, startAt }];
	});
	return { team: schedulingInterviewers, slots };
}

export const generateSchedule = action({
	args: { periodId: v.id("admissionPeriods"), expectedRevision: v.number() },
	handler: async (ctx: ActionCtx, { periodId, expectedRevision }): Promise<{ count: number }> => {
		const context = await ctx.runQuery(internal.admissions.interviews.schedule.scheduleContext, {
			periodId,
		});
		if (context.period.revision !== expectedRevision)
			throw new ConvexError("Opptaket er endret. Last inn på nytt før du lager planen.");
		const { period } = context;
		const pinned = context.existingInterviews.filter(
			(interview) =>
				!isPrivateDraft(interview, false) ||
				interview.manualRoom ||
				(interview.manualRoom === undefined &&
					interview.room !== period.room &&
					!period.additionalRooms?.includes(interview.room)),
		);
		const pinnedIds = new Set(pinned.map((interview) => interview.applicationId));
		const { team: schedulingInterviewers, slots } = await loadSchedulingInputs(context, pinned);
		const eligibleCandidates = context.candidates.filter(
			(candidate) =>
				!pinnedIds.has(candidate.applicationId) &&
				candidate.existingInterview?.status !== "cancelled",
		);
		const candidates: SchedulingCandidate[] = eligibleCandidates.map((candidate) => ({
			id: candidate.applicationId,
			availability: candidate.availability,
		}));
		const assignments = matchInterviews(candidates, slots, schedulingInterviewers);
		const matchedIds = new Set(assignments.map((row) => row.candidateId));
		const unmatchedDrafts = eligibleCandidates.filter(
			(candidate) => candidate.existingInterview && !matchedIds.has(candidate.applicationId),
		);
		if (unmatchedDrafts.length)
			throw new ConvexError(
				`Fant ikke ledig tid for ${unmatchedDrafts.length} eksisterende utkast. Planen er uendret. Flytt eller avlys utkastene før du prøver igjen.`,
			);
		const slotsById = new Map(slots.map((slot) => [slot.id, slot]));
		const savedAssignments = assignments.map((assignment) => {
			const slot = slotsById.get(assignment.slotId);
			if (!slot) throw new ConvexError("Kunne ikke bygge en gyldig intervjutid.");

			return {
				applicationId: assignment.candidateId as Id<"admissionApplications">,
				startAt: slot.startAt,
				interviewerIds: assignment.interviewers as Id<"users">[],
				room: slot.room,
			};
		});
		const result = await ctx.runMutation(internal.admissions.interviews.schedule.saveSchedule, {
			periodId,
			expectedRevision,
			assignments: savedAssignments,
		});
		return { count: result.count };
	},
});

export const suggestTimes = action({
	args: { applicationId: v.id("admissionApplications"), periodId: v.id("admissionPeriods") },
	handler: async (
		ctx: ActionCtx,
		{ applicationId, periodId },
	): Promise<
		{ startAt: number; room: string; interviewerIds: Id<"users">[]; withinAvailability: boolean }[]
	> => {
		const context = await ctx.runQuery(internal.admissions.interviews.schedule.scheduleContext, {
			periodId,
		});
		const candidate = context.candidates.find((item) => item.applicationId === applicationId);
		if (!candidate) throw new ConvexError("Fant ikke søknaden i opptaket.");
		const unrelatedInterviews = context.existingInterviews.filter(
			(interview) => interview.applicationId !== applicationId,
		);
		const { team: schedulingInterviewers, slots } = await loadSchedulingInputs(
			context,
			unrelatedInterviews,
		);
		return suggestSlots(
			{ id: applicationId, availability: candidate.availability },
			slots,
			schedulingInterviewers,
			[],
		).map(({ slot, interviewers, withinAvailability }) => ({
			startAt: slot.startAt,
			room: slot.room,
			interviewerIds: interviewers as Id<"users">[],
			withinAvailability,
		}));
	},
});
