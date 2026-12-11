import { isRevokedPoint } from "@workspace/shared/constants";
import {
	distinctAndRepeat,
	earlierPrikkSplit,
	FIRST_INSIGHT_START,
	firstTimersByEvent,
	INVOICES_FROM,
	type InsightEvent,
	insightSemesterOf,
	insightSemesters,
	isPrikkSemesterMeasured,
	nextSemester,
	offerRange,
	parseSemesterCode,
	prikkerBySemester,
	repeatNoShows,
	sameDateLastYear,
	semesterCode,
} from "@workspace/shared/insight";
import type { Sale } from "@workspace/shared/products";
import { eventSemesterOf, eventSemesterRange, startOfHourAt } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { internalRoles, requireRole } from "../auth/accessRights";
import { resolveInvoice } from "../invoicing/details";
import { POINT_LIFETIME_MS } from "../points/lifetime";
import { companyInfo, eventSales, listingSales } from "../products/stats";
import { cohortGroupOf, cohortOf } from "./audience";
import { studentDirectory } from "./queries";
import { statsRowsBetween } from "./stats";

const MAX_EVENTS = 1000;
const MAX_REPORTS = 1000;
const MAX_APPLICATIONS = 400;
const MAX_OFFERS = 20;
const MAX_ORDERS = 500;
const MAX_INVOICES = 300;
const MAX_COMPANY_LISTINGS = 100;

function countable(event: Doc<"events">) {
	return event.published && !event.externalEvent && event.participationLimit > 0;
}

async function heldEvents(ctx: QueryCtx, now: number) {
	const events = await ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) =>
			q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", now),
		)
		.order("desc")
		.take(MAX_EVENTS);
	return events.filter(countable).reverse();
}

async function openSemesterRegistrants(
	ctx: QueryCtx,
	key: ReturnType<typeof eventSemesterOf>,
	now: number,
) {
	const { start, end } = eventSemesterRange(key.semester, key.year);
	const events = await ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) => q.gte("eventStart", start).lt("eventStart", end))
		.take(MAX_EVENTS);
	const stored = await statsRowsBetween(ctx, start, end);
	return events
		.filter((event) => countable(event) && event.registrationOpens <= now)
		.flatMap((event) => {
			const stats = stored.get(event._id);
			return stats ? [{ event, registrants: stats.registrants }] : [];
		});
}

async function companyFirstStarts(ctx: QueryCtx, companyIds: Iterable<Id<"companies">>) {
	const starts = new Map<Id<"companies">, number>();
	for (const companyId of new Set(companyIds)) {
		const earliest = await ctx.db
			.query("events")
			.withIndex("by_hostingCompany_and_eventStart", (q) => q.eq("hostingCompany", companyId))
			.filter((q) => q.and(q.eq(q.field("published"), true), q.eq(q.field("externalEvent"), false)))
			.first();
		if (earliest) starts.set(companyId, earliest.eventStart);
	}
	return starts;
}

function isFullyRecorded(stats: Doc<"eventStats">) {
	return stats.registered > 0 && stats.showedUp + stats.noShows === stats.registered;
}

function attendedUsersOf(stats: Doc<"eventStats">) {
	const missed = new Set(stats.noShowUsers);
	return stats.registrants.filter((userId) => !missed.has(userId));
}

export async function loadInsightEvents(ctx: QueryCtx, now: number) {
	const events = await heldEvents(ctx, now);
	const stored = new Map(
		(
			await ctx.db
				.query("eventStats")
				.withIndex("by_eventStart", (q) =>
					q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", now),
				)
				.order("desc")
				.take(MAX_EVENTS)
		).map((row) => [row.eventId, row]),
	);
	const companies = new Map<Id<"companies">, string>();
	const foods = new Map<Id<"foodItems">, string | null>();
	const firstStarts = await companyFirstStarts(
		ctx,
		events.map((event) => event.hostingCompany),
	);
	const rows: InsightEvent[] = [];
	const counted: Doc<"events">[] = [];
	for (const event of events) {
		const stats = stored.get(event._id);
		if (!stats) continue;
		counted.push(event);
		if (!companies.has(event.hostingCompany)) {
			companies.set(
				event.hostingCompany,
				(await ctx.db.get(event.hostingCompany))?.name ?? "Ukjent bedrift",
			);
		}
		if (event.foodItem && !foods.has(event.foodItem)) {
			foods.set(event.foodItem, (await ctx.db.get(event.foodItem))?.name ?? null);
		}
		rows.push({
			id: event._id,
			start: event.eventStart,
			limit: event.participationLimit,
			registered: stats.registered,
			waitlist: stats.waitlist,
			pending: stats.pending,
			showedUp: stats.showedUp,
			fullyRecorded: isFullyRecorded(stats),
			product: event.product?.name ?? null,
			companyId: event.hostingCompany,
			companyName: companies.get(event.hostingCompany) as string,
			companyFirstStart: firstStarts.get(event.hostingCompany) ?? event.eventStart,
			food: (event.foodItem ? foods.get(event.foodItem) : null) ?? event.food ?? null,
			lead: stats.leadTimeBuckets ?? [],
			gotSeat: stats.seatPathBuckets ?? [],
			reminder: stats.reminderTally ?? null,
			late: stats.lateArrivals ?? 0,
			noShows: stats.noShows,
			lateUnregistrations: stats.lateUnregistrations,
			filledAt: stats.filledAt,
			opensAt: event.registrationOpens,
			offers: stats.offerOutcomes ?? [0, 0, 0],
		});
	}
	return { rows, events: counted, stored };
}

export const events = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		await requireRole(ctx, internalRoles);
		const { rows } = await loadInsightEvents(ctx, startOfHourAt(now));
		return rows;
	},
});

export const attendanceDetail = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = startOfHourAt(requested);
		const { events: held, stored } = await loadInsightEvents(ctx, now);
		const open = eventSemesterOf(now);
		const bySemester = new Map<
			string,
			{ start: number; registrants: string[]; noShowUsers: string[] }[]
		>();
		const openEligible: { registrants: Id<"users">[]; attended: Set<Id<"users">> }[] = [];
		for (const event of held) {
			const stats = stored.get(event._id);
			const semester = insightSemesterOf(event.eventStart);
			if (!stats || !isFullyRecorded(stats) || !semester) continue;
			const code = semesterCode(semester);
			bySemester.set(code, [
				...(bySemester.get(code) ?? []),
				{
					start: event.eventStart,
					registrants: stats.registrants,
					noShowUsers: stats.noShowUsers ?? [],
				},
			]);
			if (semester.semester === open.semester && semester.year === open.year) {
				openEligible.push({
					registrants: stats.registrants,
					attended: new Set(attendedUsersOf(stats)),
				});
			}
		}
		const repeat = [...bySemester].map(([code, list]) => ({ code, ...repeatNoShows(list) }));

		const firstTimers = firstTimersByEvent(
			held.flatMap((event) => {
				const stats = stored.get(event._id);
				return stats
					? [{ id: event._id, start: event.eventStart, registrants: stats.registrants }]
					: [];
			}),
		);
		const newcomers = new Map<
			string,
			{
				firstSeats: number;
				firstAttended: number;
				returningSeats: number;
				returningAttended: number;
				events: number;
			}
		>();
		for (const event of held) {
			const stats = stored.get(event._id);
			const semester = insightSemesterOf(event.eventStart);
			const first = firstTimers.get(event._id);
			if (!stats || !isFullyRecorded(stats) || !semester || !first) continue;
			const attended = new Set<string>(attendedUsersOf(stats));
			const code = semesterCode(semester);
			const entry = newcomers.get(code) ?? {
				firstSeats: 0,
				firstAttended: 0,
				returningSeats: 0,
				returningAttended: 0,
				events: 0,
			};
			entry.events += 1;
			for (const userId of stats.registrants) {
				const isFirst = first.has(userId);
				entry[isFirst ? "firstSeats" : "returningSeats"] += 1;
				if (attended.has(userId)) entry[isFirst ? "firstAttended" : "returningAttended"] += 1;
			}
			newcomers.set(code, entry);
		}

		const directory = await studentDirectory(ctx, now);
		type GroupTally = {
			label: string;
			rank: number;
			seats: number;
			attended: number;
			events: number;
		};
		const cohorts = new Map<string, GroupTally>();
		const programs = new Map<string, GroupTally>();
		const tally = (
			groups: Map<string, GroupTally>,
			label: string,
			rank: number,
			attended: boolean,
			firstInEvent: boolean,
		) => {
			const entry = groups.get(label) ?? { label, rank, seats: 0, attended: 0, events: 0 };
			entry.seats += 1;
			if (attended) entry.attended += 1;
			if (firstInEvent) entry.events += 1;
			groups.set(label, entry);
		};
		for (const event of openEligible) {
			const students = await directory.studentsOf(event.registrants.map((userId) => ({ userId })));
			const seenCohorts = new Set<string>();
			const seenPrograms = new Set<string>();
			for (const student of students) {
				const label = cohortOf(student);
				const group = cohortGroupOf(student);
				const attended = event.attended.has(student.userId);
				if (label && group) {
					tally(cohorts, label, group.rank, attended, !seenCohorts.has(label));
					seenCohorts.add(label);
				}
				const program = student.studyProgram;
				tally(programs, program, 0, attended, !seenPrograms.has(program));
				seenPrograms.add(program);
			}
		}
		const withoutRank = ({ rank: _rank, ...entry }: GroupTally) => entry;
		return {
			repeat,
			newcomers: [...newcomers].map(([code, entry]) => ({ code, ...entry })),
			kull: [...cohorts.values()].sort((a, b) => a.rank - b.rank).map(withoutRank),
			program: [...programs.values()]
				.sort((a, b) => a.label.localeCompare(b.label, "nb"))
				.map(withoutRank),
		};
	},
});

type ReportBucket = { value: string; label: string; count: number };

async function reportRows(ctx: QueryCtx, until: number) {
	const reports = await ctx.db
		.query("feedbackReports")
		.withIndex("by_eventStart", (q) =>
			q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", until),
		)
		.order("desc")
		.take(MAX_REPORTS);
	return reports.filter((report) => report.status !== "building");
}

function bucketsOf(
	report: Doc<"feedbackReports">,
	key: string,
): { answered: number; buckets: ReportBucket[] } {
	const question = report.questions.find((candidate) => candidate.key === key);
	return { answered: question?.answered ?? 0, buckets: question?.buckets ?? [] };
}

function ratingsOf(reports: readonly Doc<"feedbackReports">[]) {
	const counts = [0, 0, 0, 0, 0];
	for (const report of reports) {
		for (const bucket of bucketsOf(report, "satisfaction").buckets) {
			const index = Number(bucket.value) - 1;
			if (index >= 0 && index < 5) counts[index] = (counts[index] ?? 0) + bucket.count;
		}
	}
	return counts;
}

const MAX_PRIKKER = 5000;

async function prikkerMeasuredFrom(ctx: QueryCtx, now: number) {
	const earliest = await ctx.db.query("points").withIndex("by_creation_time").first();
	const retained = now - POINT_LIFETIME_MS;
	return Math.max(FIRST_INSIGHT_START, Math.min(earliest?._creationTime ?? retained, retained));
}

async function prikkRowsSince(ctx: QueryCtx, measuredFrom: number) {
	const points = (
		await ctx.db
			.query("points")
			.withIndex("by_creation_time", (q) => q.gte("_creationTime", measuredFrom))
			.take(MAX_PRIKKER)
	).filter((point) => !isRevokedPoint(point));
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

export const students = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = startOfHourAt(requested);
		const { events: held, stored } = await loadInsightEvents(ctx, now);
		const lastYearCutoff = sameDateLastYear(now);
		const registrants = new Map<string, Id<"users">[][]>();
		const lastYearRegistrants = new Map<string, Id<"users">[][]>();
		for (const event of held) {
			const semester = insightSemesterOf(event.eventStart);
			if (!semester) continue;
			const code = semesterCode(semester);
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
		const lastYearSemester = insightSemesterOf(lastYearCutoff);
		const lastYearCode = lastYearSemester ? semesterCode(lastYearSemester) : null;
		const firstTimers = firstTimersByEvent(
			held.flatMap((event) => {
				const stats = stored.get(event._id);
				return stats
					? [{ id: event._id, start: event.eventStart, registrants: stats.registrants }]
					: [];
			}),
		);
		const firstOf = (code: string, until: number) => {
			const found = new Set<string>();
			let measured = false;
			for (const event of held) {
				const semester = insightSemesterOf(event.eventStart);
				if (!semester || semesterCode(semester) !== code || event.eventStart > until) continue;
				const first = firstTimers.get(event._id);
				if (!first) continue;
				measured = true;
				for (const userId of first) found.add(userId);
			}
			return measured ? found.size : null;
		};
		const participation = [...registrants].map(([code, lists]) => ({
			code,
			...distinctAndRepeat(lists),
			first: firstOf(code, Number.POSITIVE_INFINITY),
		}));
		const lastYear = lastYearCode
			? {
					code: lastYearCode,
					...distinctAndRepeat(lastYearRegistrants.get(lastYearCode) ?? []),
					first: firstOf(lastYearCode, lastYearCutoff),
				}
			: null;

		const open = eventSemesterOf(now);
		const openEvents = await openSemesterRegistrants(ctx, open, now);
		const directory = await studentDirectory(ctx, now);
		const registered = new Set(openEvents.flatMap(({ registrants: ids }) => ids));
		const measuredFrom = await prikkerMeasuredFrom(ctx, now);
		const prikkRows = await prikkRowsSince(ctx, measuredFrom);
		const registrantSets = new Map(
			[...registrants].map(([code, lists]) => [code, new Set<string>(lists.flat())]),
		);
		const prikkBySemester = prikkerBySemester(prikkRows, (code) => registrantSets.get(code));
		const openCode = semesterCode(open);
		const prikkerMeasured = (code: string) => {
			const parsed = parseSemesterCode(code);
			return parsed !== null && isPrikkSemesterMeasured(parsed, measuredFrom);
		};
		const prikkSemesters = [...registrantSets.keys()].flatMap((code) => {
			if (!prikkerMeasured(code)) return [];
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
		const openRange = eventSemesterRange(open.semester, open.year);
		const prikkUsers = new Set(
			prikkRows
				.filter((row) => row.at >= openRange.start && row.at < openRange.end)
				.map((row) => row.userId),
		);
		const reach = new Map<
			string,
			{
				cohort: string;
				program: string;
				rank: number;
				registered: number;
				population: number;
				withPrikk: number;
			}
		>();
		const touch = (student: Doc<"students">, isRegistered: boolean) => {
			const label = cohortOf(student);
			const group = cohortGroupOf(student);
			if (!label || !group) return;
			const key = `${label}|${student.studyProgram}`;
			const entry = reach.get(key) ?? {
				cohort: label,
				program: student.studyProgram,
				rank: group.rank,
				registered: 0,
				population: 0,
				withPrikk: 0,
			};
			entry.population += 1;
			if (isRegistered) {
				entry.registered += 1;
				if (prikkUsers.has(student.userId)) entry.withPrikk += 1;
			}
			reach.set(key, entry);
		};
		for (const student of directory.population)
			touch(student as Doc<"students">, registered.has(student.userId));

		const reports = await reportRows(ctx, now);
		const lastYearReports = reports.filter((report) => report.eventStart <= lastYearCutoff);
		const feedbackOf = (list: readonly Doc<"feedbackReports">[]) => {
			const channels = new Map<string, number>();
			let answered = 0;
			let workYes = 0;
			let workAnswers = 0;
			for (const report of list) {
				const question = bucketsOf(report, "word_of_mouth");
				answered += question.answered;
				for (const bucket of question.buckets) {
					channels.set(bucket.label, (channels.get(bucket.label) ?? 0) + bucket.count);
				}
				const work = bucketsOf(report, "want_to_work");
				workAnswers += work.answered;
				workYes += work.buckets.find((bucket) => bucket.value === "ja")?.count ?? 0;
			}
			return {
				ratings: ratingsOf(list),
				events: list.length,
				answered,
				channels: [...channels],
				workYes,
				workAnswers,
			};
		};
		const groupByCode = (list: readonly Doc<"feedbackReports">[]) => {
			const groups = new Map<string, Doc<"feedbackReports">[]>();
			for (const report of list) {
				const semester = insightSemesterOf(report.eventStart);
				if (!semester) continue;
				const code = semesterCode(semester);
				groups.set(code, [...(groups.get(code) ?? []), report]);
			}
			return groups;
		};
		const productOf = new Map(held.map((event) => [event._id, event.product?.name]));
		const byProduct = new Map<string, { code: string; product: string; ratings: number[] }>();
		for (const report of reports) {
			const semester = insightSemesterOf(report.eventStart);
			if (!semester) continue;
			const code = semesterCode(semester);
			const product = productOf.get(report.eventId) ?? "Ukjent produkt";
			const entry = byProduct.get(`${code}|${product}`) ?? {
				code,
				product,
				ratings: [0, 0, 0, 0, 0],
			};
			ratingsOf([report]).forEach((count, index) => {
				entry.ratings[index] = (entry.ratings[index] ?? 0) + count;
			});
			byProduct.set(`${code}|${product}`, entry);
		}
		return {
			participation,
			lastYear,
			prikker: {
				semesters: prikkSemesters,
				earlier: prikkerMeasured(openCode)
					? { ...earlierPrikkSplit(prikkRows, open, openRegistrants), measuredFrom }
					: null,
			},
			satisfactionByProduct: [...byProduct.values()],
			reach: [...reach.values()]
				.sort((a, b) => a.rank - b.rank)
				.map(({ rank: _rank, ...entry }) => entry),
			feedback: [...groupByCode(reports)].map(([code, list]) => ({ code, ...feedbackOf(list) })),
			feedbackLastYear: lastYearCode
				? {
						code: lastYearCode,
						...feedbackOf(groupByCode(lastYearReports).get(lastYearCode) ?? []),
					}
				: null,
		};
	},
});

const TERM_OF = { vår: "spring", høst: "autumn" } as const;

type CompanyFeedback = { code: string; ratings: number[]; yes: number; answers: number };
type CompanySales = { code: string; ore: number; listings: number };

async function applicationsFor(ctx: QueryCtx, semesterId: Id<"semesters">) {
	return await ctx.db
		.query("companyApplications")
		.withIndex("by_semesterId_and_status", (q) => q.eq("semesterId", semesterId))
		.take(MAX_APPLICATIONS);
}

function companyByOrgLookup(ctx: QueryCtx) {
	const cache = new Map<string, Promise<Doc<"companies"> | null>>();
	return (orgNumber: string) => {
		const cached =
			cache.get(orgNumber) ??
			(async () => {
				const number = Number(orgNumber);
				if (!Number.isFinite(number)) return null;
				return await ctx.db
					.query("companies")
					.withIndex("by_orgNumber", (q) => q.eq("orgNumber", number))
					.first();
			})();
		cache.set(orgNumber, cached);
		return cached;
	};
}

export const companies = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = startOfHourAt(requested);
		const { rows, events: held } = await loadInsightEvents(ctx, now);
		const open = eventSemesterOf(now);
		const target = nextSemester(open);
		const semester = await ctx.db
			.query("semesters")
			.withIndex("by_year_and_term", (q) =>
				q.eq("year", target.year).eq("term", TERM_OF[target.semester]),
			)
			.first();
		const status = new Map<
			Id<"companies">,
			"none" | "applied" | "offer" | "confirmed" | "declined"
		>();
		const rank = { none: 0, declined: 1, applied: 2, offer: 3, confirmed: 4 } as const;
		const companyByOrg = companyByOrgLookup(ctx);
		if (semester) {
			for (const application of await applicationsFor(ctx, semester._id)) {
				const company = await companyByOrg(application.orgNumber);
				if (!company) continue;
				const next =
					application.status === "confirmed"
						? "confirmed"
						: application.status === "declined"
							? "declined"
							: application.status === "applied"
								? "applied"
								: application.status === "offer_sent" || application.status === "new_date_requested"
									? "offer"
									: "none";
				const current = status.get(company._id) ?? "none";
				if (rank[next] > rank[current]) status.set(company._id, next);
			}
		}

		const eventCompany = new Map(held.map((event) => [event._id, event.hostingCompany]));
		const feedback = new Map<string, Map<string, CompanyFeedback>>();
		for (const report of await reportRows(ctx, now)) {
			const companyId = eventCompany.get(report.eventId);
			const semester = insightSemesterOf(report.eventStart);
			if (!companyId || !semester) continue;
			const code = semesterCode(semester);
			const perCode = feedback.get(companyId) ?? new Map<string, CompanyFeedback>();
			const entry = perCode.get(code) ?? { code, ratings: [0, 0, 0, 0, 0], yes: 0, answers: 0 };
			ratingsOf([report]).forEach((count, index) => {
				entry.ratings[index] = (entry.ratings[index] ?? 0) + count;
			});
			const question = bucketsOf(report, "want_to_work");
			entry.answers += question.answered;
			entry.yes += question.buckets.find((bucket) => bucket.value === "ja")?.count ?? 0;
			perCode.set(code, entry);
			feedback.set(companyId, perCode);
		}

		const directory = await studentDirectory(ctx, now);
		const programPopulation = new Map<string, number>();
		for (const student of directory.population) {
			programPopulation.set(
				student.studyProgram,
				(programPopulation.get(student.studyProgram) ?? 0) + 1,
			);
		}
		const openEvents = await openSemesterRegistrants(ctx, open, now);
		const programReach = new Map<string, Map<string, number>>();
		for (const { event, registrants } of openEvents) {
			const students = await directory.studentsOf(registrants.map((userId) => ({ userId })));
			const perProgram = programReach.get(event.hostingCompany) ?? new Map<string, number>();
			const seen = new Set<string>();
			for (const student of students) {
				if (seen.has(`${student.userId}`)) continue;
				seen.add(`${student.userId}`);
				perProgram.set(student.studyProgram, (perProgram.get(student.studyProgram) ?? 0) + 1);
			}
			programReach.set(event.hostingCompany, perProgram);
		}

		const companyIds = [...new Set(rows.map((row) => row.companyId as Id<"companies">))];
		const companyNames = await companyInfo(ctx, companyIds);
		const listings = [];
		for (const companyId of companyIds) {
			listings.push(
				...(
					await ctx.db
						.query("jobListings")
						.withIndex("by_company", (q) => q.eq("company", companyId))
						.take(MAX_COMPANY_LISTINGS)
				).filter(
					(listing) =>
						listing.published &&
						(listing.publishedAt ?? listing._creationTime) >= FIRST_INSIGHT_START &&
						(listing.publishedAt ?? listing._creationTime) <= now,
				),
			);
		}
		const sales = new Map<string, Map<string, CompanySales>>();
		for (const sale of [
			...eventSales(held, companyNames),
			...(await listingSales(ctx, listings, companyNames)),
		]) {
			const semester = insightSemesterOf(sale.soldAt);
			if (sale.excluded || !semester) continue;
			const code = semesterCode(semester);
			const perCode = sales.get(sale.companyId) ?? new Map<string, CompanySales>();
			const entry = perCode.get(code) ?? { code, ore: 0, listings: 0 };
			entry.ore += sale.revenueOre;
			if (sale.category === "job_listing") entry.listings += sale.quantity;
			perCode.set(code, entry);
			sales.set(sale.companyId, perCode);
		}

		const companies = companyIds.map((companyId) => {
			const info = companyNames.get(companyId);
			return {
				companyId,
				name: info?.name ?? "Ukjent bedrift",
				mainSponsor: info?.mainSponsor ?? false,
				status: status.get(companyId) ?? "none",
				reach: [...(programReach.get(companyId) ?? [])],
				sales: [...(sales.get(companyId)?.values() ?? [])],
				feedback: [...(feedback.get(companyId)?.values() ?? [])],
			};
		});
		return {
			plan: await semesterPlanDemand(ctx, now),
			target,
			programs: [...programPopulation]
				.map(([program, population]) => ({ program, population }))
				.sort((a, b) => a.program.localeCompare(b.program, "nb")),
			companies,
		};
	},
});

async function semesterPlanDemand(ctx: QueryCtx, now: number) {
	const plan: { code: string; applications: number; dates: number }[] = [];
	for (const semester of insightSemesters(now).concat(nextSemester(eventSemesterOf(now)))) {
		const found = await ctx.db
			.query("semesters")
			.withIndex("by_year_and_term", (q) =>
				q.eq("year", semester.year).eq("term", TERM_OF[semester.semester]),
			)
			.first();
		if (!found) continue;
		const dates = await ctx.db
			.query("semesterDates")
			.withIndex("by_semesterId_and_date", (q) => q.eq("semesterId", found._id))
			.take(MAX_APPLICATIONS);
		if (dates.length === 0) continue;
		const applications = await applicationsFor(ctx, found._id);
		plan.push({
			code: semesterCode(semester),
			applications: applications.length,
			dates: dates.filter((date) => !date.closedLabel).length,
		});
	}
	return plan;
}

export type RevenueRow = {
	soldAt: number;
	code: string;
	product: string;
	ore: number;
	quantity: number;
	kind: "event" | "listing";
};

export const revenue = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = startOfHourAt(requested);
		const events = (
			await ctx.db
				.query("events")
				.withIndex("by_eventStart", (q) =>
					q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", now),
				)
				.order("desc")
				.take(MAX_EVENTS)
		).filter((event) => event.published);
		const listings = (
			await ctx.db
				.query("jobListings")
				.withIndex("by_deadlineAndPublished", (q) => q.eq("published", true))
				.order("desc")
				.take(MAX_EVENTS)
		).filter((listing) => (listing.publishedAt ?? listing._creationTime) >= FIRST_INSIGHT_START);
		const companies = await companyInfo(ctx, [
			...events.map((event) => event.hostingCompany),
			...listings.map((listing) => listing.company),
		]);
		const sales: Sale[] = [
			...eventSales(events, companies),
			...(await listingSales(ctx, listings, companies)).filter((sale) => sale.soldAt <= now),
		].filter((sale) => !sale.excluded);
		const rows: RevenueRow[] = sales.flatMap((sale) => {
			const semester = insightSemesterOf(sale.soldAt);
			if (!semester) return [];
			return [
				{
					soldAt: sale.soldAt,
					code: semesterCode(semester),
					product: sale.productName,
					ore: sale.revenueOre,
					quantity: sale.quantity,
					kind: sale.category === "job_listing" ? ("listing" as const) : ("event" as const),
				},
			];
		});
		return {
			rows,
			budget: await budgetFor(ctx, nextSemester(eventSemesterOf(now))),
			invoiced: await invoicedIn(ctx, eventSemesterOf(now), now),
		};
	},
});

async function invoicedIn(
	ctx: QueryCtx,
	semester: ReturnType<typeof eventSemesterOf>,
	now: number,
) {
	const { start, end } = eventSemesterRange(semester.semester, semester.year);
	const totals = { code: semesterCode(semester), sentOre: 0, sent: 0, pendingOre: 0, pending: 0 };
	for (const status of ["sent", "pending"] as const) {
		const invoices = await ctx.db
			.query("invoices")
			.withIndex("by_status_and_serviceAt", (q) =>
				q
					.eq("status", status)
					.gte("serviceAt", Math.max(start, INVOICES_FROM))
					.lt("serviceAt", Math.min(end, now + 1)),
			)
			.take(MAX_INVOICES);
		for (const invoice of invoices) {
			const resolved = await resolveInvoice(ctx, invoice);
			if (resolved.kind !== "ready") continue;
			totals[`${status}Ore`] += resolved.details.line.unitPrice;
			totals[status] += 1;
		}
	}
	return totals;
}

function productPriceLookup(ctx: QueryCtx) {
	const cache = new Map<Id<"products">, Promise<number>>();
	return (productId: Id<"products">) => {
		const cached =
			cache.get(productId) ?? ctx.db.get(productId).then((product) => product?.unitPriceOre ?? 0);
		cache.set(productId, cached);
		return cached;
	};
}

async function budgetFor(ctx: QueryCtx, target: ReturnType<typeof nextSemester>) {
	const semester = await ctx.db
		.query("semesters")
		.withIndex("by_year_and_term", (q) =>
			q.eq("year", target.year).eq("term", TERM_OF[target.semester]),
		)
		.first();
	const empty = {
		target,
		confirmedEvents: 0,
		confirmedListings: 0,
		confirmedOre: 0,
		offers: 0,
		offerLowOre: 0,
		offerHighOre: 0,
		competingDates: [] as string[],
	};
	if (!semester) return empty;
	const applications = await applicationsFor(ctx, semester._id);
	const dates = await ctx.db
		.query("semesterDates")
		.withIndex("by_semesterId_and_date", (q) => q.eq("semesterId", semester._id))
		.take(400);
	const openDates = new Set(dates.filter((date) => !date.closedLabel).map((date) => date.date));
	const taken = new Set<string>();
	const companyByOrg = companyByOrgLookup(ctx);
	const productPrice = productPriceLookup(ctx);
	let confirmedOre = 0;
	let confirmedEvents = 0;
	for (const application of applications) {
		if (application.status !== "confirmed") continue;
		confirmedEvents += 1;
		if (application.assignedDate) taken.add(application.assignedDate);
		const company = await companyByOrg(application.orgNumber);
		if (company?.mainSponsor) continue;
		const event = application.eventId ? await ctx.db.get(application.eventId) : null;
		confirmedOre += event?.product?.unitPriceOre ?? (await productPrice(application.productId));
	}
	const offers = [];
	for (const application of applications) {
		if (application.status !== "offer_sent" && application.status !== "new_date_requested")
			continue;
		const own = await ctx.db
			.query("companyApplicationOffers")
			.withIndex("by_applicationId", (q) => q.eq("applicationId", application._id))
			.take(MAX_OFFERS);
		for (const offer of own) {
			if (offer.status !== "pending" || taken.has(offer.date) || !openDates.has(offer.date))
				continue;
			offers.push({ date: offer.date, priceOre: await productPrice(offer.productId) });
		}
	}
	const { start, end } = eventSemesterRange(target.semester, target.year);
	const orders = (
		await ctx.db
			.query("jobListingOrders")
			.withIndex("by_status", (q) => q.eq("status", "published"))
			.take(MAX_ORDERS)
	).filter((order) => (order.decidedAt ?? 0) >= start && (order.decidedAt ?? 0) < end);
	const range = offerRange(offers);
	return {
		target,
		confirmedEvents,
		confirmedListings: orders.reduce((total, order) => total + order.quantity, 0),
		confirmedOre: confirmedOre + orders.reduce((total, order) => total + order.priceOre, 0),
		offers: offers.length,
		offerLowOre: range.low,
		offerHighOre: range.high,
		competingDates: range.competingDates,
	};
}
