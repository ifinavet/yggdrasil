import {
	distinctAndRepeat,
	FIRST_INSIGHT_START,
	type InsightEvent,
	insightSemesterOf,
	nextSemester,
	offerRange,
	repeatNoShows,
	sameDateLastYear,
	semesterCode,
} from "@workspace/shared/insight";
import type { Sale } from "@workspace/shared/products";
import { eventSemesterOf, eventSemesterRange, HOUR_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { internalRoles, requireRole } from "../auth/accessRights";
import { companyInfo, eventSales, listingSales } from "../products/stats";
import { cohortGroupOf, cohortOf } from "./audience";
import { studentDirectory } from "./queries";
import { statsRowsBetween } from "./stats";

const MAX_EVENTS = 1000;
const MAX_REPORTS = 1000;
const MAX_APPLICATIONS = 400;
const MAX_OFFERS = 20;
const MAX_ORDERS = 500;

function hourOf(now: number) {
	return Math.floor(now / HOUR_MS) * HOUR_MS;
}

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

const NO_FACTS = {
	fullyRecorded: false,
	lead: [] as number[],
	gotSeat: [] as number[],
	reminder: null,
};

export async function loadInsightEvents(ctx: QueryCtx, now: number) {
	const events = await heldEvents(ctx, now);
	const facts = new Map(
		(
			await ctx.db
				.query("eventInsight")
				.withIndex("by_eventStart", (q) =>
					q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", now),
				)
				.order("desc")
				.take(MAX_EVENTS)
		).map((row) => [row.eventId, row]),
	);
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
	const insight = new Map<Id<"events">, Doc<"eventInsight">>();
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
		const own = facts.get(event._id);
		if (own) insight.set(event._id, own);
		rows.push({
			id: event._id,
			start: event.eventStart,
			limit: event.participationLimit,
			registered: stats.registered,
			waitlist: stats.waitlist,
			pending: stats.pending,
			showedUp: stats.showedUp,
			fullyRecorded: own?.fullyRecorded ?? NO_FACTS.fullyRecorded,
			product: event.product?.name ?? null,
			companyId: event.hostingCompany,
			companyName: companies.get(event.hostingCompany) as string,
			companyFirstStart: firstStarts.get(event.hostingCompany) ?? event.eventStart,
			food: (event.foodItem ? foods.get(event.foodItem) : null) ?? event.food ?? null,
			lead: own?.lead ?? NO_FACTS.lead,
			gotSeat: own?.gotSeat ?? NO_FACTS.gotSeat,
			reminder: own?.reminder ?? NO_FACTS.reminder,
		});
	}
	return { rows, insight, events: counted, stored };
}

export const events = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		await requireRole(ctx, internalRoles);
		const { rows } = await loadInsightEvents(ctx, hourOf(now));
		return rows;
	},
});

export const attendanceDetail = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = hourOf(requested);
		const { insight, events: held, stored } = await loadInsightEvents(ctx, now);
		const open = eventSemesterOf(now);
		const bySemester = new Map<
			string,
			{ start: number; registrants: string[]; noShowUsers: string[] }[]
		>();
		const openEligible: { registrants: Id<"users">[]; attended: Set<Id<"users">> }[] = [];
		for (const event of held) {
			const facts = insight.get(event._id);
			const semester = insightSemesterOf(event.eventStart);
			if (!facts?.fullyRecorded || !semester) continue;
			const stats = stored.get(event._id);
			if (!stats) continue;
			const code = semesterCode(semester);
			bySemester.set(code, [
				...(bySemester.get(code) ?? []),
				{
					start: event.eventStart,
					registrants: stats.registrants,
					noShowUsers: facts.noShowUsers,
				},
			]);
			if (semester.semester === open.semester && semester.year === open.year) {
				openEligible.push({
					registrants: stats.registrants,
					attended: new Set(facts.attendedUsers),
				});
			}
		}
		const repeat = [...bySemester].map(([code, list]) => ({ code, ...repeatNoShows(list) }));

		const directory = await studentDirectory(ctx, now);
		const cohorts = new Map<
			string,
			{ label: string; rank: number; seats: number; attended: number; events: number }
		>();
		for (const event of openEligible) {
			const students = await directory.studentsOf(event.registrants.map((userId) => ({ userId })));
			const seen = new Set<string>();
			for (const student of students) {
				const label = cohortOf(student);
				const group = cohortGroupOf(student);
				if (!label || !group) continue;
				const entry = cohorts.get(label) ?? {
					label,
					rank: group.rank,
					seats: 0,
					attended: 0,
					events: 0,
				};
				entry.seats += 1;
				if (event.attended.has(student.userId)) entry.attended += 1;
				if (!seen.has(label)) entry.events += 1;
				seen.add(label);
				cohorts.set(label, entry);
			}
		}
		return {
			repeat,
			kull: [...cohorts.values()]
				.sort((a, b) => a.rank - b.rank)
				.map(({ rank: _rank, ...entry }) => entry),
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

export const students = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = hourOf(requested);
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
		const participation = [...registrants].map(([code, lists]) => ({
			code,
			...distinctAndRepeat(lists),
		}));
		const lastYear = lastYearCode
			? { code: lastYearCode, ...distinctAndRepeat(lastYearRegistrants.get(lastYearCode) ?? []) }
			: null;

		const open = eventSemesterOf(now);
		const openEvents = await openSemesterRegistrants(ctx, open, now);
		const directory = await studentDirectory(ctx, now);
		const registered = new Set(openEvents.flatMap(({ registrants: ids }) => ids));
		const reach = new Map<
			string,
			{ cohort: string; program: string; rank: number; registered: number; population: number }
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
			};
			entry.population += 1;
			if (isRegistered) entry.registered += 1;
			reach.set(key, entry);
		};
		for (const student of directory.population)
			touch(student as Doc<"students">, registered.has(student.userId));

		const reports = await reportRows(ctx, now);
		const lastYearReports = reports.filter((report) => report.eventStart <= lastYearCutoff);
		const feedbackOf = (list: readonly Doc<"feedbackReports">[]) => {
			const channels = new Map<string, number>();
			let answered = 0;
			for (const report of list) {
				const question = bucketsOf(report, "word_of_mouth");
				answered += question.answered;
				for (const bucket of question.buckets) {
					channels.set(bucket.label, (channels.get(bucket.label) ?? 0) + bucket.count);
				}
			}
			return {
				ratings: ratingsOf(list),
				events: list.length,
				answered,
				channels: [...channels],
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
		return {
			participation,
			lastYear,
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
		const now = hourOf(requested);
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

		const lastEvent = new Map<string, number>();
		for (const row of rows)
			lastEvent.set(row.companyId, Math.max(lastEvent.get(row.companyId) ?? 0, row.start));
		const eventCompany = new Map(
			held.map((event) => [event._id as string, event.hostingCompany as string]),
		);
		const wantToWork = new Map<string, { yes: number; answers: number }>();
		for (const report of await reportRows(ctx, now)) {
			const companyId = eventCompany.get(report.eventId);
			if (!companyId) continue;
			const question = bucketsOf(report, "want_to_work");
			const entry = wantToWork.get(companyId) ?? { yes: 0, answers: 0 };
			entry.answers += question.answered;
			entry.yes += question.buckets.find((bucket) => bucket.value === "ja")?.count ?? 0;
			wantToWork.set(companyId, entry);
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

		const candidates = [];
		for (const companyId of new Set(rows.map((row) => row.companyId))) {
			const state = status.get(companyId as Id<"companies">) ?? "none";
			if (state === "confirmed") continue;
			const company = await ctx.db.get(companyId as Id<"companies">);
			if (!company || company.mainSponsor) continue;
			candidates.push({
				companyId,
				name: company.name,
				status: state,
				lastEvent: lastEvent.get(companyId) ?? 0,
				wantToWork: wantToWork.get(companyId) ?? { yes: 0, answers: 0 },
				reach: [...(programReach.get(companyId) ?? [])],
			});
		}
		return {
			target,
			programs: [...programPopulation]
				.map(([program, population]) => ({ program, population }))
				.sort((a, b) => a.program.localeCompare(b.program, "nb")),
			candidates,
		};
	},
});

export type RevenueRow = {
	soldAt: number;
	code: string;
	product: string;
	ore: number;
	quantity: number;
};

export const revenue = query({
	args: { now: v.number() },
	handler: async (ctx, { now: requested }) => {
		await requireRole(ctx, internalRoles);
		const now = hourOf(requested);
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
				},
			];
		});
		return { rows, budget: await budgetFor(ctx, nextSemester(eventSemesterOf(now))) };
	},
});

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
