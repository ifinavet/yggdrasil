import { STUDY_PROGRAMS } from "@workspace/shared/constants";
import { insightSemesters, nextSemester } from "@workspace/shared/insight";
import {
	DAY_MS,
	eventSemesterOf,
	eventSemesterRange,
	formatOsloDate,
	MINUTE_MS,
	osloDateTimeToEpoch,
} from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalAction, internalMutation, type MutationCtx } from "../_generated/server";
import { builtInFoodItemId } from "../events/food";
import { logoSvg, randomTools, requireLocal, seededRandom } from "../products/localSeed";
import { SEED_PRODUCT_NAMES, seedProductsIfEmpty } from "../products/seed";
import { CONSENT_VERSION, FORM_VERSION } from "../semesterPlanning/rules";
import { runInsightBackfill } from "./insightBackfill";

const COMPANIES = [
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
] as const;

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
const WEEKDAY_APPEAL: Record<number, number> = { 1: 0.9, 2: 1.05, 3: 1, 4: 1.05, 5: 0.7 };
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

type Random = ReturnType<typeof randomTools>;
type Foundation = { companyIds: Id<"companies">[]; userIds: Id<"users">[] };
type Registrant = { userId: Id<"users">; at: number };

const osloDay = (at: number) => formatOsloDate(at, "yyyy-MM-dd");
const osloTime = (at: number, time: string) => osloDateTimeToEpoch(osloDay(at), time);

function weightedSample<T>(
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

function degreeFor(random: Random, year: number) {
	const mix: readonly { degree: Doc<"students">["degree"]; share: number }[] =
		year <= 3 ? DEGREE_MIX.early : DEGREE_MIX.late;
	return weightedSample(random, mix, ({ share }) => share, 1)[0]?.degree ?? "Bachelor";
}

export const seedLocalEngagement = internalAction({
	handler: async (ctx): Promise<{ events: number; alerts: number } | null> => {
		requireLocal();
		const logoIds: Id<"_storage">[] = [];
		for (const [index, { name }] of COMPANIES.entries()) {
			const hue = Math.round((index * 360) / COMPANIES.length + 20);
			logoIds.push(
				await ctx.storage.store(new Blob([logoSvg(name, hue)], { type: "image/svg+xml" })),
			);
		}
		const foundation: Foundation | null = await ctx.runMutation(
			internal.engagement.localSeed.insertFoundation,
			{ logoIds },
		);
		if (!foundation) return null;

		const now = Date.now();
		const seeded = insightSemesters(now);
		let events = 0;
		for (const [index, semester] of seeded.entries()) {
			const range = eventSemesterRange(semester.semester, semester.year);
			const until = Math.min(range.end, now - DAY_MS);
			for (let from = range.start, chunk = 0; from < until; from += 14 * DAY_MS, chunk++) {
				events += await ctx.runMutation(internal.engagement.localSeed.insertPastEvents, {
					...foundation,
					from,
					until: Math.min(from + 14 * DAY_MS, until),
					seed: 7 + index * 100 + chunk,
				});
				await new Promise((resolve) => setTimeout(resolve, 1500));
			}
		}
		events += await ctx.runMutation(internal.engagement.localSeed.insertLiveEvents, {
			...foundation,
			now,
		});
		await ctx.runMutation(internal.engagement.localSeed.insertNextSemesterPlan, { now });
		await runInsightBackfill(ctx, now);
		const alerts: number = await ctx.runMutation(internal.engagement.alerts.detectAlerts, {});
		return { events, alerts };
	},
});

const SEMESTER_TERM = { vår: "spring", høst: "autumn" } as const;

export const insertNextSemesterPlan = internalMutation({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		requireLocal();
		const target = nextSemester(eventSemesterOf(now));
		const range = eventSemesterRange(target.semester, target.year);
		const term = SEMESTER_TERM[target.semester];
		const existing = await ctx.db
			.query("semesters")
			.withIndex("by_year_and_term", (q) => q.eq("year", target.year).eq("term", term))
			.first();
		if (existing) return 0;
		await seedProductsIfEmpty(ctx);
		const productId = async (name: string) => {
			const product = await ctx.db
				.query("products")
				.withIndex("by_name", (q) => q.eq("name", name))
				.unique();
			if (!product) throw new Error(`Missing product ${name}`);
			return product._id;
		};
		const regular = await productId(SEED_PRODUCT_NAMES.regularEvent);
		const large = await productId(SEED_PRODUCT_NAMES.largeEvent);
		const sender = await ctx.db.query("users").first();
		if (!sender) return 0;
		const sentBy = sender._id;

		const semesterId = await ctx.db.insert("semesters", {
			year: target.year,
			term,
			firstDate: formatOsloDate(range.start + 14 * DAY_MS, "yyyy-MM-dd"),
			lastDate: formatOsloDate(range.end - 14 * DAY_MS, "yyyy-MM-dd"),
			status: "open",
		});
		const dates: string[] = [];
		for (let day = range.start + 21 * DAY_MS; dates.length < 12; day += DAY_MS) {
			if (Number(formatOsloDate(day, "i")) > 4) continue;
			dates.push(formatOsloDate(day, "yyyy-MM-dd"));
		}
		for (const date of dates) await ctx.db.insert("semesterDates", { semesterId, date });

		const application = async (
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
				billing: { email: "faktura@example.test", details: "Lokale testdata" },
				targetDegrees: [],
				targetStudyPrograms: [],
				consent: { version: CONSENT_VERSION, consentedAt: now },
				status,
				assignedDate,
			});
		};
		const confirmed = [
			[1, dates[0], regular],
			[2, dates[2], large],
			[3, dates[4], regular],
			[5, dates[6], regular],
		] as const;
		for (const [index, date, product] of confirmed) {
			await application(index, "confirmed", date, product);
		}
		const offered = [
			[4, dates[7], regular],
			[6, dates[8], large],
			[7, dates[8], regular],
		] as const;
		for (const [index, date, product] of offered) {
			const applicationId = await application(index, "offer_sent", undefined, product);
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
		}
		await application(8, "applied", undefined, regular);
		await application(9, "applied", undefined, regular);
		return dates.length;
	},
});

export const insertFoundation = internalMutation({
	args: { logoIds: v.array(v.id("_storage")) },
	handler: async (ctx, { logoIds }): Promise<Foundation | null> => {
		requireLocal();
		const alreadySeeded = await ctx.db
			.query("companies")
			.withIndex("by_orgNumber", (q) => q.eq("orgNumber", FIRST_ORG_NUMBER))
			.first();
		if (alreadySeeded) return null;

		const random = randomTools(seededRandom(314));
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
			const firstName = random.pick(FIRST_NAMES);
			const lastName = random.pick(LAST_NAMES);
			const userId = await ctx.db.insert("users", {
				email: `${firstName}.${lastName}.${index}@student.example`.toLowerCase(),
				firstName,
				lastName,
				image: "",
				externalId: `local-engagement-${index}`,
				locked: false,
			});
			const year = weightedSample(random, YEAR_WEIGHTS, ({ share }) => share, 1)[0]?.year ?? 1;
			const programIndex = Math.min(
				STUDY_PROGRAMS.length - 1,
				Math.floor(random.next() ** programSkew * STUDY_PROGRAMS.length),
			);
			const degree = degreeFor(random, year);
			const enteredAsMasterYear =
				degree === "Master" && year >= 4 && random.next() < MASTER_YEAR_TYPO_SHARE;
			const staleYears = random.next() < STALE_SHARE ? 1 + Math.floor(random.next() * 4) : 0;
			await ctx.db.insert("students", {
				userId,
				name: `${firstName} ${lastName}`,
				studyProgram: STUDY_PROGRAMS[programIndex] as string,
				degree,
				year: (enteredAsMasterYear ? year - 3 : year) + staleYears,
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

async function eagernessByUser(ctx: MutationCtx, userIds: Id<"users">[]) {
	const eagerness = new Map<Id<"users">, number>();
	for (const userId of userIds) {
		const student = await ctx.db
			.query("students")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.first();
		const weights = YEAR_WEIGHTS.find(({ year }) => year === student?.year);
		eagerness.set(userId, weights?.eagerness ?? 1);
	}
	return eagerness;
}

const LOCAL_FOODS = ["pizza", "sushi", "burritos", "taco", "salad", null] as const;

async function localFoodItem(ctx: MutationCtx, title: string) {
	const slug = LOCAL_FOODS[title.length % LOCAL_FOODS.length] ?? null;
	return slug ? await builtInFoodItemId(ctx, slug) : undefined;
}

type EventPlan = {
	companyIndex: number;
	title: string;
	eventStart: number;
	registrationOpens: number;
	participationLimit: number;
	location?: string;
};

async function insertEvent(ctx: MutationCtx, companyIds: Id<"companies">[], plan: EventPlan) {
	const company = COMPANIES[plan.companyIndex] as (typeof COMPANIES)[number];
	return await ctx.db.insert("events", {
		title: plan.title,
		teaser: `Bli kjent med ${company.name}.`,
		description: `Lokale testdata for ${company.name}.`,
		eventStart: plan.eventStart,
		registrationOpens: plan.registrationOpens,
		participationLimit: plan.participationLimit,
		location: plan.location ?? "Store auditorium, IFI",
		foodItem: await localFoodItem(ctx, plan.title),
		language: "Norsk",
		ageRestriction: "Ingen",
		externalEvent: false,
		hostingCompany: companyIds[plan.companyIndex] as Id<"companies">,
		published: true,
	});
}

async function register(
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
	await ctx.db.insert("registrationLog", {
		eventId,
		userId,
		change: status === "registered" ? "registered" : "waitlisted",
		at,
	});
	return registrationId;
}

function frontLoadedTimes(
	random: Random,
	opens: number,
	closes: number,
	count: number,
	steepness: number,
) {
	return Array.from(
		{ length: count },
		() => opens + (closes - opens) * random.next() ** steepness,
	).sort((a, b) => a - b);
}

function attendanceStatusFor(roll: number, attendanceRate: number) {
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
	for (const [index, { userId, at }] of people.entries()) {
		const status = index < event.registeredCount ? "registered" : "waitlist";
		const registrationId = await register(ctx, event.eventId, { userId, at }, status);
		if (status !== "registered") continue;
		await ctx.db.patch(registrationId, {
			attendanceStatus: attendanceStatusFor(random.next(), event.attendanceRate),
			attendanceTime: event.eventStart + Math.floor(random.next() * 20) * MINUTE_MS,
		});
	}
}

async function insertLateLeavers(
	ctx: MutationCtx,
	random: Random,
	event: { eventId: Id<"events">; eventStart: number; registrationOpens: number },
	userIds: Id<"users">[],
) {
	for (const userId of userIds) {
		const joined = event.registrationOpens + random.next() * DAY_MS;
		const left = event.eventStart - (1 + random.next() * 20) * 60 * MINUTE_MS;
		await ctx.db.insert("registrationLog", {
			eventId: event.eventId,
			userId,
			change: "registered",
			at: joined,
		});
		await ctx.db.insert("registrationLog", {
			eventId: event.eventId,
			userId,
			change: "unregistered",
			fromStatus: "registered",
			at: left,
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
		requireLocal();
		const random = randomTools(seededRandom(seed));
		const eagerness = await eagernessByUser(ctx, userIds);
		let events = 0;
		for (let day = from; day < until; day += DAY_MS) {
			const weekday = Number(formatOsloDate(day, "i"));
			const appeal = WEEKDAY_APPEAL[weekday];
			if (appeal === undefined || random.next() > 0.32) continue;

			const companyIndex = weightedSample(
				random,
				[...COMPANIES.keys()],
				(index) => COMPANIES[index]?.popularity ?? 1,
				1,
			)[0] as number;
			const slot = random.pick(TIMESLOTS);
			const eventStart = osloTime(day, slot.time);
			const registrationOpens = osloTime(eventStart - 14 * DAY_MS, "12:00");
			const participationLimit = random.pick(PARTICIPATION_LIMITS);
			const company = COMPANIES[companyIndex] as (typeof COMPANIES)[number];
			const interest = company.popularity * slot.appeal * appeal * (0.55 + random.next() * 0.55);
			const interested = Math.min(userIds.length, Math.round(participationLimit * interest));
			const registeredCount = Math.min(participationLimit, interested);

			const eventId = await insertEvent(ctx, companyIds, {
				companyIndex,
				title: `${random.pick(EVENT_KINDS)} med ${company.name}`,
				eventStart,
				registrationOpens,
				participationLimit,
			});
			const people = weightedSample(
				random,
				userIds,
				(userId) => eagerness.get(userId) ?? 1,
				interested + 3,
			);
			const steepness = interest > 1 ? 4 : 2;
			const times = frontLoadedTimes(random, registrationOpens, eventStart, interested, steepness);
			const attendanceRate =
				0.86 - ((day - from) / DAY_MS / 120) * 0.12 + (random.next() - 0.5) * 0.08;

			await registerPeople(
				ctx,
				random,
				{ eventId, eventStart, registeredCount, attendanceRate },
				people
					.slice(0, interested)
					.map((userId, index) => ({ userId, at: times[index] as number })),
			);

			const lateLeavers = random.between({ min: 0, max: 3 });
			await insertLateLeavers(
				ctx,
				random,
				{ eventId, eventStart, registrationOpens },
				people.slice(interested, interested + lateLeavers),
			);
			events++;
		}
		return events;
	},
});

export const insertLiveEvents = internalMutation({
	args: {
		companyIds: v.array(v.id("companies")),
		userIds: v.array(v.id("users")),
		now: v.number(),
	},
	handler: async (ctx, { companyIds, userIds, now }) => {
		requireLocal();
		const random = randomTools(seededRandom(99));
		const eagerness = await eagernessByUser(ctx, userIds);
		const crowd = (count: number, excluded: Id<"users">[] = []) =>
			weightedSample(
				random,
				userIds.filter((userId) => !excluded.includes(userId)),
				(userId) => eagerness.get(userId) ?? 1,
				count,
			);
		const inDays = (days: number, time: string) => osloTime(now + days * DAY_MS, time);

		const codeNightOpens = inDays(-1, "12:00");
		const codeNight = await insertEvent(ctx, companyIds, {
			companyIndex: 0,
			title: "Kodekveld med Kvitfjell Kode",
			eventStart: inDays(5, "17:15"),
			registrationOpens: codeNightOpens,
			participationLimit: 80,
		});
		const codeNightCrowd = crowd(109);
		const fullTimes = frontLoadedTimes(
			random,
			codeNightOpens,
			codeNightOpens + 9 * MINUTE_MS,
			80,
			1.4,
		);
		for (const [index, userId] of codeNightCrowd.slice(0, 80).entries()) {
			await register(ctx, codeNight, { userId, at: fullTimes[index] as number }, "registered");
		}
		for (const [index, userId] of codeNightCrowd.slice(80).entries()) {
			await register(
				ctx,
				codeNight,
				{ userId, at: codeNightOpens + (10 + index * 17) * MINUTE_MS },
				"waitlist",
			);
		}

		const presentationOpens = inDays(-6, "12:00");
		const presentation = await insertEvent(ctx, companyIds, {
			companyIndex: 1,
			title: "Bedriftspresentasjon med Brattli Consulting",
			eventStart: inDays(4, "16:15"),
			registrationOpens: presentationOpens,
			participationLimit: 60,
		});
		const presentationCrowd = crowd(52, codeNightCrowd);
		const presentationTimes = frontLoadedTimes(
			random,
			presentationOpens,
			now - 3 * 60 * MINUTE_MS,
			52,
			2.2,
		);
		const leavers = presentationCrowd.slice(0, 11);
		for (const [index, userId] of presentationCrowd.entries()) {
			const at = presentationTimes[index] as number;
			if (index >= leavers.length) {
				await register(ctx, presentation, { userId, at }, "registered");
				continue;
			}
			const left = now - (40 - index * 3.5) * MINUTE_MS;
			await ctx.db.insert("registrationLog", {
				eventId: presentation,
				userId,
				change: "registered",
				at,
			});
			await ctx.db.insert("registrationLog", {
				eventId: presentation,
				userId,
				change: "unregistered",
				fromStatus: "registered",
				at: left,
			});
			if (index % 2 === 0 && index < 10) {
				await register(
					ctx,
					codeNight,
					{ userId, at: left + (2 + index / 2) * MINUTE_MS },
					"waitlist",
				);
			}
		}

		const plans: (EventPlan & { registered: number; steepness: number })[] = [
			{
				companyIndex: 6,
				title: "Workshop i skyarkitektur med Gaular Data",
				eventStart: inDays(2, "12:15"),
				registrationOpens: inDays(-10, "12:00"),
				participationLimit: 40,
				registered: 15,
				steepness: 1,
			},
			{
				companyIndex: 4,
				title: "Lunsjforedrag med Lysaker Systems",
				eventStart: inDays(12, "12:15"),
				registrationOpens: inDays(2, "12:00"),
				participationLimit: 60,
				registered: 0,
				steepness: 1,
			},
			{
				companyIndex: 2,
				title: "Fagkveld om betalingssystemer med Nordhav Bank",
				eventStart: inDays(10, "17:15"),
				registrationOpens: inDays(-4, "12:00"),
				participationLimit: 100,
				registered: 88,
				steepness: 3,
			},
			{
				companyIndex: 3,
				title: "Case-kveld med Solvik Energi",
				eventStart: inDays(8, "18:15"),
				registrationOpens: inDays(-3, "12:00"),
				participationLimit: 40,
				registered: 21,
				steepness: 2.5,
			},
			{
				companyIndex: 9,
				title: "Workshop i dataanalyse med Tromsdal Analytics",
				eventStart: inDays(11, "16:15"),
				registrationOpens: inDays(-2, "12:00"),
				participationLimit: 30,
				registered: 0,
				steepness: 1,
			},
		];
		for (const plan of plans) {
			const eventId = await insertEvent(ctx, companyIds, plan);
			const closes = Math.min(now - MINUTE_MS, plan.eventStart);
			const times = frontLoadedTimes(
				random,
				plan.registrationOpens,
				closes,
				plan.registered,
				plan.steepness,
			);
			for (const [index, userId] of crowd(plan.registered).entries()) {
				await register(ctx, eventId, { userId, at: times[index] as number }, "registered");
			}
		}
		return plans.length + 2;
	},
});
