import { JOB_TYPES, STUDY_PROGRAMS } from "@workspace/shared/constants";
import { defaultFeedbackFields } from "@workspace/shared/feedback";
import { addResponseToReport, createReportQuestions } from "@workspace/shared/feedback/report";
import {
	countAccepted,
	countApplicants,
	FIRST_TRACKED_SEMESTER,
	getNextSemester,
	getSemesterOrder,
	INVOICE_START,
	listInsightSemesters,
	REGISTRATION_LOG_START,
	REMINDER_LOG_START,
} from "@workspace/shared/insight";
import {
	type CalendarSemester,
	convertOsloDateTime,
	DAY_MS,
	type EventSemester,
	formatOsloDate,
	getEventSemester,
	getEventSemesterRange,
	getLatestSemester,
	getOsloDay,
	HOUR_MS,
	MINUTE_MS,
	PRESENTATION_WEEKDAYS,
	TERM_BY_SEMESTER,
} from "@workspace/shared/time";
import { createSeededRandom } from "@workspace/shared/utils";
import type { WithoutSystemFields } from "convex/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { ensureBuiltInFoodItem } from "../events/food";
import { type ActionCtx, internalAction, internalMutation, type MutationCtx } from "../functions";
import { buildLogoSvg, createRandomTools, requireLocalDeployment } from "../products/localSeed";
import { toProductSnapshot } from "../products/sales";
import { SEED_PRODUCT_NAMES, seedMissingProducts } from "../products/seed";
import { CONSENT_VERSION, FORM_VERSION } from "../semesterPlanning/rules";
import { listSemesterDates, resolveEventSemester } from "../semesterPlanning/semesters/helper";
import { findStudentByUser } from "../users/students/helper";
import { markAttendance } from "./attendance";
import { refreshEventStats } from "./stats";

type SeedCompany = {
	name: string;
	popularity: number;
	firstSemester?: number;
	lastSemester?: number;
	semester?: EventSemester;
};

const COMPANIES: readonly SeedCompany[] = [
	{ name: "Kvitfjell Kode", popularity: 1.35 },
	{ name: "Brattli Consulting", popularity: 1.2 },
	{ name: "Nordhav Bank", popularity: 1.15 },
	{ name: "Solvik Energi", popularity: 1.05 },
	{ name: "Lysaker Systems", popularity: 0.95 },
	{ name: "Stryn Software", popularity: 0.85 },
	{ name: "Gaular Data", popularity: 0.8 },
	{ name: "Hardanger Cloud", popularity: 0.7 },
	{ name: "Vestby Security", popularity: 0.65 },
	{ name: "Tromsdal Analytics", popularity: 0.55 },
	{ name: "Fjordline Robotics", popularity: 1.1, lastSemester: 2 },
	{ name: "Bergfrid Helse", popularity: 0.9, firstSemester: 1, semester: "høst" },
	{ name: "Odda Games", popularity: 1.4, firstSemester: 2 },
	{ name: "Lofoten Logistikk", popularity: 0.6, lastSemester: 3 },
	{ name: "Sandnes Telecom", popularity: 0.75, firstSemester: 3 },
	{ name: "Voss Fintech", popularity: 1, firstSemester: 4 },
	{ name: "Røros Rådgivning", popularity: 0.5, semester: "vår" },
	{ name: "Kragerø Kvante", popularity: 1.25, firstSemester: 5 },
	{ name: "Lindesnes Labs", popularity: 0.8, firstSemester: 1, lastSemester: 4 },
	{ name: "Alta Automasjon", popularity: 0.7, firstSemester: 2, semester: "høst" },
	{ name: "Hamar Helsedata", popularity: 0.85, firstSemester: 3, lastSemester: 5 },
	{ name: "Mosjøen Media", popularity: 0.6, firstSemester: 4 },
	{ name: "Bodø Byggtek", popularity: 0.55, lastSemester: 1 },
	{ name: "Notodden Nett", popularity: 0.9, firstSemester: 5 },
];

const FIRST_SEED_START = getEventSemesterRange("vår", 2024).start;

const listSeedSemesters = (now: number) =>
	listInsightSemesters(now).filter(
		(semester) => getSemesterOrder(semester) >= getSemesterOrder(FIRST_TRACKED_SEMESTER),
	);

function listActiveCompanyIndexes(day: number) {
	const { semester, year } = getEventSemester(day);
	const index = (year - FIRST_TRACKED_SEMESTER.year) * 2 + (semester === "høst" ? 1 : 0);
	return [...COMPANIES.keys()].filter((companyIndex) => {
		const company = COMPANIES[companyIndex] as SeedCompany;
		return (
			index >= (company.firstSemester ?? 0) &&
			index <= (company.lastSemester ?? Number.POSITIVE_INFINITY) &&
			(company.semester ?? semester) === semester
		);
	});
}

const FIRST_ORG_NUMBER = 913_000_000;
const STUDENT_COUNT = 300;
const PASSIVE_STUDENT_COUNT = 450;
const STALE_SHARE = 0.3;
const MASTER_YEAR_TYPO_SHARE = 0.6;
const ACTIVE_PROGRAM_SKEW = 1.6;
const PASSIVE_PROGRAM_SKEW = 1.1;
const PARTICIPATION_LIMITS = [30, 40, 40, 60, 60, 80, 100];
const EVENT_KINDS = ["Bedriftspresentasjon", "Workshop", "Fagkveld", "Lunsjforedrag", "Case-kveld"];
const TIMESLOTS = [
	{ time: "12:15", appeal: 0.8 },
	{ time: "16:15", appeal: 1.05 },
	{ time: "17:15", appeal: 1.1 },
	{ time: "18:15", appeal: 0.9 },
] as const;
const YEAR_WEIGHTS = [
	{ year: 1, share: 0.2, eagerness: 1.3 },
	{ year: 2, share: 0.3, eagerness: 0.7 },
	{ year: 3, share: 0.27, eagerness: 1 },
	{ year: 4, share: 0.08, eagerness: 1.2 },
	{ year: 5, share: 0.15, eagerness: 0.5 },
];
const DEGREE_MIX = {
	early: [
		{ degree: "Bachelor", share: 0.8 },
		{ degree: "Master", share: 0.08 },
		{ degree: "Årsstudium", share: 0.07 },
		{ degree: "PhD", share: 0.05 },
	],
	late: [
		{ degree: "Master", share: 0.8 },
		{ degree: "Bachelor", share: 0.12 },
		{ degree: "PhD", share: 0.08 },
	],
} as const;
const FIRST_NAMES = [
	"Ingrid",
	"Emma",
	"Nora",
	"Sara",
	"Maja",
	"Ida",
	"Thea",
	"Sofie",
	"Hedda",
	"Tiril",
	"Jakob",
	"Emil",
	"Noah",
	"Oliver",
	"Filip",
	"Lukas",
	"Henrik",
	"Aksel",
	"Magnus",
	"Sander",
];
const LAST_NAMES = [
	"Hansen",
	"Johansen",
	"Olsen",
	"Larsen",
	"Andersen",
	"Pedersen",
	"Nilsen",
	"Kristiansen",
	"Jensen",
	"Karlsen",
	"Berg",
	"Haugen",
	"Hagen",
	"Bakken",
	"Solberg",
	"Lie",
	"Moen",
	"Dahl",
];

type Random = ReturnType<typeof createRandomTools>;
type SeededIds = { companyIds: Id<"companies">[]; userIds: Id<"users">[] };
type Registrant = { userId: Id<"users">; at: number };

const buildOsloTime = (at: number, time: string) => convertOsloDateTime(getOsloDay(at), time);

function pickWeightedSample<T>(
	random: Random,
	items: readonly T[],
	weight: (item: T) => number,
	count: number,
) {
	return items
		.map((item) => ({ item, key: random.next() ** (1 / weight(item)) }))
		.sort((a, b) => b.key - a.key)
		.slice(0, count)
		.map(({ item }) => item);
}

function pickDegree(random: Random, year: number) {
	const mix: readonly { degree: Doc<"students">["degree"]; share: number }[] =
		year <= 3 ? DEGREE_MIX.early : DEGREE_MIX.late;
	return pickWeightedSample(random, mix, ({ share }) => share, 1)[0]?.degree ?? "Bachelor";
}

export const seedLocalEngagement = internalAction({
	handler: async (ctx): Promise<{ events: number; alerts: number } | null> => {
		requireLocalDeployment();
		const logoIds: Id<"_storage">[] = [];
		for (const [index, { name }] of COMPANIES.entries()) {
			const hue = Math.round((index * 360) / COMPANIES.length + 20);
			logoIds.push(
				await ctx.storage.store(new Blob([buildLogoSvg(name, hue)], { type: "image/svg+xml" })),
			);
		}
		const seededIds: SeededIds | null = await ctx.runMutation(
			internal.engagement.localSeed.insertFoundation,
			{ logoIds },
		);
		if (!seededIds) return null;

		const now = Date.now();
		const seeded = listSeedSemesters(now);
		let events = 0;
		for (const [index, semester] of seeded.entries()) {
			const range = getEventSemesterRange(semester.semester, semester.year);
			const until = Math.min(range.end, now - DAY_MS);
			for (let from = range.start, chunk = 0; from < until; from += 14 * DAY_MS, chunk++) {
				events += await ctx.runMutation(internal.engagement.localSeed.insertPastEvents, {
					...seededIds,
					from,
					until: Math.min(from + 14 * DAY_MS, until),
					seed: 7 + index * 100 + chunk,
				});
				await new Promise((resolve) => setTimeout(resolve, 1500));
			}
		}
		events += await ctx.runMutation(internal.engagement.localSeed.insertLiveEvents, {
			...seededIds,
			now,
		});
		await ctx.runMutation(internal.engagement.localSeed.insertNextSemesterPlan, { now });
		await ctx.runMutation(internal.engagement.localSeed.insertSalesAndPrikker, { now });
		await ctx.runMutation(internal.engagement.localSeed.insertAnsweredOffers, { now });
		await ctx.runMutation(internal.engagement.localSeed.insertAdmissionCounts, { now });
		await refreshSeededStats(ctx, now);
		const alerts: number = await ctx.runMutation(internal.engagement.alerts.detectAlerts, {});
		return { events, alerts };
	},
});

export const insertSalesAndPrikker = internalMutation({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		requireLocalDeployment();
		await insertSeedPrikker(ctx);
		await insertOpenSemesterInvoices(ctx, now);
		await insertSoldListings(ctx, now);
	},
});

async function findProductByName(ctx: MutationCtx, name: string) {
	return await ctx.db
		.query("products")
		.withIndex("by_name", (q) => q.eq("name", name))
		.unique();
}

async function findSeedProduct(ctx: MutationCtx, name: string) {
	const product = await findProductByName(ctx, name);
	if (!product) throw new Error(`Missing product ${name}`);
	return product;
}

async function insertSoldListings(ctx: MutationCtx, now: number) {
	const product = await findProductByName(ctx, SEED_PRODUCT_NAMES.jobListing);
	const companies = await ctx.db.query("companies").take(COMPANIES.length);
	if (!product || companies.length === 0) return;
	const random = createRandomTools(createSeededRandom(512));
	const listings: WithoutSystemFields<Doc<"jobListings">>[] = [];
	for (const semester of listSeedSemesters(now)) {
		const { start, end } = getEventSemesterRange(semester.semester, semester.year);
		const last = Math.min(end, now);
		for (let index = random.drawInteger({ min: 2, max: 7 }); index > 0; index--) {
			const company = random.drawItem(companies);
			const publishedAt = start + Math.floor(random.next() * (last - start));
			const type = random.drawItem(JOB_TYPES);
			listings.push({
				title: `${type} hos ${company.name}`,
				type,
				teaser: `${company.name} ser etter nye utviklere.`,
				description: `Lokale testdata for ${company.name}.`,
				applicationUrl: "https://example.com/soknad",
				contactIds: [],
				published: true,
				company: company._id,
				deadline: publishedAt + 30 * DAY_MS,
				publishedAt,
				product: toProductSnapshot(product),
			});
		}
	}
	await Promise.all(listings.map((listing) => ctx.db.insert("jobListings", listing)));
}

async function insertSeedPrikker(ctx: MutationCtx) {
	if (await ctx.db.query("points").first()) return;
	const students = await ctx.db.query("students").take(400);
	const penalized = students.flatMap((student, index) => {
		const roll = calculatePseudoRandomFraction(index);
		if (roll >= 0.08) return [];
		return roll < 0.02 ? [student._id, student._id] : [student._id];
	});
	await Promise.all(
		penalized.map((studentId) =>
			ctx.db.insert("points", { studentId, reason: "Ikke møtt", severity: 1 }),
		),
	);
}

async function insertOpenSemesterInvoices(ctx: MutationCtx, now: number) {
	const open = getLatestSemester(now);
	const { start } = getEventSemesterRange(open.semester, open.year);
	const semesterId = await resolveEventSemester(ctx, start);
	const events = await ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) =>
			q.gte("eventStart", Math.max(start, INVOICE_START)).lte("eventStart", now),
		)
		.take(200);
	const companies = await Promise.all(events.map((event) => ctx.db.get(event.hostingCompany)));
	const invoiced = events.flatMap((event, index) => {
		const company = companies[index];
		const product = event.product;
		if (event.externalEvent || !event.published || !product?.unitPriceOre || company?.mainSponsor)
			return [];
		return [{ event, company, product, index }];
	});
	await Promise.all(
		invoiced.map(async ({ event, company, product, index }) => {
			const applicationId = await ctx.db.insert("companyApplications", {
				semesterId,
				formVersion: FORM_VERSION,
				orgNumber: String(company?.orgNumber ?? FIRST_ORG_NUMBER),
				registry: {
					name: (company?.name ?? "Bedrift").toUpperCase(),
					organizationForm: { code: "AS", description: "Aksjeselskap" },
					fetchedAt: now,
				},
				contact: { name: "Kontaktperson", email: "kontakt@example.test", phone: "+4741234567" },
				productId: product.productId,
				minStudents: 25,
				maxStudents: 40,
				description: "Presentasjon og kodeoppgave.",
				availableDates: [],
				venue: "campus",
				wantsToUseEscape: "unsure",
				foodAndDrinks: true,
				foodPurchasedBy: "company",
				billing: {
					addressId: await ctx.db.insert("billingAddresses", {
						address: "Testveien 1, 0155 Oslo",
						email: "faktura@example.test",
					}),
				},
				targetDegrees: [],
				targetStudyPrograms: [],
				consent: { version: CONSENT_VERSION, consentedAt: now },
				status: "confirmed",
				eventId: event._id,
			});
			const sent = calculatePseudoRandomFraction(index) < 0.65;
			await ctx.db.insert("invoices", {
				source: { kind: "companyApplication", applicationId },
				sourceKey: `companyApplication:${applicationId}`,
				serviceAt: event.eventStart,
				status: sent ? "sent" : "pending",
				...(sent ? { sentAt: now } : {}),
			});
		}),
	);
}

function calculatePseudoRandomFraction(index: number) {
	return ((index * 7919) % 100) / 100;
}

const REFRESH_BATCH = 5;

export const refreshSeededStatsBatch = internalMutation({
	args: { cursor: v.union(v.string(), v.null()), until: v.number() },
	handler: async (ctx, { cursor, until }) => {
		requireLocalDeployment();
		const page = await ctx.db
			.query("events")
			.withIndex("by_eventStart", (q) =>
				q.gte("eventStart", FIRST_SEED_START).lte("eventStart", until),
			)
			.paginate({ numItems: REFRESH_BATCH, cursor });
		await Promise.all(page.page.map((event) => refreshEventStats(ctx, event._id)));
		return { cursor: page.continueCursor, isDone: page.isDone };
	},
});

async function refreshSeededStats(ctx: ActionCtx, until: number) {
	let cursor: string | null = null;
	for (;;) {
		const batch: { cursor: string; isDone: boolean } = await ctx.runMutation(
			internal.engagement.localSeed.refreshSeededStatsBatch,
			{ cursor, until },
		);
		if (batch.isDone) return;
		cursor = batch.cursor;
	}
}

export const insertNextSemesterPlan = internalMutation({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		requireLocalDeployment();
		const target = getNextSemester(getLatestSemester(now));
		const range = getEventSemesterRange(target.semester, target.year);
		const term = TERM_BY_SEMESTER[target.semester];
		const existing = await ctx.db
			.query("semesters")
			.withIndex("by_year_and_term", (q) => q.eq("year", target.year).eq("term", term))
			.first();
		if (existing?.status === "open") return 0;
		const regularProductId = (await findSeedProduct(ctx, SEED_PRODUCT_NAMES.regularEvent))._id;
		const largeProductId = (await findSeedProduct(ctx, SEED_PRODUCT_NAMES.largeEvent))._id;
		const sender = await ctx.db.query("users").first();
		if (!sender) return 0;
		const sentBy = sender._id;

		const semesterId = await resolveEventSemester(ctx, range.start);
		await ctx.db.patch(semesterId, {
			status: "open",
		});
		const dates = (await listSemesterDates(ctx, semesterId)).map(({ date }) => date);

		const insertApplication = async (
			companyIndex: number,
			status: Doc<"companyApplications">["status"],
			assignedDate: string | undefined,
			product: Id<"products">,
		) => {
			const company = COMPANIES[companyIndex] as (typeof COMPANIES)[number];
			return await ctx.db.insert("companyApplications", {
				semesterId,
				formVersion: FORM_VERSION,
				orgNumber: String(FIRST_ORG_NUMBER + companyIndex),
				registry: {
					name: company.name.toUpperCase(),
					organizationForm: { code: "AS", description: "Aksjeselskap" },
					fetchedAt: now,
				},
				contact: { name: "Kontaktperson", email: "kontakt@example.test", phone: "+4741234567" },
				productId: product,
				minStudents: 25,
				maxStudents: 40,
				description: "Presentasjon og kodeoppgave.",
				availableDates: dates.slice(0, 3),
				venue: "campus",
				wantsToUseEscape: "unsure",
				foodAndDrinks: true,
				foodPurchasedBy: "company",
				billing: {
					addressId: await ctx.db.insert("billingAddresses", {
						address: "Testveien 1, 0155 Oslo",
						email: "faktura@example.test",
					}),
				},
				targetDegrees: [],
				targetStudyPrograms: [],
				consent: { version: CONSENT_VERSION, consentedAt: now },
				status,
				assignedDate,
			});
		};
		const confirmed = [
			[1, dates[0], regularProductId],
			[2, dates[2], largeProductId],
			[3, dates[4], regularProductId],
			[5, dates[6], regularProductId],
		] as const;
		await Promise.all(
			confirmed.map(([index, date, product]) =>
				insertApplication(index, "confirmed", date, product),
			),
		);
		const offered = [
			[4, dates[7], regularProductId],
			[6, dates[8], largeProductId],
			[7, dates[8], regularProductId],
		] as const;
		await Promise.all(
			offered.map(async ([index, date, product]) => {
				const applicationId = await insertApplication(index, "offer_sent", undefined, product);
				await ctx.db.insert("companyApplicationOffers", {
					applicationId,
					date: date as string,
					productId: product,
					maxStudents: 40,
					linkToken: `local-offer-${index}`,
					sentAt: now,
					sentBy,
					status: "pending",
				});
			}),
		);
		await Promise.all([
			insertApplication(8, "applied", undefined, regularProductId),
			insertApplication(9, "applied", undefined, regularProductId),
		]);
		return dates.length;
	},
});

async function insertSeedDates(ctx: MutationCtx, semester: CalendarSemester) {
	const { start } = getEventSemesterRange(semester.semester, semester.year);
	const semesterId = (
		await ctx.db
			.query("semesters")
			.withIndex("by_year_and_term", (q) =>
				q.eq("year", semester.year).eq("term", TERM_BY_SEMESTER[semester.semester]),
			)
			.first()
	)?._id;
	if (!semesterId) return null;
	const existing = await ctx.db
		.query("semesterDates")
		.withIndex("by_semesterId_and_date", (q) => q.eq("semesterId", semesterId))
		.first();
	if (!existing) {
		await Promise.all(
			Array.from({ length: 10 }, (_, week) =>
				ctx.db.insert("semesterDates", {
					semesterId,
					date: getOsloDay(start + (30 + week * 7) * DAY_MS),
				}),
			),
		);
	}
	return semesterId;
}

export const insertAdmissionCounts = internalMutation({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		requireLocalDeployment();
		const open = getLatestSemester(now);
		const seeded = [
			{ semester: "høst", year: open.year - 1, scale: 1 },
			{ semester: "vår", year: open.year, scale: 0.5 },
			{ semester: "høst", year: open.year, scale: 1.4 },
		] as const;
		for (const { semester, year, scale } of seeded) {
			const applicationEndAt = getEventSemesterRange(semester, year).start + 30 * DAY_MS;
			if (applicationEndAt > now) continue;
			const buildLabelCounts = (counts: readonly (readonly [string, number])[]) =>
				countApplicants(
					counts.flatMap(([label, count]) =>
						Array.from({ length: Math.round(count * scale) }, () => label),
					),
				);
			await ctx.db.insert("admissionCounts", {
				applicationEndAt,
				applications: Math.round(40 * scale),
				accepted: countAccepted(Math.round(40 * scale), Math.round(12 * scale)),
				cohorts: buildLabelCounts([
					["Bachelor 1. år", 20],
					["Bachelor 2. år", 10],
					["Master 1. år", 10],
				]),
				programs: buildLabelCounts([
					["Informatikk: programmering og systemarkitektur", 18],
					["Informatikk: design, bruk, interaksjon", 14],
					["Informatikk: robotikk og intelligente systemer", 8],
				]),
				groups: buildLabelCounts([
					["Bedrift", 14],
					["Arrangement", 12],
					["Web", 8],
					["Usikker ennå", 6],
				]),
			});
		}
	},
});

export const insertAnsweredOffers = internalMutation({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		requireLocalDeployment();
		const sender = await ctx.db.query("users").first();
		if (!sender) return;
		const random = createRandomTools(createSeededRandom(211));
		const open = getLatestSemester(now);
		for (const semester of [open, getNextSemester(open)]) {
			const semesterId = await insertSeedDates(ctx, semester);
			if (!semesterId) continue;
			const { start } = getEventSemesterRange(semester.semester, semester.year);
			const confirmed = await ctx.db
				.query("companyApplications")
				.withIndex("by_semesterId_and_status", (q) =>
					q.eq("semesterId", semesterId).eq("status", "confirmed"),
				)
				.take(100);
			const answered = confirmed.flatMap((application, index) => {
				const accepted = { application, status: "accepted" as const };
				if (index % 4 !== 1) return [accepted];
				const status = index % 8 === 1 ? ("new_date_requested" as const) : ("declined" as const);
				return [{ application, status }, accepted];
			});
			await Promise.all(
				answered.map(({ application, status }, index) => {
					const sentAt = Math.min(start, now) - random.drawInteger({ min: 12, max: 40 }) * DAY_MS;
					return ctx.db.insert("companyApplicationOffers", {
						applicationId: application._id,
						date: getOsloDay(start + (30 + index) * DAY_MS),
						productId: application.productId,
						maxStudents: application.maxStudents,
						linkToken: `local-answered-${semesterId}-${index}`,
						sentAt,
						sentBy: sender._id,
						status,
						respondedAt: sentAt + random.drawInteger({ min: 1, max: 9 }) * DAY_MS,
					});
				}),
			);
		}
	},
});

export const insertFoundation = internalMutation({
	args: { logoIds: v.array(v.id("_storage")) },
	handler: async (ctx, { logoIds }): Promise<SeededIds | null> => {
		requireLocalDeployment();
		const isSeeded = await ctx.db
			.query("companies")
			.withIndex("by_orgNumber", (q) => q.eq("orgNumber", FIRST_ORG_NUMBER))
			.first();
		if (isSeeded) return null;
		await seedMissingProducts(ctx);
		await Promise.all(Object.values(SEED_PRODUCT_NAMES).map((name) => findSeedProduct(ctx, name)));

		const random = createRandomTools(createSeededRandom(314));
		const companyIds: Id<"companies">[] = [];
		for (const [index, { name }] of COMPANIES.entries()) {
			const logo = await ctx.db.insert("companyLogos", {
				name,
				image: logoIds[index] as Id<"_storage">,
			});
			companyIds.push(
				await ctx.db.insert("companies", {
					orgNumber: FIRST_ORG_NUMBER + index,
					name,
					description: `${name} er en fiktiv bedrift laget for lokal utvikling.`,
					mainSponsor: index === 0,
					logo,
				}),
			);
		}

		const insertStudent = async (index: number, programSkew: number) => {
			const firstName = random.drawItem(FIRST_NAMES);
			const lastName = random.drawItem(LAST_NAMES);
			const userId = await ctx.db.insert("users", {
				email: `${firstName}.${lastName}.${index}@student.example`.toLowerCase(),
				firstName,
				lastName,
				image: "",
				externalId: `local-engagement-${index}`,
				locked: false,
			});
			const year = pickWeightedSample(random, YEAR_WEIGHTS, ({ share }) => share, 1)[0]?.year ?? 1;
			const programIndex = Math.min(
				STUDY_PROGRAMS.length - 1,
				Math.floor(random.next() ** programSkew * STUDY_PROGRAMS.length),
			);
			const degree = pickDegree(random, year);
			const isMasterEntrant =
				degree === "Master" && year >= 4 && random.next() < MASTER_YEAR_TYPO_SHARE;
			const staleYears = random.next() < STALE_SHARE ? 1 + Math.floor(random.next() * 4) : 0;
			await ctx.db.insert("students", {
				userId,
				studyProgram: STUDY_PROGRAMS[programIndex] as string,
				degree,
				year: (isMasterEntrant ? year - 3 : year) + staleYears,
			});
			return userId;
		};

		const userIds: Id<"users">[] = [];
		for (let index = 0; index < STUDENT_COUNT; index++) {
			userIds.push(await insertStudent(index, ACTIVE_PROGRAM_SKEW));
		}
		for (let index = STUDENT_COUNT; index < STUDENT_COUNT + PASSIVE_STUDENT_COUNT; index++) {
			await insertStudent(index, PASSIVE_PROGRAM_SKEW);
		}
		return { companyIds, userIds };
	},
});

async function loadStudentTraits(ctx: MutationCtx, userIds: Id<"users">[]) {
	const current = getEventSemester(Date.now());
	const currentAutumnYear = current.semester === "høst" ? current.year : current.year - 1;
	const eagerness = new Map<Id<"users">, number>();
	const enrolledFrom = new Map<Id<"users">, number>();
	for (const userId of userIds) {
		const student = await findStudentByUser(ctx, userId);
		const weights = YEAR_WEIGHTS.find(({ year }) => year === student?.year);
		eagerness.set(userId, weights?.eagerness ?? 1);
		const startYear = currentAutumnYear - (student?.year ?? 1) + 1;
		enrolledFrom.set(userId, getEventSemesterRange("høst", startYear).start);
	}
	return { eagerness, enrolledFrom };
}

const LOCAL_FOODS = ["pizza", "sushi", "burritos", "taco", "salad", null] as const;

async function pickLocalFoodItem(ctx: MutationCtx, title: string) {
	const slug = LOCAL_FOODS[title.length % LOCAL_FOODS.length] ?? null;
	return slug ? await ensureBuiltInFoodItem(ctx, slug) : undefined;
}

type EventPlan = {
	companyIndex: number;
	title: string;
	eventStart: number;
	registrationOpens: number;
	participationLimit: number;
	location?: string;
};

const EVENT_PRODUCT_ROTATION = [
	SEED_PRODUCT_NAMES.regularEvent,
	SEED_PRODUCT_NAMES.regularEvent,
	SEED_PRODUCT_NAMES.academicEvent,
	SEED_PRODUCT_NAMES.socialEvent,
] as const;

async function getEventProduct(ctx: MutationCtx, plan: EventPlan) {
	const name =
		plan.participationLimit > 40
			? SEED_PRODUCT_NAMES.largeEvent
			: (EVENT_PRODUCT_ROTATION[
					Math.floor(plan.eventStart / DAY_MS) % EVENT_PRODUCT_ROTATION.length
				] as string);
	const product = await findProductByName(ctx, name);
	return product ? toProductSnapshot(product) : undefined;
}

async function insertEvent(ctx: MutationCtx, companyIds: Id<"companies">[], plan: EventPlan) {
	const company = COMPANIES[plan.companyIndex] as (typeof COMPANIES)[number];
	return await ctx.db.insert("events", {
		product: await getEventProduct(ctx, plan),
		title: plan.title,
		teaser: `Bli kjent med ${company.name}.`,
		description: `Lokale testdata for ${company.name}.`,
		eventStart: plan.eventStart,
		semesterId: await resolveEventSemester(ctx, plan.eventStart),
		registrationOpens: plan.registrationOpens,
		participationLimit: plan.participationLimit,
		location: plan.location ?? "Store auditorium, IFI",
		foodItem: await pickLocalFoodItem(ctx, plan.title),
		language: "Norsk",
		ageRestriction: "Ingen",
		externalEvent: false,
		hostingCompany: companyIds[plan.companyIndex] as Id<"companies">,
		published: true,
	});
}

async function insertSeedRegistration(
	ctx: MutationCtx,
	eventId: Id<"events">,
	{ userId, at }: Registrant,
	status: "registered" | "waitlist",
) {
	const registrationId = await ctx.db.insert("registrations", {
		eventId,
		userId,
		status,
		registrationTime: at,
	});
	if (at >= REGISTRATION_LOG_START) {
		await ctx.db.insert("registrationLog", {
			eventId,
			userId,
			change: status === "registered" ? "registered" : "waitlisted",
			at,
		});
	}
	return registrationId;
}

function buildFrontLoadedTimes(
	random: Random,
	opensAt: number,
	closesAt: number,
	count: number,
	steepness: number,
) {
	return Array.from(
		{ length: count },
		() => opensAt + (closesAt - opensAt) * random.next() ** steepness,
	).sort((a, b) => a - b);
}

function pickAttendanceStatus(roll: number, attendanceRate: number) {
	if (roll < attendanceRate) return "confirmed";
	if (roll < attendanceRate + 0.06) return "late";
	return "no_show";
}

async function registerPeople(
	ctx: MutationCtx,
	random: Random,
	event: {
		eventId: Id<"events">;
		eventStart: number;
		registeredCount: number;
		attendanceRate: number;
	},
	people: Registrant[],
) {
	await Promise.all(
		people.map(async ({ userId, at }, index) => {
			const status = index < event.registeredCount ? "registered" : "waitlist";
			const attendance = pickAttendanceStatus(random.next(), event.attendanceRate);
			const markedAt = event.eventStart + Math.floor(random.next() * 20) * MINUTE_MS;
			const registrationId = await insertSeedRegistration(
				ctx,
				event.eventId,
				{ userId, at },
				status,
			);
			if (status !== "registered") return;
			const registration = await ctx.db.get(registrationId);
			if (registration) await markAttendance(ctx, registration, attendance, undefined, markedAt);
		}),
	);
}

async function insertOfferOutcomes(
	ctx: MutationCtx,
	random: Random,
	event: { eventId: Id<"events">; eventStart: number; registrationOpens: number },
	userIds: Id<"users">[],
) {
	if (event.registrationOpens < REGISTRATION_LOG_START) return;
	const entries = userIds.flatMap((userId): WithoutSystemFields<Doc<"registrationLog">>[] => {
		const offeredAt = event.eventStart - (3 + random.next() * 8) * DAY_MS;
		const outcome = rollOfferOutcome(random.next());
		return [
			{ eventId: event.eventId, userId, change: "offered", at: offeredAt },
			{
				eventId: event.eventId,
				userId,
				...outcome,
				at: offeredAt + (2 + random.next() * 20) * HOUR_MS,
			},
		];
	});
	await Promise.all(entries.map((entry) => ctx.db.insert("registrationLog", entry)));
}

function rollOfferOutcome(roll: number) {
	if (roll < 0.5) return { change: "accepted" as const };
	if (roll < 0.8) return { change: "expired" as const };
	return { change: "unregistered" as const, fromStatus: "pending" as const };
}

async function insertReminderDeliveries(
	ctx: MutationCtx,
	random: Random,
	event: { eventId: Id<"events">; eventStart: number },
	userIds: Id<"users">[],
) {
	if (event.eventStart < REMINDER_LOG_START || random.next() < 0.2) return;
	await Promise.all(
		userIds.map((userId) =>
			ctx.db.insert("eventReminderDeliveries", {
				eventStart: event.eventStart,
				eventId: event.eventId,
				kind: "twoDays",
				userId,
				emailId: `local-${event.eventId}-${userId}`,
				sent: true,
				sentAt: event.eventStart - 2 * DAY_MS,
			}),
		),
	);
}

const FEEDBACK_REPORTS_START = convertOsloDateTime("2026-09-23", "00:00");
const FEEDBACK_CHANNELS = defaultFeedbackFields.find((field) => field.key === "word_of_mouth")
	?.options ?? ["Venner"];

async function insertFeedbackReport(
	ctx: MutationCtx,
	random: Random,
	event: {
		eventId: Id<"events">;
		eventStart: number;
		title: string;
		companyName: string;
		respondents: number;
		goodShare: number;
	},
) {
	if (event.eventStart < FEEDBACK_REPORTS_START || event.respondents === 0) return;
	const closesAt = event.eventStart + 7 * DAY_MS;
	const campaignId = await ctx.db.insert("feedbackCampaigns", {
		eventId: event.eventId,
		status: "closed",
		opensAt: event.eventStart + 2 * 60 * MINUTE_MS,
		closesAt,
		closedAt: closesAt,
		generation: 1,
	});
	const questions = createReportQuestions(defaultFeedbackFields);
	for (let index = 0; index < event.respondents; index++) {
		const isGoodEvent = random.next() < event.goodShare;
		const jobInterestShare = isGoodEvent ? 0.6 : 0.2;
		addResponseToReport(questions, {
			satisfaction: isGoodEvent ? random.drawItem([4, 5, 5]) : random.drawItem([2, 3, 3, 4]),
			want_to_work: random.next() < jobInterestShare ? "ja" : "nei",
			word_of_mouth: [random.drawItem(FEEDBACK_CHANNELS)],
		});
	}
	await ctx.db.insert("feedbackReports", {
		campaignId,
		eventId: event.eventId,
		eventTitle: event.title,
		eventStart: event.eventStart,
		companyName: event.companyName,
		recipientEmail: "kontakt@example.test",
		status: "approved",
		questions,
		totalResponses: event.respondents,
		buildCursor: null,
		revision: 1,
		retentionAt: closesAt + 365 * DAY_MS,
		readyAt: closesAt,
	});
}

async function insertLateLeavers(
	ctx: MutationCtx,
	random: Random,
	event: { eventId: Id<"events">; eventStart: number; registrationOpens: number },
	userIds: Id<"users">[],
) {
	for (const userId of userIds) {
		const joinedAt = event.registrationOpens + random.next() * DAY_MS;
		const leftAt = event.eventStart - (1 + random.next() * 20) * 60 * MINUTE_MS;
		if (event.registrationOpens < REGISTRATION_LOG_START) continue;
		await ctx.db.insert("registrationLog", {
			eventId: event.eventId,
			userId,
			change: "registered",
			at: joinedAt,
		});
		await ctx.db.insert("registrationLog", {
			eventId: event.eventId,
			userId,
			change: "unregistered",
			fromStatus: "registered",
			at: leftAt,
		});
	}
}

export const insertPastEvents = internalMutation({
	args: {
		companyIds: v.array(v.id("companies")),
		userIds: v.array(v.id("users")),
		from: v.number(),
		until: v.number(),
		seed: v.number(),
	},
	handler: async (ctx, { companyIds, userIds, from, until, seed }) => {
		requireLocalDeployment();
		const random = createRandomTools(createSeededRandom(seed));
		const { eagerness, enrolledFrom } = await loadStudentTraits(ctx, userIds);
		const eventPlans: PastEventPlan[] = [];
		for (let day = from; day < until; day += DAY_MS) {
			const isEventDay = PRESENTATION_WEEKDAYS.includes(Number(formatOsloDate(day, "i")));
			if (!isEventDay || random.next() > 0.8) continue;

			const companyIndex = pickWeightedSample(
				random,
				listActiveCompanyIndexes(day),
				(index) => COMPANIES[index]?.popularity ?? 1,
				1,
			)[0] as number;
			const slot = random.drawItem(TIMESLOTS);
			const eventStart = buildOsloTime(day, slot.time);
			const registrationOpens = buildOsloTime(eventStart - 14 * DAY_MS, "12:00");
			const participationLimit = random.drawItem(PARTICIPATION_LIMITS);
			const company = COMPANIES[companyIndex] as (typeof COMPANIES)[number];
			const interest = company.popularity * slot.appeal * (0.55 + random.next() * 0.55);
			const enrolled = userIds.filter((userId) => (enrolledFrom.get(userId) ?? 0) <= day);
			const interested = Math.min(enrolled.length, Math.round(participationLimit * interest));
			const registeredCount = Math.min(participationLimit, interested);
			const title = `${random.drawItem(EVENT_KINDS)} med ${company.name}`;
			const people = pickWeightedSample(
				random,
				enrolled,
				(userId) => eagerness.get(userId) ?? 1,
				interested + 3,
			);
			const steepness = interest > 1 ? 4 : 2;
			eventPlans.push({
				companyIndex,
				title,
				eventStart,
				registrationOpens,
				participationLimit,
				company,
				people,
				interested,
				registeredCount,
				times: buildFrontLoadedTimes(random, registrationOpens, eventStart, interested, steepness),
				attendanceRate: 0.86 - ((day - from) / DAY_MS / 120) * 0.12 + (random.next() - 0.5) * 0.08,
				lateLeavers: random.drawInteger({ min: 0, max: 3 }),
				offered: Math.min(registeredCount, random.drawInteger({ min: 0, max: 4 })),
			});
		}
		await Promise.all(eventPlans.map((plan) => insertPastEvent(ctx, random, companyIds, plan)));
		return eventPlans.length;
	},
});

type PastEventPlan = EventPlan & {
	company: (typeof COMPANIES)[number];
	people: Id<"users">[];
	interested: number;
	registeredCount: number;
	times: number[];
	attendanceRate: number;
	lateLeavers: number;
	offered: number;
};

async function insertPastEvent(
	ctx: MutationCtx,
	random: Random,
	companyIds: Id<"companies">[],
	plan: PastEventPlan,
) {
	const { eventStart, registrationOpens, people, interested, registeredCount, attendanceRate } =
		plan;
	const eventId = await insertEvent(ctx, companyIds, plan);
	await registerPeople(
		ctx,
		random,
		{ eventId, eventStart, registeredCount, attendanceRate },
		people
			.slice(0, interested)
			.map((userId, index) => ({ userId, at: plan.times[index] as number })),
	);
	await Promise.all([
		insertFeedbackReport(ctx, random, {
			eventId,
			eventStart,
			title: plan.title,
			companyName: plan.company.name,
			respondents: Math.round(registeredCount * attendanceRate * 0.35),
			goodShare: Math.min(0.9, 0.35 + plan.company.popularity * 0.3),
		}),
		insertLateLeavers(
			ctx,
			random,
			{ eventId, eventStart, registrationOpens },
			people.slice(interested, interested + plan.lateLeavers),
		),
		insertOfferOutcomes(
			ctx,
			random,
			{ eventId, eventStart, registrationOpens },
			people.slice(0, plan.offered),
		),
		insertReminderDeliveries(
			ctx,
			random,
			{ eventId, eventStart },
			people.slice(0, registeredCount),
		),
	]);
}

export const insertLiveEvents = internalMutation({
	args: {
		companyIds: v.array(v.id("companies")),
		userIds: v.array(v.id("users")),
		now: v.number(),
	},
	handler: async (ctx, { companyIds, userIds, now }) => {
		requireLocalDeployment();
		const random = createRandomTools(createSeededRandom(99));
		const { eagerness } = await loadStudentTraits(ctx, userIds);
		const pickCrowd = (count: number, excluded: Id<"users">[] = []) =>
			pickWeightedSample(
				random,
				userIds.filter((userId) => !excluded.includes(userId)),
				(userId) => eagerness.get(userId) ?? 1,
				count,
			);
		const buildRelativeTime = (days: number, time: string) =>
			buildOsloTime(now + days * DAY_MS, time);

		const codeNightOpens = buildRelativeTime(-1, "12:00");
		const codeNight = await insertEvent(ctx, companyIds, {
			companyIndex: 0,
			title: "Kodekveld med Kvitfjell Kode",
			eventStart: buildRelativeTime(5, "17:15"),
			registrationOpens: codeNightOpens,
			participationLimit: 80,
		});
		const codeNightCrowd = pickCrowd(109);
		const fullTimes = buildFrontLoadedTimes(
			random,
			codeNightOpens,
			codeNightOpens + 9 * MINUTE_MS,
			80,
			1.4,
		);
		await Promise.all([
			...codeNightCrowd
				.slice(0, 80)
				.map((userId, index) =>
					insertSeedRegistration(
						ctx,
						codeNight,
						{ userId, at: fullTimes[index] as number },
						"registered",
					),
				),
			...codeNightCrowd
				.slice(80)
				.map((userId, index) =>
					insertSeedRegistration(
						ctx,
						codeNight,
						{ userId, at: codeNightOpens + (10 + index * 17) * MINUTE_MS },
						"waitlist",
					),
				),
		]);

		const presentationOpens = buildRelativeTime(-6, "12:00");
		const presentation = await insertEvent(ctx, companyIds, {
			companyIndex: 1,
			title: "Bedriftspresentasjon med Brattli Consulting",
			eventStart: buildRelativeTime(4, "16:15"),
			registrationOpens: presentationOpens,
			participationLimit: 60,
		});
		const presentationCrowd = pickCrowd(52, codeNightCrowd);
		const presentationTimes = buildFrontLoadedTimes(
			random,
			presentationOpens,
			now - 3 * 60 * MINUTE_MS,
			52,
			2.2,
		);
		const leavers = presentationCrowd.slice(0, 11);
		await Promise.all(
			presentationCrowd.map(async (userId, index) => {
				const registeredAt = presentationTimes[index] as number;
				if (index >= leavers.length) {
					await insertSeedRegistration(
						ctx,
						presentation,
						{ userId, at: registeredAt },
						"registered",
					);
					return;
				}
				const leftAt = now - (40 - index * 3.5) * MINUTE_MS;
				await ctx.db.insert("registrationLog", {
					eventId: presentation,
					userId,
					change: "registered",
					at: registeredAt,
				});
				await ctx.db.insert("registrationLog", {
					eventId: presentation,
					userId,
					change: "unregistered",
					fromStatus: "registered",
					at: leftAt,
				});
				if (index % 2 === 0 && index < 10) {
					await insertSeedRegistration(
						ctx,
						codeNight,
						{ userId, at: leftAt + (2 + index / 2) * MINUTE_MS },
						"waitlist",
					);
				}
			}),
		);

		const plans: (EventPlan & { registered: number; steepness: number })[] = [
			{
				companyIndex: 6,
				title: "Workshop i skyarkitektur med Gaular Data",
				eventStart: buildRelativeTime(2, "12:15"),
				registrationOpens: buildRelativeTime(-10, "12:00"),
				participationLimit: 40,
				registered: 15,
				steepness: 1,
			},
			{
				companyIndex: 4,
				title: "Lunsjforedrag med Lysaker Systems",
				eventStart: buildRelativeTime(12, "12:15"),
				registrationOpens: buildRelativeTime(2, "12:00"),
				participationLimit: 60,
				registered: 0,
				steepness: 1,
			},
			{
				companyIndex: 2,
				title: "Fagkveld om betalingssystemer med Nordhav Bank",
				eventStart: buildRelativeTime(10, "17:15"),
				registrationOpens: buildRelativeTime(-4, "12:00"),
				participationLimit: 100,
				registered: 88,
				steepness: 3,
			},
			{
				companyIndex: 3,
				title: "Case-kveld med Solvik Energi",
				eventStart: buildRelativeTime(8, "18:15"),
				registrationOpens: buildRelativeTime(-3, "12:00"),
				participationLimit: 40,
				registered: 21,
				steepness: 2.5,
			},
			{
				companyIndex: 9,
				title: "Workshop i dataanalyse med Tromsdal Analytics",
				eventStart: buildRelativeTime(11, "16:15"),
				registrationOpens: buildRelativeTime(-2, "12:00"),
				participationLimit: 30,
				registered: 0,
				steepness: 1,
			},
		];
		await Promise.all(
			plans.map(async (plan) => {
				const closesAt = Math.min(now - MINUTE_MS, plan.eventStart);
				const times = buildFrontLoadedTimes(
					random,
					plan.registrationOpens,
					closesAt,
					plan.registered,
					plan.steepness,
				);
				const registrants = pickCrowd(plan.registered);
				const eventId = await insertEvent(ctx, companyIds, plan);
				await Promise.all(
					registrants.map((userId, index) =>
						insertSeedRegistration(
							ctx,
							eventId,
							{ userId, at: times[index] as number },
							"registered",
						),
					),
				);
			}),
		);
		return plans.length + 2;
	},
});
