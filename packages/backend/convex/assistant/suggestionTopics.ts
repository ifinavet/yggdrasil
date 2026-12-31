import { formatInsightSemester, getNextSemester } from "@workspace/shared/insight";
import { isBoardMember } from "@workspace/shared/organization/position";
import {
	type CalendarSemester,
	formatDay,
	getLatestSemester,
	hasDeadlinePassed,
	hasSemesterEnded,
	TERM_BY_SEMESTER,
} from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import { isBoardCaller } from "../boardMeetings/access";
import { findSettings } from "../boardMeetings/helper";
import { calculateNoticeDate } from "../boardMeetings/rules";
import { findNextMeeting } from "../boardMeetings/straffepils";
import { findLatestCampaign } from "../feedback/delivery/campaigns";
import { findCampaignReport } from "../feedback/reports/helpers";
import type { QueryCtx } from "../functions";
import { findSemester } from "../semesterPlanning/semesters/helper";
import type { loadCaller } from "./caller";
import { loadEventTasks } from "./eventTasks";
import { listAreaDocuments } from "./library";

export type Situation = Awaited<ReturnType<typeof loadCaller>> & { now: number; today: string };
type Suggestion = { question: string; isTimely?: boolean };

type Topic = Readonly<{
	tools: readonly string[];
	suggest: (ctx: QueryCtx, situation: Situation) => Suggestion[] | Promise<Suggestion[]>;
}>;

type EventTasks = Awaited<ReturnType<typeof loadEventTasks>>["events"][number];

const buildSemesterRef = ({ semester, year }: CalendarSemester) => ({
	term: TERM_BY_SEMESTER[semester],
	year,
});

const formatSemester = (semester: CalendarSemester) =>
	formatInsightSemester(semester).toLowerCase();

function suggestTaskQuestion(event: EventTasks, { now, today }: Situation): Suggestion[] {
	const dueDates = event.remainingSteps.flatMap(({ dueDate }) => dueDate ?? []);
	const isUpcoming = event.eventStart >= now;
	const hasOpenDeadline = dueDates.some((dueDate) => dueDate >= today);
	if (event.remainingSteps.length === 0 || !(isUpcoming || hasOpenDeadline)) return [];
	return [
		{
			question: `Hva gjenstår ${isUpcoming ? "før" : "etter"} «${event.title}»?`,
			isTimely: dueDates.some((dueDate) => dueDate <= today),
		},
	];
}

async function hasFinishedReport(ctx: QueryCtx, eventId: Id<"events">) {
	const campaign = await findLatestCampaign(ctx, eventId);
	const report = campaign && (await findCampaignReport(ctx, campaign._id));
	return Boolean(report && report.status !== "building" && report.totalResponses > 0);
}

const organizedEvents: Topic = {
	tools: ["get_event_tasks", "get_event_feedback"],
	suggest: async (ctx, situation) => {
		const { events } = await loadEventTasks(ctx, situation);
		const heldEvents = events.filter(({ eventStart }) => eventStart < situation.now);
		const finishedReports = await Promise.all(
			heldEvents.map(({ eventId }) => hasFinishedReport(ctx, eventId)),
		);
		const reportedEvent = heldEvents.find((_event, index) => finishedReports[index]);
		const openEvent = events.find(
			({ eventStart, isRegistrationOpen, isExternal }) =>
				eventStart >= situation.now && isRegistrationOpen && !isExternal,
		);
		return [
			...events.flatMap((event) => suggestTaskQuestion(event, situation)),
			...(reportedEvent
				? [{ question: `Hva syntes studentene om «${reportedEvent.title}»?` }]
				: []),
			...(openEvent ? [{ question: `Hvor mange er påmeldt til «${openEvent.title}»?` }] : []),
		];
	},
};

function suggestPlanQuestion(
	semester: Doc<"semesters"> | null,
	label: string,
	today: string,
): Suggestion {
	if (!semester || semester.status === "draft")
		return { question: `Hvilke bedrifter bør vi kontakte før ${label}?` };
	if (semester.planFinalizedAt) return { question: `Hvordan ser planen for ${label} ut?` };
	const { applicationDeadline } = semester;
	if (semester.status === "closed" || hasDeadlinePassed(semester, today))
		return { question: `Hvilke datoer er ledige ${label}?`, isTimely: true };
	return {
		question: applicationDeadline
			? `Hvilke bedrifter bør vi kontakte før søknadsfristen ${formatDay(applicationDeadline, "dayMonth")}?`
			: `Hvilke bedrifter bør vi kontakte før ${label}?`,
		isTimely: true,
	};
}

const semesterPlan: Topic = {
	tools: ["get_semester_plan"],
	suggest: async (ctx, { profile, now, today }) => {
		if (!profile.canPlanSemester) return [];
		const nextSemester = getNextSemester(getLatestSemester(now));
		const { year, term } = buildSemesterRef(nextSemester);
		const semester = await findSemester(ctx, year, term);
		return [suggestPlanQuestion(semester, formatSemester(nextSemester), today)];
	},
};

const boardMeetings: Topic = {
	tools: ["get_board_meetings"],
	suggest: async (ctx, { now, today }) => {
		if (!(await isBoardCaller(ctx))) return [];
		const [meeting, settings] = await Promise.all([findNextMeeting(ctx, now), findSettings(ctx)]);
		if (!meeting) return [];
		return [
			{
				question: `Hvem er referent på styremøtet ${formatDay(meeting.date, "dayMonth")}?`,
				isTimely: settings !== null && calculateNoticeDate(meeting, settings) <= today,
			},
		];
	},
};

const semesterResults: Topic = {
	tools: ["get_statistics", "get_event_figures", "get_study_programs"],
	suggest: (_ctx, { now }) => {
		const semester = getLatestSemester(now);
		const idea = { question: "Hvordan kan vi få flere studenter på arrangementene?" };
		if (!hasSemesterEnded(buildSemesterRef(semester), now)) return [idea];
		const label = formatSemester(semester);
		return [
			{ question: `Hvordan gikk arrangementene ${label}?`, isTimely: true },
			{ question: `Hvilke studieprogram hadde lavest oppmøte ${label}?` },
			idea,
		];
	},
};

const responsibilities: Topic = {
	tools: ["get_organization"],
	suggest: (_ctx, { profile: { position, groups } }) => [
		...(position && isBoardMember({ position })
			? [{ question: "Hva har jeg ansvar for i vervet mitt?" }]
			: []),
		...(groups.some(({ isLeader }) => isLeader)
			? [{ question: "Hva har jeg ansvar for som gruppeleder?" }]
			: []),
		...(groups.some(({ isMember }) => isMember) ? [{ question: "Hva gjør gruppen min?" }] : []),
	],
};

async function findHeldMeetingDate(ctx: QueryCtx, today: string) {
	for (const { meetingDate } of await listAreaDocuments(ctx, "boardMeetings")) {
		if (!meetingDate || meetingDate >= today) continue;
		const meetings = await ctx.db
			.query("boardMeetings")
			.withIndex("by_date", (q) => q.eq("date", meetingDate))
			.collect();
		if (meetings.length === 0 || meetings.some(({ cancelled }) => !cancelled)) return meetingDate;
	}
	return null;
}

const minutes: Topic = {
	tools: [],
	suggest: async (ctx, { today }) => {
		const meetingDate = await findHeldMeetingDate(ctx, today);
		return meetingDate
			? [{ question: `Hva ble vedtatt på styremøtet ${formatDay(meetingDate, "dayMonthYear")}?` }]
			: [];
	},
};

export const listUpcomingEvents = (ctx: QueryCtx, now: number, limit: number) =>
	ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) => q.gte("eventStart", now))
		.filter((q) => q.eq(q.field("published"), true))
		.take(limit);

const upcomingEvents: Topic = {
	tools: ["get_events"],
	suggest: async (ctx, { now }) => {
		const [event] = await listUpcomingEvents(ctx, now, 1);
		return event ? [{ question: "Hvilke arrangementer har vi fremover?" }] : [];
	},
};

const routines: Topic = {
	tools: [],
	suggest: () => [{ question: "Hvordan holder jeg en bedpres?" }],
};

const companies: Topic = {
	tools: ["get_companies", "get_products"],
	suggest: () => [
		{ question: "Hva koster en bedriftspresentasjon?" },
		{ question: "Hvilke bedrifter har hatt flest arrangementer hos oss?" },
	],
};

export const TOPICS: readonly Topic[] = [
	organizedEvents,
	semesterPlan,
	boardMeetings,
	semesterResults,
	responsibilities,
	minutes,
	upcomingEvents,
	routines,
	companies,
];

export const listTopicSuggestions = (ctx: QueryCtx, situation: Situation) =>
	Promise.all(
		TOPICS.map(async ({ tools, suggest }) => ({
			tools,
			suggestions: await suggest(ctx, situation),
		})),
	);
