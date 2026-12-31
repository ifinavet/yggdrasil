import { isRevokedPoint } from "@workspace/shared/constants";
import {
	APPLICATION_RANK,
	type ApplicationState,
	type CompanyFeedback,
	type CompanySales,
	calculateAttendanceOutcomes,
	calculateOfferValueRange,
	collectFirstTimers,
	countDeclines,
	countRepeatNoShows,
	countRepeatPrikk,
	countSemesterPrikker,
	countStudents,
	FIRST_INSIGHT_START,
	getFirstPurchase,
	getInsightSemester,
	getNextSemester,
	getSameDateLastYear,
	INVOICE_START,
	type InsightEvent,
	isPrikkSemesterMeasured,
	listInsightSemesters,
	type Purchase,
	parseSemesterCode,
	type ReachGroup,
	summarizeCompanyOffers,
} from "@workspace/shared/insight";
import { listDatedListingSales, type Sale } from "@workspace/shared/products";
import { isActiveStatus } from "@workspace/shared/semester/labels";
import {
	type CalendarSemester,
	convertOsloDateTime,
	formatSemesterCode,
	getEventSemesterRange,
	getHourStart,
	getLatestSemester,
	getOsloDay,
	isSemesterRunning,
	SEMESTER_BY_TERM,
	TERM_BY_SEMESTER,
} from "@workspace/shared/time";
import { v } from "convex/values";
import { getAll } from "convex-helpers/server/relationships";
import type { Doc, Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { isActiveSponsor } from "../companies/sponsorship";
import { isArchivedEvent, MAX_IMPORTED } from "../events/archive/helper";
import { type QueryCtx, query } from "../functions";
import { resolveInvoice } from "../invoicing/details";
import { POINT_LIFETIME_MS } from "../points/lifetime";
import { MAX_PRODUCTS } from "../products/helpers";
import { buildEventSales, loadListingSales, loadSalesCompanies } from "../products/stats";
import { findCompanyProfile } from "../semesterPlanning/applications/helper";
import { findSemester } from "../semesterPlanning/semesters/helper";
import { getCohortGroup, getCohortLabel } from "./audience";
import { isComparable } from "./curves";
import { loadStudentDirectory } from "./queries";
import { isFullyRecorded, loadStatsRows } from "./stats";

const MAX_EVENTS = 1000;
const MAX_REPORTS = 1000;
const MAX_APPLICATIONS = 400;
const MAX_OFFERS = 20;
export const MAX_DECLINES = 2000;
const MAX_ORDERS = 500;
const MAX_INVOICES = 300;
const MAX_LISTINGS = 1000;
const MAX_ADMISSIONS = 100;

async function loadHeldEvents(ctx: QueryCtx, now: number) {
	const events = await ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) =>
			q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", now),
		)
		.order("desc")
		.take(MAX_EVENTS);
	return events
		.filter((event) => isComparable(event) || (event.published && isArchivedEvent(event)))
		.reverse();
}

async function hasRegistrations(ctx: QueryCtx, eventId: Id<"events">) {
	const registration = await ctx.db
		.query("registrations")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.first();
	return registration !== null;
}

async function loadSemesterRegistrants(
	ctx: QueryCtx,
	key: ReturnType<typeof getLatestSemester>,
	now: number,
) {
	const { start, end } = getEventSemesterRange(key.semester, key.year);
	const events = await ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) => q.gte("eventStart", start).lt("eventStart", end))
		.take(MAX_EVENTS);
	const stored = await loadStatsRows(ctx, start, end);
	const openedEvents = events.filter(
		(event) => isComparable(event) && event.registrationOpens <= now,
	);
	const uncounted = await Promise.all(
		openedEvents.filter(({ _id }) => !stored.has(_id)).map(({ _id }) => hasRegistrations(ctx, _id)),
	);
	const eventRegistrants = openedEvents.flatMap((event) => {
		const stats = stored.get(event._id);
		if (!stats) return [];
		const attendedUserIds = hasNoShowUsers(stats) ? listAttendedUsers(stats) : null;
		return [{ event, registrants: stats.registrants, attended: attendedUserIds }];
	});
	return { counted: eventRegistrants, isComplete: !uncounted.includes(true) };
}

async function loadFirstStarts(ctx: QueryCtx, companyIds: Iterable<Id<"companies">>) {
	const starts = await Promise.all(
		[...new Set(companyIds)].map(async (companyId) => {
			const earliest = await ctx.db
				.query("events")
				.withIndex("by_hostingCompany_and_eventStart", (q) => q.eq("hostingCompany", companyId))
				.filter((q) =>
					q.and(
						q.eq(q.field("published"), true),
						q.eq(q.field("externalEvent"), false),
						q.eq(q.field("importedTurnout"), undefined),
					),
				)
				.first();
			return earliest ? ([companyId, earliest.eventStart] as const) : null;
		}),
	);
	return new Map(starts.filter((entry) => entry !== null));
}

async function loadNamesById<T extends "companies" | "foodItems">(
	ctx: QueryCtx,
	ids: Iterable<Id<T>>,
) {
	const unique = [...new Set(ids)];
	const docs = await Promise.all(unique.map((id) => ctx.db.get(id)));
	return new Map(unique.map((id, index) => [id, docs[index]?.name ?? null]));
}

function hasNoShowUsers(
	stats: Doc<"eventStats">,
): stats is Doc<"eventStats"> & { noShowUsers: Id<"users">[] } {
	return isFullyRecorded(stats) && stats.noShowUsers?.length === stats.noShows;
}

function listAttendedUsers(stats: Doc<"eventStats"> & { noShowUsers: Id<"users">[] }) {
	const missed = new Set(stats.noShowUsers);
	return stats.registrants.filter((userId) => !missed.has(userId));
}

export async function loadInsightEvents(ctx: QueryCtx, now: number) {
	const [events, statsRows] = await Promise.all([
		loadHeldEvents(ctx, now),
		ctx.db
			.query("eventStats")
			.withIndex("by_eventStart", (q) =>
				q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", now),
			)
			.order("desc")
			.take(MAX_EVENTS),
	]);
	const stored = new Map(statsRows.map((row) => [row.eventId, row]));
	const recordedEvents = events.filter((event) => stored.has(event._id));
	const [companies, foodNames, firstStarts] = await Promise.all([
		loadNamesById(
			ctx,
			recordedEvents.map((event) => event.hostingCompany),
		),
		loadNamesById(
			ctx,
			recordedEvents.flatMap((event) => (event.foodItem ? [event.foodItem] : [])),
		),
		loadFirstStarts(
			ctx,
			recordedEvents.map((event) => event.hostingCompany),
		),
	]);
	const archivedStarts = new Map(
		recordedEvents
			.filter(isArchivedEvent)
			.reverse()
			.map((event) => [event.hostingCompany, event.eventStart]),
	);
	const rows = recordedEvents.map((event): InsightEvent => {
		const stats = stored.get(event._id) as Doc<"eventStats">;
		return {
			id: event._id,
			start: event.eventStart,
			limit: event.participationLimit,
			registered: stats.registered,
			waitlist: stats.waitlist,
			pending: stats.pending,
			showedUp: stats.showedUp,
			fullyRecorded: isFullyRecorded(stats),
			turnoutKnown: isArchivedEvent(event) ? stats.attendanceRecorded : isFullyRecorded(stats),
			isArchived: isArchivedEvent(event),
			product: event.product?.name ?? null,
			companyId: event.hostingCompany,
			companyName: companies.get(event.hostingCompany) ?? "Ukjent bedrift",
			companyFirstStart:
				(isArchivedEvent(event) ? archivedStarts : firstStarts).get(event.hostingCompany) ??
				event.eventStart,
			food: (event.foodItem && foodNames.get(event.foodItem)) ?? null,
			lead: stats.leadTimeBuckets ?? [],
			gotSeat: stats.seatPathBuckets ?? [],
			reminder: stats.reminderTally ?? null,
			late: stats.lateArrivals ?? 0,
			noShows: stats.noShows,
			lateUnregistrations: stats.lateUnregistrations,
			filledAt: stats.filledAt,
			opensAt: event.registrationOpens,
			offers: stats.offerOutcomes ?? [0, 0, 0],
		};
	});
	return { rows, events: recordedEvents, stored };
}

async function loadRegisteredEvents(ctx: QueryCtx, now: number) {
	const { events, stored } = await loadInsightEvents(ctx, now);
	return { events: events.filter((event) => !isArchivedEvent(event)), stored };
}

export const events = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		await requireRole(ctx, internalRoles);
		const { rows } = await loadInsightEvents(ctx, getHourStart(now));
		return rows;
	},
});

type NewcomerTally = {
	firstSeats: number;
	firstAttended: number;
	returningSeats: number;
	returningAttended: number;
	events: number;
};

function tallyNewcomers(
	heldEvents: readonly Doc<"events">[],
	stored: Map<Id<"events">, Doc<"eventStats">>,
	firstTimers: Map<string, Set<string>>,
) {
	const newcomers = new Map<string, NewcomerTally>();
	for (const event of heldEvents) {
		const stats = stored.get(event._id);
		const semester = getInsightSemester(event.eventStart);
		const firstTimerIds = firstTimers.get(event._id);
		if (!stats || !hasNoShowUsers(stats) || !semester || !firstTimerIds) continue;
		const attendedUserIds = new Set<string>(listAttendedUsers(stats));
		const code = formatSemesterCode(semester);
		const entry = newcomers.get(code) ?? {
			firstSeats: 0,
			firstAttended: 0,
			returningSeats: 0,
			returningAttended: 0,
			events: 0,
		};
		entry.events += 1;
		for (const userId of stats.registrants) {
			const isFirst = firstTimerIds.has(userId);
			entry[isFirst ? "firstSeats" : "returningSeats"] += 1;
			if (attendedUserIds.has(userId)) entry[isFirst ? "firstAttended" : "returningAttended"] += 1;
		}
		newcomers.set(code, entry);
	}
	return newcomers;
}

type GroupTally = { label: string; rank: number; seats: number; attended: number; events: number };

function addToGroup(
	groups: Map<string, GroupTally>,
	label: string,
	rank: number,
	hasAttended: boolean,
	isFirstInEvent: boolean,
) {
	const entry = groups.get(label) ?? { label, rank, seats: 0, attended: 0, events: 0 };
	entry.seats += 1;
	if (hasAttended) entry.attended += 1;
	if (isFirstInEvent) entry.events += 1;
	groups.set(label, entry);
}

type DirectoryStudent = Awaited<
	ReturnType<Awaited<ReturnType<typeof loadStudentDirectory>>["findStudents"]>
>[number];

function tallyAttendanceGroups(
	events: readonly { attended: Set<Id<"users">> }[],
	studentsByEvent: readonly (readonly DirectoryStudent[])[],
) {
	const cohorts = new Map<string, GroupTally>();
	const programs = new Map<string, GroupTally>();
	for (const [index, event] of events.entries()) {
		const seenCohorts = new Set<string>();
		const seenPrograms = new Set<string>();
		for (const student of studentsByEvent[index] ?? []) {
			const label = getCohortLabel(student);
			const group = getCohortGroup(student);
			const hasAttended = event.attended.has(student.userId);
			if (label && group) {
				addToGroup(cohorts, label, group.rank, hasAttended, !seenCohorts.has(label));
				seenCohorts.add(label);
			}
			const program = student.studyProgram;
			addToGroup(programs, program, 0, hasAttended, !seenPrograms.has(program));
			seenPrograms.add(program);
		}
	}
	return { cohorts, programs };
}

export const attendanceDetail = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = getHourStart(requested);
		const [{ events: heldEvents, stored }, directory] = await Promise.all([
			loadRegisteredEvents(ctx, now),
			loadStudentDirectory(ctx, now),
		]);
		const openSemester = getLatestSemester(now);
		const registrantsBySemester = new Map<
			string,
			{ start: number; registrants: string[]; noShowUsers: string[] }[]
		>();
		const eligibleEvents: { registrants: Id<"users">[]; attended: Set<Id<"users">> }[] = [];
		for (const event of heldEvents) {
			const stats = stored.get(event._id);
			const semester = getInsightSemester(event.eventStart);
			if (!stats || !hasNoShowUsers(stats) || !semester) continue;
			const code = formatSemesterCode(semester);
			registrantsBySemester.set(code, [
				...(registrantsBySemester.get(code) ?? []),
				{
					start: event.eventStart,
					registrants: stats.registrants,
					noShowUsers: stats.noShowUsers,
				},
			]);
			if (semester.semester === openSemester.semester && semester.year === openSemester.year) {
				eligibleEvents.push({
					registrants: stats.registrants,
					attended: new Set(listAttendedUsers(stats)),
				});
			}
		}
		const repeatNoShows = [...registrantsBySemester].map(([code, list]) => ({
			code,
			...countRepeatNoShows(list),
		}));

		const firstTimers = collectFirstTimers(
			heldEvents.flatMap((event) => {
				const stats = stored.get(event._id);
				return stats
					? [{ id: event._id, start: event.eventStart, registrants: stats.registrants }]
					: [];
			}),
		);
		const newcomers = tallyNewcomers(heldEvents, stored, firstTimers);
		const studentsByEvent = await Promise.all(
			eligibleEvents.map((event) =>
				directory.findStudents(event.registrants.map((userId) => ({ userId }))),
			),
		);
		const { cohorts, programs } = tallyAttendanceGroups(eligibleEvents, studentsByEvent);
		const omitRank = ({ rank: _rank, ...entry }: GroupTally) => entry;
		return {
			repeat: repeatNoShows,
			newcomers: [...newcomers].map(([code, entry]) => ({ code, ...entry })),
			kull: [...cohorts.values()].sort((a, b) => a.rank - b.rank).map(omitRank),
			program: [...programs.values()]
				.sort((a, b) => a.label.localeCompare(b.label, "nb"))
				.map(omitRank),
		};
	},
});

type ReportBucket = { value: string; label: string; count: number };

async function loadReports(ctx: QueryCtx, until: number) {
	const reports = await ctx.db
		.query("feedbackReports")
		.withIndex("by_eventStart", (q) =>
			q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", until),
		)
		.order("desc")
		.take(MAX_REPORTS);
	return reports.filter((report) => report.status !== "building");
}

function toBuckets(
	report: Doc<"feedbackReports">,
	key: string,
): { answered: number; buckets: ReportBucket[] } {
	const question = report.questions.find((candidate) => candidate.key === key);
	return { answered: question?.answered ?? 0, buckets: question?.buckets ?? [] };
}

function summarizeRatings(reports: readonly Doc<"feedbackReports">[]) {
	const counts = [0, 0, 0, 0, 0];
	for (const report of reports) {
		for (const bucket of toBuckets(report, "satisfaction").buckets) {
			const index = Number(bucket.value) - 1;
			if (index >= 0 && index < 5) counts[index] = (counts[index] ?? 0) + bucket.count;
		}
	}
	return counts;
}

export const MAX_PRIKKER = 5000;

async function getPrikkerStart(ctx: QueryCtx, now: number) {
	const earliest = await ctx.db.query("points").withIndex("by_creation_time").first();
	const retentionStart = now - POINT_LIFETIME_MS;
	return Math.max(
		FIRST_INSIGHT_START,
		Math.min(earliest?._creationTime ?? retentionStart, retentionStart),
	);
}

async function loadRecentPrikker(ctx: QueryCtx, now: number) {
	const startTime = await getPrikkerStart(ctx, now);
	const recent = await ctx.db
		.query("points")
		.withIndex("by_creation_time", (q) => q.gte("_creationTime", startTime))
		.order("desc")
		.take(MAX_PRIKKER + 1);
	const oldestPrikk = recent.length > MAX_PRIKKER ? recent[MAX_PRIKKER - 1] : undefined;
	return {
		measuredFrom: oldestPrikk?._creationTime ?? startTime,
		rows: await toPrikkRows(ctx, recent.slice(0, MAX_PRIKKER)),
	};
}

async function toPrikkRows(ctx: QueryCtx, stored: readonly Doc<"points">[]) {
	const points = stored.filter((point) => !isRevokedPoint(point));
	const studentIds = [...new Set(points.map((point) => point.studentId))];
	const owners = new Map(
		(await Promise.all(studentIds.map((id) => ctx.db.get(id)))).flatMap((student) =>
			student ? [[student._id, student.userId] as const] : [],
		),
	);
	return points.flatMap((point) => {
		const userId = owners.get(point.studentId);
		return userId ? [{ userId, at: point._creationTime, severity: point.severity }] : [];
	});
}

function buildReachGroups(
	population: Awaited<ReturnType<typeof loadStudentDirectory>>["population"],
	{ counted, isComplete }: Awaited<ReturnType<typeof loadSemesterRegistrants>>,
	prikkUsers: ReadonlySet<string>,
): ReachGroup[] {
	const registered = new Set(counted.flatMap(({ registrants }) => registrants));
	const getOutcome = calculateAttendanceOutcomes(counted, { isComplete });
	const groups = new Map<string, ReachGroup & { rank: number }>();
	for (const student of population as readonly Doc<"students">[]) {
		const cohort = getCohortLabel(student);
		const cohortGroup = getCohortGroup(student);
		if (!cohort || !cohortGroup) continue;
		const program = student.studyProgram;
		const key = `${cohort}|${program}`;
		const group = groups.get(key) ?? {
			cohort,
			program,
			rank: cohortGroup.rank,
			registered: 0,
			population: 0,
			withPrikk: 0,
			attended: 0,
			missed: 0,
		};
		groups.set(key, group);
		group.population += 1;
		if (!registered.has(student.userId)) continue;
		const outcome = getOutcome(student.userId);
		group.registered += 1;
		group.attended += Number(outcome === "attended");
		group.missed += Number(outcome === "missed");
		group.withPrikk += Number(prikkUsers.has(student.userId));
	}
	return [...groups.values()]
		.sort((a, b) => a.rank - b.rank)
		.map(({ rank: _rank, ...group }) => group);
}

async function loadAdmissionCounts(ctx: QueryCtx, now: number) {
	const stored = await ctx.db
		.query("admissionCounts")
		.withIndex("by_applicationEndAt", (q) =>
			q.gte("applicationEndAt", FIRST_INSIGHT_START).lte("applicationEndAt", now),
		)
		.order("desc")
		.take(MAX_ADMISSIONS);
	return stored.flatMap((entry) => {
		const semester = getInsightSemester(entry.applicationEndAt);
		if (!semester) return [];
		const { applications, accepted, cohorts, programs, groups } = entry;
		return [
			{ code: formatSemesterCode(semester), applications, accepted, cohorts, programs, groups },
		];
	});
}

export const students = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = getHourStart(requested);
		const openSemester = getLatestSemester(now);
		const [{ events: insightEvents, stored }, openEvents, directory, prikker, reports, admissions] =
			await Promise.all([
				loadInsightEvents(ctx, now),
				loadSemesterRegistrants(ctx, openSemester, now),
				loadStudentDirectory(ctx, now),
				loadRecentPrikker(ctx, now),
				loadReports(ctx, now),
				loadAdmissionCounts(ctx, now),
			]);
		const heldEvents = insightEvents.filter((event) => !isArchivedEvent(event));
		const archivedIds = new Set(insightEvents.filter(isArchivedEvent).map(({ _id }) => _id));
		const lastYearCutoff = getSameDateLastYear(now);
		const registrants = new Map<string, Id<"users">[][]>();
		const lastYearRegistrants = new Map<string, Id<"users">[][]>();
		for (const event of heldEvents) {
			const semester = getInsightSemester(event.eventStart);
			if (!semester) continue;
			const code = formatSemesterCode(semester);
			const stats = stored.get(event._id);
			if (!stats) continue;
			registrants.set(code, [...(registrants.get(code) ?? []), stats.registrants]);
			if (event.eventStart <= lastYearCutoff) {
				lastYearRegistrants.set(code, [
					...(lastYearRegistrants.get(code) ?? []),
					stats.registrants,
				]);
			}
		}
		const lastYearSemester = getInsightSemester(lastYearCutoff);
		const lastYearCode = lastYearSemester ? formatSemesterCode(lastYearSemester) : null;
		const firstTimers = collectFirstTimers(
			heldEvents.flatMap((event) => {
				const stats = stored.get(event._id);
				return stats
					? [{ id: event._id, start: event.eventStart, registrants: stats.registrants }]
					: [];
			}),
		);
		const countFirstTimers = (code: string, until: number) => {
			const firstTimerIds = new Set<string>();
			let isMeasured = false;
			for (const event of heldEvents) {
				const semester = getInsightSemester(event.eventStart);
				if (!semester || formatSemesterCode(semester) !== code || event.eventStart > until)
					continue;
				const eventFirstTimerIds = firstTimers.get(event._id);
				if (!eventFirstTimerIds) continue;
				isMeasured = true;
				for (const userId of eventFirstTimerIds) firstTimerIds.add(userId);
			}
			return isMeasured ? firstTimerIds.size : null;
		};
		const participation = [...registrants].map(([code, lists]) => ({
			code,
			...countStudents(lists),
			first: countFirstTimers(code, Number.POSITIVE_INFINITY),
		}));
		const lastYear = lastYearCode
			? {
					code: lastYearCode,
					...countStudents(lastYearRegistrants.get(lastYearCode) ?? []),
					first: countFirstTimers(lastYearCode, lastYearCutoff),
				}
			: null;

		const { measuredFrom, rows: prikkRows } = prikker;
		const registrantSets = new Map(
			[...registrants].map(([code, lists]) => [code, new Set<string>(lists.flat())]),
		);
		const prikkBySemester = countSemesterPrikker(prikkRows, (code) => registrantSets.get(code));
		const openCode = formatSemesterCode(openSemester);
		const isCodeMeasured = (code: string) => {
			const parsed = parseSemesterCode(code);
			return parsed !== null && isPrikkSemesterMeasured(parsed, measuredFrom);
		};
		const prikkSemesters = [...registrantSets.keys()].flatMap((code) => {
			if (!isCodeMeasured(code)) return [];
			const entry = prikkBySemester.get(code);
			const students = registrantSets.get(code)?.size ?? 0;
			return [
				{
					code,
					prikker: entry?.prikker ?? 0,
					studentsWithPrikk: entry?.studentsWithPrikk ?? 0,
					students,
				},
			];
		});
		const openRegistrants = registrantSets.get(openCode) ?? new Set<string>();
		const openRange = getEventSemesterRange(openSemester.semester, openSemester.year);
		const prikkUsers = new Set(
			prikkRows
				.filter((row) => row.at >= openRange.start && row.at < openRange.end)
				.map((row) => row.userId),
		);
		const lastYearReports = reports.filter((report) => report.eventStart <= lastYearCutoff);
		const summarizeFeedback = (semesterReports: readonly Doc<"feedbackReports">[]) => {
			const channels = new Map<string, number>();
			let answered = 0;
			let workYes = 0;
			let workAnswers = 0;
			for (const report of semesterReports) {
				const question = toBuckets(report, "word_of_mouth");
				answered += question.answered;
				for (const bucket of question.buckets) {
					channels.set(bucket.label, (channels.get(bucket.label) ?? 0) + bucket.count);
				}
				const work = toBuckets(report, "want_to_work");
				workAnswers += work.answered;
				workYes += work.buckets.find((bucket) => bucket.value === "ja")?.count ?? 0;
			}
			return {
				ratings: summarizeRatings(semesterReports),
				events: semesterReports.length,
				answered,
				channels: [...channels],
				workYes,
				workAnswers,
			};
		};
		const groupByCode = (semesterReports: readonly Doc<"feedbackReports">[]) => {
			const groups = new Map<string, Doc<"feedbackReports">[]>();
			for (const report of semesterReports) {
				const semester = getInsightSemester(report.eventStart);
				if (!semester) continue;
				const code = formatSemesterCode(semester);
				groups.set(code, [...(groups.get(code) ?? []), report]);
			}
			return groups;
		};
		const productByEvent = new Map<Id<"events">, string | undefined>(
			heldEvents.map((event) => [event._id, event.product?.name]),
		);
		const ratingsByProduct = new Map<
			string,
			{ code: string; product: string; ratings: number[] }
		>();
		for (const report of reports) {
			const semester = getInsightSemester(report.eventStart);
			if (!semester || archivedIds.has(report.eventId)) continue;
			const code = formatSemesterCode(semester);
			const product = productByEvent.get(report.eventId) ?? "Ukjent produkt";
			const entry = ratingsByProduct.get(`${code}|${product}`) ?? {
				code,
				product,
				ratings: [0, 0, 0, 0, 0],
			};
			summarizeRatings([report]).forEach((count, index) => {
				entry.ratings[index] = (entry.ratings[index] ?? 0) + count;
			});
			ratingsByProduct.set(`${code}|${product}`, entry);
		}
		return {
			admissions,
			participation,
			lastYear,
			prikker: {
				semesters: prikkSemesters,
				earlier: isCodeMeasured(openCode)
					? { ...countRepeatPrikk(prikkRows, openSemester, openRegistrants), measuredFrom }
					: null,
			},
			satisfactionByProduct: [...ratingsByProduct.values()],
			reach: buildReachGroups(directory.population, openEvents, prikkUsers),
			feedback: [...groupByCode([...reports].reverse())].map(([code, semesterReports]) => ({
				code,
				...summarizeFeedback(semesterReports),
			})),
			feedbackLastYear: lastYearCode
				? {
						code: lastYearCode,
						...summarizeFeedback(groupByCode(lastYearReports).get(lastYearCode) ?? []),
					}
				: null,
		};
	},
});

async function listApplications(ctx: QueryCtx, semesterId: Id<"semesters">) {
	return await ctx.db
		.query("companyApplications")
		.withIndex("by_semesterId_and_status", (q) => q.eq("semesterId", semesterId))
		.take(MAX_APPLICATIONS);
}

function createCompanyLookup(ctx: QueryCtx) {
	const cache = new Map<string, ReturnType<typeof findCompanyProfile>>();
	return (application: Doc<"companyApplications">) => {
		const key = application.companyId ?? application.orgNumber;
		const cached = cache.get(key) ?? findCompanyProfile(ctx, application);
		cache.set(key, cached);
		return cached;
	};
}

function countPrograms(students: readonly { studyProgram: string }[]) {
	const counts = new Map<string, number>();
	for (const { studyProgram } of students) {
		counts.set(studyProgram, (counts.get(studyProgram) ?? 0) + 1);
	}
	return counts;
}

function collectCompanyFeedback(
	held: readonly Doc<"events">[],
	reports: readonly Doc<"feedbackReports">[],
) {
	const eventCompany = new Map(held.map((event) => [event._id, event.hostingCompany]));
	const feedback = new Map<string, Map<string, CompanyFeedback>>();
	for (const report of reports) {
		const companyId = eventCompany.get(report.eventId);
		const semester = getInsightSemester(report.eventStart);
		if (!companyId || !semester) continue;
		const code = formatSemesterCode(semester);
		const feedbackByCode = feedback.get(companyId) ?? new Map<string, CompanyFeedback>();
		const entry = feedbackByCode.get(code) ?? {
			code,
			ratings: [0, 0, 0, 0, 0],
			yes: 0,
			answers: 0,
		};
		summarizeRatings([report]).forEach((count, index) => {
			entry.ratings[index] = (entry.ratings[index] ?? 0) + count;
		});
		const question = toBuckets(report, "want_to_work");
		entry.answers += question.answered;
		entry.yes += question.buckets.find((bucket) => bucket.value === "ja")?.count ?? 0;
		feedbackByCode.set(code, entry);
		feedback.set(companyId, feedbackByCode);
	}
	return feedback;
}

function countProgramReach(
	eventCompanyIds: readonly Id<"companies">[],
	studentsByEvent: readonly (readonly { userId: Id<"users">; studyProgram: string }[])[],
) {
	const programReach = new Map<string, Map<string, number>>();
	const reachedByCompany = new Map<string, Set<string>>();
	for (const [index, companyId] of eventCompanyIds.entries()) {
		const students = studentsByEvent[index] ?? [];
		const programCounts = programReach.get(companyId) ?? new Map<string, number>();
		const reachedUserIds = reachedByCompany.get(companyId) ?? new Set<string>();
		reachedByCompany.set(companyId, reachedUserIds);
		for (const student of students) {
			if (reachedUserIds.has(`${student.userId}`)) continue;
			reachedUserIds.add(`${student.userId}`);
			programCounts.set(student.studyProgram, (programCounts.get(student.studyProgram) ?? 0) + 1);
		}
		programReach.set(companyId, programCounts);
	}
	return programReach;
}

export const companies = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = getHourStart(requested);
		const openSemester = getLatestSemester(now);
		const target = getNextSemester(openSemester);
		const [
			{ rows, events: held },
			listings,
			archivedListings,
			status,
			reports,
			directory,
			{ counted: openEvents },
			plan,
		] = await Promise.all([
			loadInsightEvents(ctx, now),
			loadPublishedListings(ctx, now),
			loadArchivedListings(ctx),
			loadApplicationStatuses(ctx, target),
			loadReports(ctx, now),
			loadStudentDirectory(ctx, now),
			loadSemesterRegistrants(ctx, openSemester, now),
			loadPlanDemand(ctx, now),
		]);

		const feedback = collectCompanyFeedback(held, reports);
		const programPopulation = countPrograms(directory.population);
		const studentsByEvent = await Promise.all(
			openEvents.map(({ registrants }) =>
				directory.findStudents(registrants.map((userId) => ({ userId }))),
			),
		);
		const programReach = countProgramReach(
			openEvents.map(({ event }) => event.hostingCompany),
			studentsByEvent,
		);

		const companyIds = [
			...new Set([
				...rows.map((row) => row.companyId as Id<"companies">),
				...listings.map((listing) => listing.company),
				...archivedListings.map((listing) => listing.company),
			]),
		];
		const [companyNames, firstStarts] = await Promise.all([
			loadSalesCompanies(ctx, companyIds),
			loadFirstStarts(ctx, companyIds),
		]);
		const purchases = new Map<string, Purchase[]>();
		const sales = new Map<string, Map<string, CompanySales>>();
		const getSemesterSales = (companyId: string, code: string) => {
			const salesByCode = sales.get(companyId) ?? new Map<string, CompanySales>();
			const entry = salesByCode.get(code) ?? { code, ore: 0, listings: 0 };
			salesByCode.set(code, entry);
			sales.set(companyId, salesByCode);
			return entry;
		};
		for (const sale of [
			...buildEventSales(held, companyNames),
			...(await loadListingSales(ctx, listings, companyNames, listDatedListingSales)),
		]) {
			const semester = getInsightSemester(sale.soldAt);
			if (sale.excluded || !semester) continue;
			const entry = getSemesterSales(sale.companyId, formatSemesterCode(semester));
			entry.ore += sale.revenueOre;
			if (sale.category === "job_listing") entry.listings += sale.quantity;
			if (sale.isArchived) continue;
			purchases.set(sale.companyId, [
				...(purchases.get(sale.companyId) ?? []),
				{ product: sale.productName, soldAt: sale.soldAt },
			]);
		}

		for (const { company, code } of archivedListings) {
			if (companyNames.get(company)?.excluded) continue;
			const entry = getSemesterSales(company, code);
			entry.listings += 1;
			entry.archivedListings = (entry.archivedListings ?? 0) + 1;
		}

		const activeSemester = isSemesterRunning(now) ? openSemester : target;
		const companies = companyIds.map((companyId) => {
			const info = companyNames.get(companyId);
			return {
				companyId,
				name: info?.name ?? "Ukjent bedrift",
				mainSponsor: info?.sponsorship?.mainSponsor ?? false,
				status: status.get(companyId) ?? "none",
				reach: [...(programReach.get(companyId) ?? [])],
				sales: [...(sales.get(companyId)?.values() ?? [])],
				firstPurchase: info?.sponsorship?.mainSponsor
					? null
					: getFirstPurchase(purchases.get(companyId) ?? [], {
							unfinished: activeSemester,
							firstStart: firstStarts.get(companyId),
						}),
				feedback: [...(feedback.get(companyId)?.values() ?? [])],
			};
		});
		return {
			plan,
			target,
			programs: [...programPopulation]
				.map(([program, population]) => ({ program, population }))
				.sort((a, b) => a.program.localeCompare(b.program, "nb")),
			companies,
		};
	},
});

async function loadPublishedListings(ctx: QueryCtx, now: number) {
	const listings = await ctx.db
		.query("jobListings")
		.withIndex("by_deadlineAndPublished", (q) => q.eq("published", true))
		.order("desc")
		.take(MAX_LISTINGS);
	return listings.filter((listing) => {
		const publishedAt = listing.publishedAt ?? listing._creationTime;
		return publishedAt >= FIRST_INSIGHT_START && publishedAt <= now;
	});
}

async function loadArchivedListings(ctx: QueryCtx) {
	const listings = await ctx.db
		.query("jobListings")
		.withIndex("by_importKey", (q) => q.gt("importKey", ""))
		.take(MAX_IMPORTED);
	return listings.flatMap(({ company, type, publishedAt }) => {
		const semester = publishedAt === undefined ? null : getInsightSemester(publishedAt);
		return semester ? [{ company, type, code: formatSemesterCode(semester) }] : [];
	});
}

const findPlanSemester = (ctx: QueryCtx, { year, semester }: CalendarSemester) =>
	findSemester(ctx, year, TERM_BY_SEMESTER[semester]);

function toApplicationState(status: Doc<"companyApplications">["status"]): ApplicationState {
	if (status === "confirmed" || status === "declined" || status === "applied") return status;
	return status === "offer_sent" || status === "new_date_requested" ? "offer" : "none";
}

async function loadApplicationStatuses(ctx: QueryCtx, target: CalendarSemester) {
	const status = new Map<Id<"companies">, ApplicationState>();
	const semester = await findPlanSemester(ctx, target);
	if (!semester) return status;
	const applications = await listApplications(ctx, semester._id);
	const lookupCompany = createCompanyLookup(ctx);
	const companies = await Promise.all(
		applications.map((application) => lookupCompany(application)),
	);
	for (const [index, application] of applications.entries()) {
		const company = companies[index];
		if (!company) continue;
		const applicationState = toApplicationState(application.status);
		const companyState = status.get(company._id) ?? "none";
		if (APPLICATION_RANK[applicationState] > APPLICATION_RANK[companyState])
			status.set(company._id, applicationState);
	}
	return status;
}

async function loadPlanDemand(ctx: QueryCtx, now: number) {
	const plan = await Promise.all(
		listInsightSemesters(now)
			.concat(getNextSemester(getLatestSemester(now)))
			.map(async (semester) => {
				const storedSemester = await findPlanSemester(ctx, semester);
				if (!storedSemester) return null;
				const [dates, applications] = await Promise.all([
					ctx.db
						.query("semesterDates")
						.withIndex("by_semesterId_and_date", (q) => q.eq("semesterId", storedSemester._id))
						.take(MAX_APPLICATIONS),
					listApplications(ctx, storedSemester._id),
				]);
				if (dates.length === 0) return null;
				const offers = await Promise.all(
					applications.map((application) =>
						ctx.db
							.query("companyApplicationOffers")
							.withIndex("by_applicationId", (q) => q.eq("applicationId", application._id))
							.take(MAX_OFFERS),
					),
				);
				return {
					code: formatSemesterCode(semester),
					applications: applications.length,
					dates: dates.filter((date) => !date.closedLabel).length,
					offers: summarizeCompanyOffers(offers.flat()),
				};
			}),
	);
	return plan.filter((entry) => entry !== null);
}

export type RevenueRow = {
	soldAt: number;
	code: string;
	product: string;
	ore: number;
	quantity: number;
	kind: "event" | "listing";
	listingType: string | null;
	isArchived: boolean;
};

export const revenue = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = getHourStart(requested);
		const [events, listings, archivedListings, budget, openBudget, invoiced, declines, products] =
			await Promise.all([
				ctx.db
					.query("events")
					.withIndex("by_eventStart", (q) =>
						q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", now),
					)
					.order("desc")
					.take(MAX_EVENTS),
				loadPublishedListings(ctx, now),
				loadArchivedListings(ctx),
				buildBudget(ctx, getNextSemester(getLatestSemester(now)), now),
				buildBudget(ctx, getLatestSemester(now), now),
				sumInvoices(ctx, getLatestSemester(now), now),
				loadSemesterDeclines(ctx),
				ctx.db.query("products").withIndex("by_sortOrder").take(MAX_PRODUCTS),
			]);
		const companies = await loadSalesCompanies(ctx, [
			...events.map((event) => event.hostingCompany),
			...listings.map((listing) => listing.company),
			...archivedListings.map((listing) => listing.company),
		]);
		const sales: Sale[] = [
			...buildEventSales(events, companies),
			...(await loadListingSales(ctx, listings, companies, listDatedListingSales)),
		].filter((sale) => !sale.excluded);
		const rows: RevenueRow[] = sales.flatMap((sale) => {
			const semester = getInsightSemester(sale.soldAt);
			if (!semester) return [];
			return [
				{
					soldAt: sale.soldAt,
					code: formatSemesterCode(semester),
					product: sale.productName,
					ore: sale.revenueOre,
					quantity: sale.quantity,
					kind: sale.category === "job_listing" ? ("listing" as const) : ("event" as const),
					listingType: sale.listingType ?? null,
					isArchived: sale.isArchived ?? false,
				},
			];
		});
		return {
			rows,
			archivedListings: archivedListings
				.filter(({ company }) => !companies.get(company)?.excluded)
				.map(({ code, type }) => ({ code, listingType: type, quantity: 1 })),
			budget,
			openBudget,
			invoiced,
			declines,
			productNames: products.map((product) => product.name),
		};
	},
});

async function loadSemesterDeclines(ctx: QueryCtx) {
	const newest = await ctx.db
		.query("companyApplicationOffers")
		.withIndex("by_status_and_respondedAt", (q) => q.eq("status", "declined"))
		.order("desc")
		.take(MAX_DECLINES + 1);
	const offers = newest.slice(0, MAX_DECLINES);
	const applications = await loadDocsById(
		ctx,
		offers.map((offer) => offer.applicationId),
	);
	const semesters = await loadDocsById(
		ctx,
		[...applications.values()].map((application) => application.semesterId),
	);
	const declines = offers.flatMap((offer) => {
		const application = applications.get(offer.applicationId);
		const semester = application && semesters.get(application.semesterId);
		if (!semester) return [];
		return [
			{
				code: formatSemesterCode({
					semester: SEMESTER_BY_TERM[semester.term],
					year: semester.year,
				}),
				orgNumber: application.orgNumber,
				at: offer.respondedAt ?? offer.sentAt,
				reason: offer.declineReason ?? null,
			},
		];
	});
	return { semesters: countDeclines(declines), complete: newest.length <= MAX_DECLINES };
}

async function loadDocsById<Table extends "companyApplications" | "semesters">(
	ctx: QueryCtx,
	ids: readonly Id<Table>[],
) {
	const unique = [...new Set(ids)];
	const docs = await getAll(ctx.db, unique);
	return new Map(unique.flatMap((id, index) => (docs[index] ? [[id, docs[index]]] : [])));
}

async function sumInvoices(
	ctx: QueryCtx,
	semester: ReturnType<typeof getLatestSemester>,
	now: number,
) {
	const { start, end } = getEventSemesterRange(semester.semester, semester.year);
	const totals = {
		code: formatSemesterCode(semester),
		sentOre: 0,
		sent: 0,
		pendingOre: 0,
		pending: 0,
	};
	await Promise.all(
		(["sent", "pending"] as const).map(async (status) => {
			const invoices = await ctx.db
				.query("invoices")
				.withIndex("by_status_and_serviceAt", (q) =>
					q
						.eq("status", status)
						.gte("serviceAt", Math.max(start, INVOICE_START))
						.lt("serviceAt", Math.min(end, now + 1)),
				)
				.take(MAX_INVOICES);
			const resolved = await Promise.all(invoices.map((invoice) => resolveInvoice(ctx, invoice)));
			for (const entry of resolved) {
				if (entry.kind !== "ready") continue;
				totals[`${status}Ore`] += entry.details.line.unitPrice;
				totals[status] += 1;
			}
		}),
	);
	return totals;
}

function createPriceLookup(ctx: QueryCtx) {
	const cache = new Map<Id<"products">, Promise<number>>();
	return (productId: Id<"products">) => {
		const cached =
			cache.get(productId) ?? ctx.db.get(productId).then((product) => product?.unitPriceOre ?? 0);
		cache.set(productId, cached);
		return cached;
	};
}

async function loadBookedEvents(ctx: QueryCtx, target: CalendarSemester, now: number) {
	const { start, end } = getEventSemesterRange(target.semester, target.year);
	const events = await ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) =>
			q.gte("eventStart", Math.max(start, now + 1)).lt("eventStart", end),
		)
		.take(MAX_EVENTS);
	const companies = await loadSalesCompanies(
		ctx,
		events.map((event) => event.hostingCompany),
	);
	return buildEventSales(events, companies).flatMap(({ excluded, revenueOre }) =>
		excluded ? [] : [{ priceOre: revenueOre }],
	);
}

async function buildBudget(ctx: QueryCtx, target: CalendarSemester, now: number) {
	const published = await loadBookedEvents(ctx, target, now);
	const publishedOre = published.reduce((total, event) => total + event.priceOre, 0);
	const empty = {
		target,
		applicationDeadline: undefined,
		applications: 0,
		waiting: 0,
		undecidedCompanies: 0,
		bookedOre: publishedOre,
		confirmedEvents: published.length,
		confirmedListings: 0,
		confirmedOre: publishedOre,
		offers: 0,
		offerLowOre: 0,
		offerHighOre: 0,
		competingDates: [] as string[],
	};
	const semester = await findPlanSemester(ctx, target);
	if (!semester) return empty;
	const { applicationDeadline } = semester;
	const { start, end } = getEventSemesterRange(target.semester, target.year);
	const [applications, dates, publishedOrders] = await Promise.all([
		listApplications(ctx, semester._id),
		ctx.db
			.query("semesterDates")
			.withIndex("by_semesterId_and_date", (q) => q.eq("semesterId", semester._id))
			.take(MAX_APPLICATIONS),
		ctx.db
			.query("jobListingOrders")
			.withIndex("by_status", (q) => q.eq("status", "published"))
			.take(MAX_ORDERS),
	]);
	const openDates = new Set(dates.filter((date) => !date.closedLabel).map((date) => date.date));
	const lookupCompany = createCompanyLookup(ctx);
	const productPrice = createPriceLookup(ctx);
	const today = getOsloDay(now);
	const count = (...statuses: Doc<"companyApplications">["status"][]) =>
		applications.filter((application) => statuses.includes(application.status)).length;
	const waiting = count("applied");
	const confirmed = applications.filter((application) => application.status === "confirmed");
	const openApplications = applications.filter(
		({ status }) => isActiveStatus(status) && status !== "confirmed",
	);
	const bookedDates = new Set(confirmed.flatMap((application) => application.assignedDate ?? []));
	const unpublished = await Promise.all(
		confirmed.map(async (application) => {
			const [company, event] = await Promise.all([
				lookupCompany(application),
				application.eventId ? ctx.db.get(application.eventId) : null,
			]);
			const hasPassed = event
				? event.eventStart <= now
				: application.assignedDate !== undefined && application.assignedDate < today;
			if (event?.published || hasPassed) return [];
			const heldAt =
				event?.eventStart ??
				(application.assignedDate ? convertOsloDateTime(application.assignedDate, "12:00") : now);
			if (isActiveSponsor(company, heldAt) || company?.excludedFromRevenue) return [0];
			return [event?.product?.unitPriceOre ?? (await productPrice(application.productId))];
		}),
	);
	const prices = [...published.map((event) => event.priceOre), ...unpublished.flat()];
	const bookedOre = prices.reduce((total, price) => total + price, 0);
	const offerLists = await Promise.all(
		applications
			.filter(
				(application) =>
					application.status === "offer_sent" || application.status === "new_date_requested",
			)
			.map(async (application) => {
				const [company, pending] = await Promise.all([
					lookupCompany(application),
					ctx.db
						.query("companyApplicationOffers")
						.withIndex("by_applicationId", (q) => q.eq("applicationId", application._id))
						.take(MAX_OFFERS),
				]);
				return pending.map((offer) => ({
					offer,
					free:
						isActiveSponsor(company, convertOsloDateTime(offer.date, "12:00")) ||
						company?.excludedFromRevenue === true,
				}));
			}),
	);
	const offers = await Promise.all(
		offerLists
			.flat()
			.filter(
				({ offer }) =>
					offer.status === "pending" &&
					offer.date >= today &&
					!bookedDates.has(offer.date) &&
					openDates.has(offer.date),
			)
			.map(async ({ offer, free }) => ({
				date: offer.date,
				priceOre: free ? 0 : await productPrice(offer.productId),
			})),
	);
	const orders = publishedOrders.filter(
		(order) => (order.decidedAt ?? 0) >= start && (order.decidedAt ?? 0) < end,
	);
	const range = calculateOfferValueRange(offers);
	return {
		target,
		applicationDeadline,
		applications: count("applied", "offer_sent", "new_date_requested", "confirmed"),
		waiting,
		undecidedCompanies: new Set(openApplications.map(({ orgNumber }) => orgNumber)).size,
		bookedOre,
		confirmedEvents: prices.length,
		confirmedListings: orders.reduce((total, order) => total + order.quantity, 0),
		confirmedOre: bookedOre + orders.reduce((total, order) => total + order.priceOre, 0),
		offers: offers.length,
		offerLowOre: range.low,
		offerHighOre: range.high,
		competingDates: range.competingDates,
	};
}
