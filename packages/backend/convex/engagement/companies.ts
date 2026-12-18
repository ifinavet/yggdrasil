import { TREND_METRICS } from "@workspace/shared/engagement";
import { type HighlightTotals, highlightTotals } from "@workspace/shared/feedback/report";
import { DAY_MS, eventSemesterRange, getEventSemester } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { internalRoles, requireRole } from "../auth/accessRights";
import { companyWithLogo, eventSemesterValidator } from "../events/queries";
import { buildAudience, uniqueStudents } from "./audience";
import {
	averageMetrics,
	byCompany,
	type CompanyEvent,
	compareMetrics,
	computeMetrics,
	getRegistrants,
	pickMetrics,
	sumBy,
	tallyCounts,
} from "./companyMetrics";
import {
	getLateUnregistrations,
	pastEventRow,
	pastRowLoaders,
	type SemesterEvent,
	type SemesterKey,
	semesterEvents,
	studentLookup,
	unregistrationsLoggedFrom,
} from "./queries";
import { eventStatsAt } from "./stats";

const HISTORY_SEMESTERS = 4;
const MAX_EARLIER_EVENTS = 50;
const MAX_CAMPAIGNS_PER_EVENT = 10;

async function eventFeedback(ctx: QueryCtx, eventId: Id<"events">) {
	const campaigns = await ctx.db
		.query("feedbackCampaigns")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.take(MAX_CAMPAIGNS_PER_EVENT);
	const totals: HighlightTotals[] = [];
	for (const campaign of campaigns) {
		const report = await ctx.db
			.query("feedbackReports")
			.withIndex("by_campaignId", (q) => q.eq("campaignId", campaign._id))
			.first();
		if (report && report.status !== "building") totals.push(highlightTotals(report.questions));
	}
	return totals.length === 0
		? null
		: {
				ratingSum: sumBy(totals, ({ ratingSum }) => ratingSum),
				ratings: sumBy(totals, ({ ratings }) => ratings),
				wantToWork: sumBy(totals, ({ wantToWork }) => wantToWork),
				employmentAnswers: sumBy(totals, ({ employmentAnswers }) => employmentAnswers),
			};
}

function semestersUpTo(key: SemesterKey) {
	const keys = [key];
	while (keys.length < HISTORY_SEMESTERS) {
		const last = keys[keys.length - 1] as SemesterKey;
		keys.push(getEventSemester(eventSemesterRange(last.semester, last.year).start - DAY_MS));
	}
	return keys.reverse();
}

async function earlierRegistrants(ctx: QueryCtx, companyId: Id<"companies">, key: SemesterKey) {
	const before = eventSemesterRange(key.semester, key.year).start;
	const [first] = semestersUpTo(getEventSemester(before - DAY_MS)) as [SemesterKey];
	const since = eventSemesterRange(first.semester, first.year).start;
	const events = await ctx.db
		.query("events")
		.withIndex("by_hostingCompany_and_eventStart", (q) =>
			q.eq("hostingCompany", companyId).gte("eventStart", since).lt("eventStart", before),
		)
		.take(MAX_EARLIER_EVENTS);
	const stats = await Promise.all(
		events
			.filter(({ published }) => published)
			.map((event) => eventStatsAt(ctx, event, Number.POSITIVE_INFINITY)),
	);
	return new Set(stats.flatMap(({ registrants }) => registrants));
}

function returningIn(companyEvent: CompanyEvent, earlier: Set<Id<"users">>) {
	return getRegistrants(companyEvent).filter((userId) => earlier.has(userId)).length;
}

function registrantRows(events: readonly CompanyEvent[]) {
	return events.flatMap((companyEvent) =>
		getRegistrants(companyEvent).map((userId) => ({ userId })),
	);
}

async function detailedEvents(ctx: QueryCtx, key: SemesterKey, now: number) {
	const [logStart, events] = await Promise.all([
		unregistrationsLoggedFrom(ctx),
		semesterEvents(ctx, key, now),
	]);
	const grouped = byCompany(events);
	const perCompany = await Promise.all(
		[...grouped].map(async ([companyId, companyEvents]) => {
			const earlier = await earlierRegistrants(ctx, companyId, key);
			return await Promise.all(
				companyEvents.map(
					async (semesterEvent): Promise<SemesterEvent & CompanyEvent> => ({
						...semesterEvent,
						lateUnregistrations:
							semesterEvent.event.eventStart <= now
								? getLateUnregistrations(semesterEvent, logStart)
								: null,
						feedback: await eventFeedback(ctx, semesterEvent.event._id),
						returning: returningIn(semesterEvent, earlier),
					}),
				),
			);
		}),
	);
	return { logStart, events: perCompany.flat() };
}

const semesterArgs = { now: v.number(), semester: eventSemesterValidator, year: v.number() };

async function companyRows(ctx: QueryCtx, events: readonly CompanyEvent[], now: number) {
	const rows = await Promise.all(
		[...byCompany(events)].map(async ([companyId, companyEvents]) => ({
			companyId,
			...(await companyWithLogo(ctx, companyId)),
			events: companyEvents.length,
			registered: sumBy(companyEvents, (companyEvent) => tallyCounts(companyEvent).registered),
			seats: sumBy(companyEvents, ({ event }) => event.participationLimit),
			...computeMetrics(companyEvents, now),
		})),
	);
	return rows.sort((a, b) => (b.demand ?? 0) - (a.demand ?? 0));
}

export const list = query({
	args: semesterArgs,
	handler: async (ctx, { now, semester, year }) => {
		await requireRole(ctx, internalRoles);
		const { events } = await detailedEvents(ctx, { semester, year }, now);
		return await companyRows(ctx, events, now);
	},
});

export const foods = query({
	args: semesterArgs,
	handler: async (ctx, { now, semester, year }) => {
		await requireRole(ctx, internalRoles);
		const events = await semesterEvents(ctx, { semester, year }, now);
		const names = new Map<Id<"foodItems">, string | null>();
		for (const foodItem of new Set(events.flatMap(({ event }) => event.foodItem ?? []))) {
			names.set(foodItem, (await ctx.db.get(foodItem))?.name ?? null);
		}
		return events.map(({ event, counts }) => ({
			_id: event._id,
			title: event.title,
			foodItem: event.foodItem ?? null,
			name: event.foodItem ? (names.get(event.foodItem) ?? null) : null,
			registrations: counts.total,
			seats: event.participationLimit,
		}));
	},
});

async function companyDetail(
	ctx: QueryCtx,
	userId: Id<"users">,
	companyId: Id<"companies">,
	{ events, logStart }: Awaited<ReturnType<typeof detailedEvents>>,
	now: number,
) {
	const findStudents = studentLookup(ctx, now);
	const loaders = pastRowLoaders(ctx, userId);
	const grouped = byCompany(events);
	const companyEvents = grouped.get(companyId) ?? [];
	const bedpresStudents = uniqueStudents(await findStudents(registrantRows(events)));
	return {
		...(await companyWithLogo(ctx, companyId)),
		comparison: compareMetrics(
			computeMetrics(companyEvents, now),
			[...grouped.values()].map((group) => computeMetrics(group, now)),
		),
		audience: buildAudience(await findStudents(registrantRows(companyEvents)), bedpresStudents),
		events: await Promise.all(
			companyEvents
				.filter(({ event }) => event.eventStart <= now)
				.reverse()
				.map((companyEvent) => pastEventRow(loaders, companyEvent, logStart)),
		),
	};
}

export const detail = query({
	args: { companyId: v.id("companies"), ...semesterArgs },
	handler: async (ctx, { companyId, now, semester, year }) => {
		const user = await requireRole(ctx, internalRoles);
		const data = await detailedEvents(ctx, { semester, year }, now);
		return await companyDetail(ctx, user._id, companyId, data, now);
	},
});

async function semesterMetrics(
	ctx: QueryCtx,
	companyId: Id<"companies">,
	key: SemesterKey,
	now: number,
) {
	const last = eventSemesterRange(key.semester, key.year).end - 1;
	const cutoff = Math.min(now, last);
	const statsCutoff = now < last ? Number.POSITIVE_INFINITY : cutoff;
	const grouped = byCompany(await semesterEvents(ctx, key, cutoff, null, statsCutoff));
	const companyEvents = grouped.get(companyId);
	return {
		...key,
		company: companyEvents
			? pickMetrics(computeMetrics(companyEvents, cutoff), TREND_METRICS)
			: null,
		average: pickMetrics(
			averageMetrics([...grouped.values()].map((group) => computeMetrics(group, cutoff))),
			TREND_METRICS,
		),
	};
}

async function companyHistory(ctx: QueryCtx, companyId: Id<"companies">, now: number) {
	return await Promise.all(
		semestersUpTo(getEventSemester(now)).map((key) => semesterMetrics(ctx, companyId, key, now)),
	);
}

export const history = query({
	args: { companyId: v.id("companies"), now: v.number() },
	handler: async (ctx, { companyId, now }) => {
		await requireRole(ctx, internalRoles);
		return await companyHistory(ctx, companyId, now);
	},
});

// The first selected company shares its semester reads with the list.
export const overview = query({
	args: semesterArgs,
	handler: async (ctx, { now, semester, year }) => {
		const user = await requireRole(ctx, internalRoles);
		const data = await detailedEvents(ctx, { semester, year }, now);
		const companies = await companyRows(ctx, data.events, now);
		const companyId = companies[0]?.companyId;
		if (!companyId) return { companies, initial: null };
		const [detail, history] = await Promise.all([
			companyDetail(ctx, user._id, companyId, data, now),
			companyHistory(ctx, companyId, now),
		]);
		return { companies, initial: { companyId, detail, history } };
	},
});
