import { DAY_MS } from "@workspace/shared/time";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getProductId,
	insertApplication,
	insertEvent,
	insertMember,
	insertSemester,
	insertStudent,
	insertUser,
	setup,
	setupAdminAndEditor,
} from "../../test/fixtures";
import { countRoundTrips } from "../../test/roundTrips";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { POINT_LIFETIME_MS } from "../points/lifetime";
import { loadRegistrationHistory } from "./history";
import * as insight from "./insight";
import { computeSeatFacts } from "./seatFacts";
import { refreshEventStats } from "./stats";

const parseTime = Date.parse;
const NOW = parseTime("2026-12-10T12:00:00Z");
const OPENS = parseTime("2026-08-20T08:00:00Z");
const START = parseTime("2026-09-10T16:00:00Z");
const LOGGED_OPENS = parseTime("2026-10-05T08:00:00Z");
const LOGGED_START = parseTime("2026-10-20T16:00:00Z");

async function createEventWorld(opens = OPENS, start = START) {
	const { t, companyId, admin } = await setupAdminAndEditor();
	const ada = await insertUser(t, "ada@example.test");
	const bo = await insertUser(t, "bo@example.test");
	await insertStudent(t, ada._id, { degree: "Bachelor", year: 1, studyProgram: "Informatikk" });
	await insertStudent(t, bo._id, { degree: "Master", year: 4, studyProgram: "Data science" });
	const eventId = await insertEvent(t, companyId, {
		registrationOpens: opens,
		eventStart: start,
		participationLimit: 2,
		title: "Bedpres",
	});
	await t.run(async (ctx) => {
		await ctx.db.insert("registrations", {
			eventId,
			userId: ada._id,
			status: "registered",
			registrationTime: start - DAY_MS,
			attendanceStatus: "confirmed",
		});
		await ctx.db.insert("registrations", {
			eventId,
			userId: bo._id,
			status: "registered",
			registrationTime: opens + 1000,
			attendanceStatus: "no_show",
		});
		await ctx.db.insert("registrationLog", {
			eventId,
			userId: ada._id,
			change: "registered",
			at: start - DAY_MS,
		});
		await ctx.db.insert("registrationLog", {
			eventId,
			userId: bo._id,
			change: "registered",
			at: opens + 1000,
		});
	});
	await t.run(async (ctx) => {
		await refreshEventStats(ctx, eventId);
	});
	return { t, companyId, admin, eventId, ada, bo };
}

async function getFacts(
	t: Awaited<ReturnType<typeof createEventWorld>>["t"],
	eventId: Id<"events">,
) {
	return await t.run(async (ctx) => {
		const event = await ctx.db.get(eventId);
		if (!event) throw new Error("missing event");
		return await computeSeatFacts(ctx, event, await loadRegistrationHistory(ctx, eventId));
	});
}

afterEach(() => {
	vi.useRealTimers();
});

describe("insight facts", () => {
	it("computes lead time, reminder group and no-show users from the log", async () => {
		const { t, eventId, bo } = await createEventWorld(LOGGED_OPENS, LOGGED_START);
		const facts = await getFacts(t, eventId);
		expect(facts.leadTimeBuckets).toEqual([1, 1, 0, 0, 0, 0, 1, 0, 0, 0]);
		expect(facts.seatPathBuckets).toEqual([2, 1, 0, 0, 0, 0]);
		expect(facts.reminderTally).toEqual({ group: 1, held: 1, kept: 1, attended: 0 });
		expect(facts.noShowUsers).toEqual([bo._id]);
		expect(facts.lateArrivals).toBe(0);
		expect(facts.offerOutcomes).toEqual([0, 0, 0]);
	});

	it("counts offer outcomes from the log", async () => {
		const { t, eventId, ada } = await createEventWorld(LOGGED_OPENS, LOGGED_START);
		const user = await insertUser(t, "cy@example.test");
		await t.run(async (ctx) => {
			for (const change of ["accepted", "expired"] as const) {
				await ctx.db.insert("registrationLog", {
					eventId,
					userId: user._id,
					change,
					at: LOGGED_START - DAY_MS,
				});
			}
			await ctx.db.insert("registrationLog", {
				eventId,
				userId: ada._id,
				change: "unregistered",
				fromStatus: "pending",
				at: LOGGED_START - 2 * DAY_MS,
			});
		});
		expect((await getFacts(t, eventId)).offerOutcomes).toEqual([1, 1, 1]);
	});

	it("marks a sent two-day reminder", async () => {
		const { t, eventId, ada } = await createEventWorld(LOGGED_OPENS, LOGGED_START);
		await t.run(async (ctx) => {
			await ctx.db.insert("eventReminderDeliveries", {
				eventId,
				eventStart: LOGGED_START,
				kind: "twoDays",
				userId: ada._id,
				emailId: "mail",
				sent: true,
				sentAt: LOGGED_START - 2 * DAY_MS,
			});
		});
		expect((await getFacts(t, eventId)).reminderTally?.group).toBe(0);
	});

	it("finds a sent two-day reminder behind many unconfirmed deliveries", async () => {
		const { t, eventId, ada } = await createEventWorld(LOGGED_OPENS, LOGGED_START);
		await t.run(async (ctx) => {
			for (let index = 0; index < 25; index++) {
				await ctx.db.insert("eventReminderDeliveries", {
					eventId,
					eventStart: LOGGED_START,
					kind: "twoDays",
					userId: ada._id,
					emailId: `pending-${index}`,
					sent: false,
				});
			}
			await ctx.db.insert("eventReminderDeliveries", {
				eventId,
				eventStart: LOGGED_START,
				kind: "twoDays",
				userId: ada._id,
				emailId: "mail",
				sent: true,
				sentAt: LOGGED_START - 2 * DAY_MS,
			});
		});
		expect((await getFacts(t, eventId)).reminderTally?.group).toBe(0);
	});

	it("leaves out facts built on the log for events that opened before it existed", async () => {
		const { t, eventId, bo } = await createEventWorld();
		const facts = await getFacts(t, eventId);
		expect(facts.noShowUsers).toEqual([bo._id]);
		expect(facts).not.toHaveProperty("leadTimeBuckets");
		expect(facts).not.toHaveProperty("seatPathBuckets");
		expect(facts).not.toHaveProperty("offerOutcomes");
		expect(facts).not.toHaveProperty("reminderTally");
	});

	it("leaves out the reminder for events held before delivery tracking", async () => {
		const { t, eventId } = await createEventWorld(
			parseTime("2026-09-27T08:00:00Z"),
			parseTime("2026-09-29T16:00:00Z"),
		);
		const facts = await getFacts(t, eventId);
		expect(facts.leadTimeBuckets).toBeDefined();
		expect(facts).not.toHaveProperty("reminderTally");
	});

	it("keeps the stored facts current when attendance is marked and removes them with the event", async () => {
		const { t, admin, eventId } = await createEventWorld();
		const rows = await t.run((ctx) =>
			ctx.db
				.query("registrations")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.collect(),
		);
		await admin.mutation(api.events.registrations.mutations.updateAttendance, {
			id: rows[0]?._id as Id<"registrations">,
			newStatus: "late",
		});
		const stored = await t.run((ctx) => ctx.db.query("eventStats").collect());
		expect(stored).toHaveLength(1);
		expect(stored[0]?.lateArrivals).toBe(1);
		await t.run(async (ctx) => {
			await ctx.db.delete(eventId);
			await refreshEventStats(ctx, eventId);
		});
		expect(await t.run((ctx) => ctx.db.query("eventStats").collect())).toHaveLength(0);
	});

	it("saves attendance when the registration history is too large for the facts", async () => {
		const { t, admin, eventId, ada } = await createEventWorld();
		await t.run(async (ctx) => {
			for (let index = 0; index <= 4000; index++) {
				await ctx.db.insert("registrationLog", {
					eventId,
					userId: ada._id,
					change: "registered",
					at: OPENS + index,
				});
			}
		});
		const registration = await t.run((ctx) =>
			ctx.db
				.query("registrations")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.first(),
		);
		await admin.mutation(api.events.registrations.mutations.updateAttendance, {
			id: registration?._id as Id<"registrations">,
			newStatus: "late",
		});
		const saved = await t.run((ctx) => ctx.db.get(registration?._id as Id<"registrations">));
		expect(saved?.attendanceStatus).toBe("late");
	});
});

describe("insight queries", () => {
	it("lists only published internal events that have started", async () => {
		const { t, companyId, admin, eventId } = await createEventWorld();
		await insertEvent(t, companyId, { eventStart: NOW + DAY_MS, registrationOpens: OPENS });
		await insertEvent(t, companyId, { eventStart: START, published: false });
		await insertEvent(t, companyId, { eventStart: START, externalEvent: true });
		await insertEvent(t, companyId, { eventStart: parseTime("2023-10-10T16:00:00Z") });
		await t.run(async (ctx) => {
			await refreshEventStats(ctx, eventId);
		});
		const rows = await admin.query(api.engagement.insight.events, { now: NOW });
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			id: eventId,
			registered: 2,
			showedUp: 1,
			fullyRecorded: true,
			companyName: "Testbedrift",
		});
	});

	it("reports repeat no-shows and cohort attendance for the open semester", async () => {
		const { t, companyId, admin, eventId, ada, bo } = await createEventWorld();
		const second = await insertEvent(t, companyId, {
			registrationOpens: OPENS,
			eventStart: START + 7 * DAY_MS,
			participationLimit: 2,
		});
		await t.run(async (ctx) => {
			for (const user of [ada, bo]) {
				await ctx.db.insert("registrations", {
					eventId: second,
					userId: user._id,
					status: "registered",
					registrationTime: OPENS,
					attendanceStatus: "no_show",
				});
			}
			await refreshEventStats(ctx, eventId);
			await refreshEventStats(ctx, second);
		});
		const detail = await admin.query(api.engagement.insight.attendanceDetail, { now: NOW });
		expect(detail.repeat).toEqual([
			{ code: "H26", noShows: 3, repeats: 1, seats: 4, repeaterSeats: 2 },
		]);
		expect(detail.kull).toEqual([
			{ label: "Bachelor 1. år", seats: 2, attended: 1, events: 2 },
			{ label: "Master 4. år", seats: 2, attended: 0, events: 2 },
		]);
	});

	it("counts students, reach and feedback per semester", async () => {
		const { t, admin, eventId } = await createEventWorld();
		const campaignId = await t.run((ctx) =>
			ctx.db.insert("feedbackCampaigns", {
				eventId,
				status: "closed",
				opensAt: START,
				closesAt: START + 1,
				generation: 1,
			}),
		);
		await t.run((ctx) =>
			ctx.db.insert("feedbackReports", {
				campaignId,
				eventId,
				eventTitle: "Bedpres",
				eventStart: START,
				companyName: "Testbedrift",
				recipientEmail: "x@example.test",
				status: "approved",
				questions: [
					{
						key: "satisfaction",
						type: "rating",
						label: "q",
						required: true,
						answered: 3,
						buckets: [
							{ value: "5", label: "5", count: 2 },
							{ value: "3", label: "3", count: 1 },
						],
					},
					{
						key: "word_of_mouth",
						type: "options",
						label: "q",
						required: true,
						options: ["Venner"],
						answered: 3,
						buckets: [{ value: "Venner", label: "Venner", count: 2 }],
					},
				],
				totalResponses: 3,
				buildCursor: null,
				revision: 1,
				retentionAt: NOW,
			}),
		);
		const data = await admin.query(api.engagement.insight.students, { now: NOW });
		expect(data.participation).toEqual([
			{ code: "H26", students: 2, repeaters: 0, events: 1, first: 2 },
		]);
		expect(data.reach).toEqual([
			{
				cohort: "Bachelor 1. år",
				program: "Informatikk",
				registered: 1,
				population: 1,
				withPrikk: 0,
				attended: 1,
				missed: 0,
			},
			{
				cohort: "Master 4. år",
				program: "Data science",
				registered: 1,
				population: 1,
				withPrikk: 0,
				attended: 0,
				missed: 1,
			},
		]);
		expect(data.feedback[0]).toMatchObject({
			code: "H26",
			ratings: [0, 0, 1, 0, 2],
			events: 1,
			answered: 3,
		});
		expect(data.feedback[0]?.channels).toEqual([["Venner", 2]]);
	});

	it("leaves students undecided in reach until attendance is recorded", async () => {
		const { t, companyId, admin, eventId, ada, bo } = await createEventWorld();
		const upcoming = await insertEvent(t, companyId, {
			registrationOpens: OPENS,
			eventStart: NOW + DAY_MS,
			participationLimit: 2,
		});
		const cy = await insertUser(t, "cy@example.test");
		await insertStudent(t, cy._id, { degree: "Master", year: 4, studyProgram: "Data science" });
		await t.run(async (ctx) => {
			for (const user of [ada, bo, cy]) {
				await ctx.db.insert("registrations", {
					eventId: upcoming,
					userId: user._id,
					status: "registered",
					registrationTime: OPENS,
				});
			}
			await refreshEventStats(ctx, eventId);
			await refreshEventStats(ctx, upcoming);
		});
		const data = await admin.query(api.engagement.insight.students, { now: NOW });
		expect(
			data.reach.map(({ program, registered, attended, missed }) => ({
				program,
				registered,
				attended,
				missed,
			})),
		).toEqual([
			{ program: "Informatikk", registered: 1, attended: 1, missed: 0 },
			{ program: "Data science", registered: 2, attended: 0, missed: 0 },
		]);
	});

	it.each([
		{ later: "has no recorded attendance", attendance: undefined, attended: 0, missed: 0 },
		{ later: "was missed too", attendance: "no_show", attended: 0, missed: 1 },
		{ later: "was attended", attendance: "confirmed", attended: 1, missed: 0 },
	] as const)(
		"counts a student who missed one event as missed=$missed when a later one $later",
		async ({ attendance, attended, missed }) => {
			const { t, companyId, admin, bo } = await createEventWorld();
			const later = await insertEvent(t, companyId, {
				registrationOpens: OPENS,
				eventStart: START + DAY_MS,
				participationLimit: 2,
			});
			await t.run(async (ctx) => {
				await ctx.db.insert("registrations", {
					eventId: later,
					userId: bo._id,
					status: "registered",
					registrationTime: OPENS,
					attendanceStatus: attendance,
				});
				await refreshEventStats(ctx, later);
			});
			const data = await admin.query(api.engagement.insight.students, { now: NOW });
			expect(data.reach.find(({ program }) => program === "Data science")).toMatchObject({
				registered: 1,
				attended,
				missed,
			});
		},
	);

	it.each([
		{ uncounted: "has registrations", registrations: 1, missed: 0 },
		{ uncounted: "is empty", registrations: 0, missed: 1 },
	])(
		"counts missed=$missed when an event without stats $uncounted",
		async ({ registrations, missed }) => {
			const { t, companyId, admin, bo } = await createEventWorld();
			const uncounted = await insertEvent(t, companyId, {
				registrationOpens: OPENS,
				eventStart: START + DAY_MS,
				participationLimit: 2,
			});
			await t.run(async (ctx) => {
				for (let index = 0; index < registrations; index += 1) {
					await ctx.db.insert("registrations", {
						eventId: uncounted,
						userId: bo._id,
						status: "registered",
						registrationTime: OPENS,
						attendanceStatus: "confirmed",
					});
				}
			});
			const data = await admin.query(api.engagement.insight.students, { now: NOW });
			expect(data.reach.find(({ program }) => program === "Data science")).toMatchObject({
				registered: 1,
				missed,
			});
		},
	);

	it("counts prikker per semester, the share of registered students and earlier prikker", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(parseTime("2026-06-20T10:00:00Z"));
		const { t, admin, ada, bo } = await createEventWorld();
		const getStudentId = async (userId: Id<"users">) => {
			const student = await t.run(async (ctx) =>
				ctx.db
					.query("students")
					.withIndex("by_userId", (q) => q.eq("userId", userId))
					.first(),
			);
			if (!student) throw new Error("missing student");
			return student._id;
		};
		const adaId = await getStudentId(ada._id);
		const boId = await getStudentId(bo._id);
		vi.setSystemTime(parseTime("2026-07-01T10:00:00Z"));
		await t.run((ctx) =>
			ctx.db.insert("points", { studentId: adaId, reason: "Uteble", severity: 1 }),
		);
		vi.setSystemTime(parseTime("2026-09-15T10:00:00Z"));
		await t.run(async (ctx) => {
			await ctx.db.insert("points", { studentId: adaId, reason: "Uteble", severity: 2 });
			await ctx.db.insert("points", { studentId: boId, reason: "Uteble", severity: 1 });
			await ctx.db.insert("points", {
				studentId: boId,
				reason: "Uteble",
				severity: 1,
				removedAt: parseTime("2026-09-16T10:00:00Z"),
				removalReason: "expired",
			});
			await ctx.db.insert("points", {
				studentId: boId,
				reason: "Uteble",
				severity: 5,
				removedAt: parseTime("2026-09-16T10:00:00Z"),
				removalReason: "removed_by_admin",
			});
		});
		vi.useRealTimers();
		const data = await admin.query(api.engagement.insight.students, { now: NOW });
		expect(data.prikker.semesters).toEqual([
			{ code: "H26", prikker: 4, studentsWithPrikk: 2, students: 2 },
		]);
		expect(data.prikker.earlier).toEqual({
			withEarlier: 1,
			first: 1,
			measuredFrom: NOW - POINT_LIFETIME_MS,
		});
		expect(data.reach.map((entry) => entry.withPrikk)).toEqual([1, 1]);
	});

	it("measures prikker back to the earliest stored prikk once expired prikker are kept", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(parseTime("2026-02-01T10:00:00Z"));
		const { t, admin, ada } = await createEventWorld();
		await t.run(async (ctx) => {
			const student = await ctx.db
				.query("students")
				.withIndex("by_userId", (q) => q.eq("userId", ada._id))
				.first();
			if (!student) throw new Error("missing student");
			await ctx.db.insert("points", {
				studentId: student._id,
				reason: "Uteble",
				severity: 1,
				removedAt: parseTime("2026-08-01T10:00:00Z"),
				removalReason: "expired",
			});
		});
		vi.useRealTimers();
		const data = await admin.query(api.engagement.insight.students, { now: NOW });
		expect(data.prikker.earlier?.measuredFrom).toBeCloseTo(parseTime("2026-02-01T10:00:00Z"), -3);
	});

	it("reports no prikk totals for a semester it cannot read in full", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const { t, admin, ada } = await createEventWorld();
		const insertPrikker = (count: number) =>
			t.run(async (ctx) => {
				const student = await ctx.db
					.query("students")
					.withIndex("by_userId", (q) => q.eq("userId", ada._id))
					.first();
				if (!student) throw new Error("missing student");
				for (let index = 0; index < count; index++) {
					await ctx.db.insert("points", { studentId: student._id, reason: "Uteble", severity: 1 });
				}
			});
		vi.setSystemTime(parseTime("2026-02-01T10:00:00Z"));
		await insertPrikker(1);
		vi.setSystemTime(parseTime("2026-10-01T10:00:00Z"));
		await insertPrikker(insight.MAX_PRIKKER);
		vi.useRealTimers();
		const data = await admin.query(api.engagement.insight.students, { now: NOW });
		expect(data.prikker.semesters).toEqual([]);
		expect(data.prikker.earlier).toBeNull();
	});

	it("lists every company with its application status for the next semester", async () => {
		const { t, companyId, admin, eventId } = await createEventWorld();
		await t.run(async (ctx) => {
			await refreshEventStats(ctx, eventId);
		});
		const none = await admin.query(api.engagement.insight.companies, { now: NOW });
		expect(none.target).toEqual({ semester: "vår", year: 2027 });
		expect(none.companies).toMatchObject([{ companyId, status: "none", mainSponsor: false }]);
		expect(none.companies[0]?.reach).toEqual([
			["Informatikk", 1],
			["Data science", 1],
		]);

		const semesterId = await insertSemester(t);
		const applicationId = await insertApplication(t, semesterId, {
			orgNumber: "123456789",
			status: "offer_sent",
		});
		expect(
			(await admin.query(api.engagement.insight.companies, { now: NOW })).companies[0]?.status,
		).toBe("offer");
		await t.run((ctx) => ctx.db.patch(applicationId, { status: "declined" }));
		expect(
			(await admin.query(api.engagement.insight.companies, { now: NOW })).companies[0]?.status,
		).toBe("declined");
		await t.run((ctx) => ctx.db.patch(applicationId, { status: "confirmed" }));
		expect(
			(await admin.query(api.engagement.insight.companies, { now: NOW })).companies[0]?.status,
		).toBe("confirmed");
	});

	it("sums each company's revenue and sold listings per semester, with the main sponsor at zero", async () => {
		const { t, companyId, admin } = await createEventWorld();
		const productId = await getProductId(t, "regularEvent");
		const product = { productId, name: "Bedpres", unitPriceOre: 3_000_000 };
		const springEvent = await insertEvent(t, companyId, {
			eventStart: parseTime("2026-03-10T16:00:00Z"),
			product,
		});
		const autumnEvent = await insertEvent(t, companyId, { eventStart: START, product });
		const sponsor = await t.run(async (ctx) => {
			const company = await ctx.db.get(companyId);
			if (!company) throw new Error("missing company");
			const { _id, _creationTime, ...fields } = company;
			return await ctx.db.insert("companies", { ...fields, orgNumber: 1, mainSponsor: true });
		});
		const sponsorEvent = await insertEvent(t, sponsor, { eventStart: START, product });
		await t.run(async (ctx) => {
			for (const id of [springEvent, autumnEvent, sponsorEvent]) await refreshEventStats(ctx, id);
		});
		const { companies } = await admin.query(api.engagement.insight.companies, { now: NOW });
		const hostSummary = companies.find((company) => company.companyId === companyId);
		expect(hostSummary?.sales).toEqual(
			expect.arrayContaining([
				{ code: "V26", ore: 3_000_000, listings: 0 },
				{ code: "H26", ore: 3_000_000, listings: 0 },
			]),
		);
		expect(companies.find((company) => company.companyId === sponsor)).toMatchObject({
			mainSponsor: true,
			sales: [{ code: "H26", ore: 0, listings: 0 }],
		});
	});

	it("counts list price revenue without unpublished events or the main sponsor", async () => {
		const { t, companyId, admin } = await createEventWorld();
		const productId = await getProductId(t, "regularEvent");
		const product = { productId, name: "Bedpres", unitPriceOre: 3_000_000 };
		await insertEvent(t, companyId, { eventStart: START, product });
		await insertEvent(t, companyId, { eventStart: START, product, published: false });
		const sponsor = await t.run(async (ctx) => {
			const company = await ctx.db.get(companyId);
			if (!company) throw new Error("missing company");
			const { _id, _creationTime, ...fields } = company;
			return await ctx.db.insert("companies", { ...fields, orgNumber: 1, mainSponsor: true });
		});
		await insertEvent(t, sponsor, { eventStart: START, product });
		const { rows } = await admin.query(api.engagement.insight.revenue, { now: NOW });
		expect(
			rows
				.filter((row) => row.code === "H26")
				.map((row) => row.ore)
				.sort(),
		).toEqual([0, 3_000_000]);
	});

	it("splits attendance and registrants by first event and by study program", async () => {
		const { t, admin, eventId } = await createEventWorld();
		await t.run((ctx) => refreshEventStats(ctx, eventId));
		const detail = await admin.query(api.engagement.insight.attendanceDetail, { now: NOW });
		expect(detail.newcomers).toEqual([
			{
				code: "H26",
				firstSeats: 2,
				firstAttended: 1,
				returningSeats: 0,
				returningAttended: 0,
				events: 1,
			},
		]);
		expect(detail.program).toEqual([
			{ label: "Data science", seats: 1, attended: 0, events: 1 },
			{ label: "Informatikk", seats: 1, attended: 1, events: 1 },
		]);
	});

	it("reports satisfaction per product and the want-to-work share per semester", async () => {
		const { t, admin, eventId } = await createEventWorld();
		const campaignId = await t.run((ctx) =>
			ctx.db.insert("feedbackCampaigns", {
				eventId,
				status: "closed",
				opensAt: START,
				closesAt: START + 1,
				generation: 1,
			}),
		);
		await t.run((ctx) =>
			ctx.db.insert("feedbackReports", {
				campaignId,
				eventId,
				eventTitle: "Bedpres",
				eventStart: START,
				companyName: "Testbedrift",
				recipientEmail: "x@example.test",
				status: "approved",
				questions: [
					{
						key: "satisfaction",
						type: "rating",
						label: "q",
						required: true,
						answered: 3,
						buckets: [
							{ value: "5", label: "5", count: 2 },
							{ value: "3", label: "3", count: 1 },
						],
					},
					{
						key: "want_to_work",
						type: "options",
						label: "q",
						required: true,
						answered: 4,
						buckets: [
							{ value: "ja", label: "Ja", count: 3 },
							{ value: "nei", label: "Nei", count: 1 },
						],
					},
				],
				totalResponses: 4,
				buildCursor: null,
				revision: 1,
				retentionAt: NOW,
			}),
		);
		const data = await admin.query(api.engagement.insight.students, { now: NOW });
		expect(data.satisfactionByProduct).toEqual([
			{ code: "H26", product: "Ukjent produkt", ratings: [0, 0, 1, 0, 2] },
		]);
		expect(data.feedback[0]).toMatchObject({ workYes: 3, workAnswers: 4 });
		const companies = await admin.query(api.engagement.insight.companies, { now: NOW });
		expect(companies.companies[0]?.feedback).toEqual([
			{ code: "H26", ratings: [0, 0, 1, 0, 2], yes: 3, answers: 4 },
		]);
	});

	it("counts semester plan applications against open dates and invoiced revenue from the invoice start", async () => {
		const { t, admin } = await createEventWorld();
		const semesterId = await insertSemester(t);
		await insertApplication(t, semesterId, { orgNumber: "123456789", status: "applied" });
		await t.run(async (ctx) => {
			await ctx.db.insert("semesterDates", { semesterId, date: "2026-09-01" });
			await ctx.db.insert("semesterDates", {
				semesterId,
				date: "2026-09-02",
				closedLabel: "Eksamen",
			});
		});
		const companies = await admin.query(api.engagement.insight.companies, { now: NOW });
		expect(companies.plan.every((entry) => entry.applications >= 0)).toBe(true);
		const revenue = await admin.query(api.engagement.insight.revenue, { now: NOW });
		expect(revenue.invoiced).toEqual({
			code: "H26",
			sentOre: 0,
			sent: 0,
			pendingOre: 0,
			pending: 0,
		});
	});

	it("sums what companies answer to offers and how long they take, without withdrawn offers", async () => {
		const { t, admin } = await createEventWorld();
		const semesterId = await insertSemester(t);
		const applicationId = await insertApplication(t, semesterId, { orgNumber: "123456789" });
		const productId = await getProductId(t, "regularEvent");
		const sender = await insertUser(t, "sender@example.test");
		await t.run(async (ctx) => {
			await ctx.db.insert("semesterDates", { semesterId, date: "2027-02-09" });
			const offers = [
				{ status: "accepted", days: 2 },
				{ status: "declined", days: 6 },
				{ status: "new_date_requested", days: 4 },
				{ status: "pending", days: null },
				{ status: "superseded", days: null },
			] as const;
			for (const [index, { status, days }] of offers.entries()) {
				await ctx.db.insert("companyApplicationOffers", {
					applicationId,
					date: "2027-02-09",
					productId,
					maxStudents: 40,
					linkToken: `offer-${index}`,
					sentAt: START,
					sentBy: sender._id,
					status,
					...(days === null ? {} : { respondedAt: START + days * DAY_MS }),
				});
			}
		});
		const { plan } = await admin.query(api.engagement.insight.companies, { now: NOW });
		expect(plan.find((entry) => entry.code === "V27")?.offers).toEqual({
			accepted: 1,
			newDate: 1,
			declined: 1,
			pending: 1,
			medianAnswerMs: 4 * DAY_MS,
		});
	});

	it("follows companies from their first purchase, except sponsors and companies with an unpriced past", async () => {
		const { t, companyId, admin } = await setupAdminAndEditor();
		const productId = await getProductId(t, "regularEvent");
		const product = { productId, name: "Bedpres", unitPriceOre: 3_000_000 };
		const copyCompany = (orgNumber: number, fields: { mainSponsor?: boolean } = {}) =>
			t.run(async (ctx) => {
				const company = await ctx.db.get(companyId);
				if (!company) throw new Error("missing company");
				const { _id, _creationTime, ...rest } = company;
				return await ctx.db.insert("companies", { ...rest, orgNumber, ...fields });
			});
		const insertYearlyEvents = async (company: Id<"companies">, first: string, later: string) => {
			for (const eventStart of [parseTime(first), parseTime(later)]) {
				const id = await insertEvent(t, company, { eventStart, product });
				await t.run((ctx) => refreshEventStats(ctx, id));
			}
		};
		const sponsor = await copyCompany(1, { mainSponsor: true });
		const older = await copyCompany(2);
		await insertEvent(t, older, { eventStart: parseTime("2023-03-10T16:00:00Z") });
		for (const company of [companyId, sponsor, older]) {
			await insertYearlyEvents(company, "2025-03-10T16:00:00Z", "2026-03-10T16:00:00Z");
		}
		const { companies } = await admin.query(api.engagement.insight.companies, { now: NOW });
		const first = new Map(companies.map((row) => [row.companyId, row.firstPurchase]));
		expect(first.get(companyId)).toEqual({ code: "V25", product: "Bedpres", returned: true });
		expect(first.get(sponsor)).toBeNull();
		expect(first.get(older)).toBeNull();
	});

	it("values confirmed applications and pending offers on free dates", async () => {
		const { t, admin } = await createEventWorld();
		const semesterId = await insertSemester(t);
		await t.run(async (ctx) => {
			for (const date of ["2027-02-02", "2027-02-04", "2027-02-09"]) {
				await ctx.db.insert("semesterDates", { semesterId, date });
			}
			await ctx.db.insert("semesterDates", {
				semesterId,
				date: "2027-02-11",
				closedLabel: "Stengt",
			});
		});
		const productId = await getProductId(t, "regularEvent");
		const price = await t.run(async (ctx) => (await ctx.db.get(productId))?.unitPriceOre ?? 0);
		await insertApplication(t, semesterId, {
			orgNumber: "123456789",
			status: "confirmed",
			assignedDate: "2027-02-09",
		});
		const offered = await insertApplication(t, semesterId, {
			orgNumber: "999999999",
			status: "offer_sent",
		});
		const competing = await insertApplication(t, semesterId, {
			orgNumber: "888888888",
			status: "offer_sent",
		});
		const sender = (await insertUser(t, "sender@example.test"))._id;
		await t.run(async (ctx) => {
			const base = { productId, maxStudents: 40, linkToken: "t", sentAt: NOW, sentBy: sender };
			await ctx.db.insert("companyApplicationOffers", {
				...base,
				applicationId: offered,
				date: "2027-02-02",
				status: "pending",
			});
			await ctx.db.insert("companyApplicationOffers", {
				...base,
				applicationId: competing,
				date: "2027-02-02",
				status: "pending",
			});
			await ctx.db.insert("companyApplicationOffers", {
				...base,
				applicationId: competing,
				date: "2027-02-09",
				status: "pending",
			});
			await ctx.db.insert("companyApplicationOffers", {
				...base,
				applicationId: competing,
				date: "2027-02-11",
				status: "pending",
			});
		});
		const { budget } = await admin.query(api.engagement.insight.revenue, { now: NOW });
		expect(budget).toMatchObject({
			confirmedEvents: 1,
			confirmedOre: price,
			offers: 2,
			offerLowOre: price,
			offerHighOre: price,
			competingDates: ["2027-02-02"],
		});
	});
});

describe("insight booked revenue", () => {
	it("names the type of every sold listing and leaves it out for events", async () => {
		const { t, companyId, admin } = await createEventWorld();
		const productId = await getProductId(t, "jobListing");
		const eventProductId = await getProductId(t, "regularEvent");
		await insertEvent(t, companyId, {
			eventStart: START,
			product: { productId: eventProductId, name: "Bedpres", unitPriceOre: 1_000_000 },
		});
		await t.run(async (ctx) => {
			for (const type of ["Fulltid", "Internship"]) {
				await ctx.db.insert("jobListings", {
					title: type,
					teaser: type,
					description: type,
					applicationUrl: "",
					contactIds: [],
					type,
					company: companyId,
					published: true,
					publishedAt: START,
					deadline: NOW,
					product: { productId, name: "Stillingsannonse" },
				});
			}
		});
		const { rows } = await admin.query(api.engagement.insight.revenue, { now: NOW });
		const collectListingTypes = (kind: string) =>
			rows.filter((row) => row.kind === kind).map((row) => row.listingType);
		expect(collectListingTypes("listing").sort()).toEqual(["Fulltid", "Internship"]);
		expect(collectListingTypes("event")).toEqual([null]);
	});

	async function createSpringPlan() {
		const { t, companyId, admin } = await createEventWorld();
		const semesterId = await insertSemester(t);
		const productId = await getProductId(t, "regularEvent");
		const price = await t.run(async (ctx) => (await ctx.db.get(productId))?.unitPriceOre ?? 0);
		const product = { productId, name: "Bedpres", unitPriceOre: 1_000_000 };
		const insertBooked = async (eventStart: string, published: boolean) => {
			const eventId = await insertEvent(t, companyId, {
				eventStart: parseTime(eventStart),
				published,
				product,
			});
			await insertApplication(t, semesterId, {
				status: "confirmed",
				assignedDate: eventStart.slice(0, 10),
				eventId,
			});
		};
		await insertBooked("2027-02-02T16:00:00Z", true);
		await insertBooked("2027-03-02T16:00:00Z", false);
		await insertEvent(t, companyId, { eventStart: parseTime("2027-03-09T16:00:00Z"), product });
		await insertApplication(t, semesterId, { status: "confirmed", assignedDate: "2027-03-16" });
		await insertApplication(t, semesterId, { status: "applied" });
		await insertApplication(t, semesterId, { status: "withdrawn" });
		const loadRevenue = (now: string) =>
			admin.query(api.engagement.insight.revenue, { now: parseTime(now) });
		return { loadRevenue, price };
	}

	it("counts each booked event once, whether or not it is published or applied for", async () => {
		const { loadRevenue, price } = await createSpringPlan();
		expect((await loadRevenue("2026-12-26T10:00:00Z")).budget).toMatchObject({
			target: { semester: "vår", year: 2027 },
			applications: 4,
			waiting: 1,
			undecidedCompanies: 1,
			confirmedEvents: 4,
			bookedOre: 3_000_000 + price,
		});
	});

	it.each([
		{ name: "one company twice", orgNumbers: ["1", "1"], undecidedCompanies: 1 },
		{ name: "two companies", orgNumbers: ["1", "2"], undecidedCompanies: 2 },
		{ name: "no applications", orgNumbers: [], undecidedCompanies: 0 },
	])("undecided companies: $name", async ({ orgNumbers, undecidedCompanies }) => {
		const { t, admin } = await createEventWorld();
		const semesterId = await insertSemester(t);
		for (const [index, orgNumber] of orgNumbers.entries())
			await insertApplication(t, semesterId, {
				orgNumber,
				status: index === 0 ? "new_date_requested" : "offer_sent",
			});
		for (const status of ["confirmed", "declined", "rejected", "withdrawn"] as const)
			await insertApplication(t, semesterId, { orgNumber: "3", status });
		const { budget } = await admin.query(api.engagement.insight.revenue, { now: NOW });
		expect(budget).toMatchObject({ undecidedCompanies, confirmedEvents: 1 });
	});

	it("keeps spring as the next semester until it starts", async () => {
		const { loadRevenue, price } = await createSpringPlan();
		const { budget } = await loadRevenue("2027-01-10T10:00:00Z");
		expect(budget.target).toEqual({ semester: "vår", year: 2027 });
		expect(budget.bookedOre).toBe(3_000_000 + price);
	});

	it("moves an event from booked to sold once it is held", async () => {
		const { loadRevenue, price } = await createSpringPlan();
		const { openBudget, rows } = await loadRevenue("2027-02-10T10:00:00Z");
		expect(openBudget).toMatchObject({
			target: { semester: "vår", year: 2027 },
			bookedOre: 2_000_000 + price,
		});
		expect(rows.filter((row) => row.code === "V27").map((row) => row.ore)).toEqual([1_000_000]);
	});
});

describe("insight feedback order", () => {
	it("lists semesters oldest first", async () => {
		const { t, admin, eventId } = await createEventWorld();
		const campaignId = await t.run((ctx) =>
			ctx.db.insert("feedbackCampaigns", {
				eventId,
				status: "closed",
				opensAt: START,
				closesAt: START + 1,
				generation: 1,
			}),
		);
		await t.run(async (ctx) => {
			for (const eventStart of [START, parseTime("2026-03-10T16:00:00Z")]) {
				await ctx.db.insert("feedbackReports", {
					campaignId,
					eventId,
					eventTitle: "Bedpres",
					eventStart,
					companyName: "Testbedrift",
					recipientEmail: "x@example.test",
					status: "approved",
					questions: [],
					totalResponses: 0,
					buildCursor: null,
					revision: 1,
					retentionAt: NOW,
				});
			}
		});
		const data = await admin.query(api.engagement.insight.students, { now: NOW });
		expect(data.feedback.map((entry) => entry.code)).toEqual(["V26", "H26"]);
	});
});

describe("insight sponsors and repeat reach", () => {
	it("values a pending offer to the main sponsor at zero", async () => {
		const { t, admin } = await createEventWorld();
		const semesterId = await insertSemester(t);
		await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: "2027-02-02" }));
		const productId = await getProductId(t, "regularEvent");
		await t.run(async (ctx) => {
			const [company] = await ctx.db.query("companies").take(1);
			if (!company) throw new Error("missing company");
			const { _id, _creationTime, ...fields } = company;
			await ctx.db.insert("companies", { ...fields, orgNumber: 1, mainSponsor: true });
		});
		const applicationId = await insertApplication(t, semesterId, {
			orgNumber: "1",
			status: "offer_sent",
		});
		const sender = (await insertUser(t, "sender@example.test"))._id;
		await t.run((ctx) =>
			ctx.db.insert("companyApplicationOffers", {
				productId,
				maxStudents: 40,
				linkToken: "t",
				sentAt: NOW,
				sentBy: sender,
				applicationId,
				date: "2027-02-02",
				status: "pending",
			}),
		);
		const { budget } = await admin.query(api.engagement.insight.revenue, { now: NOW });
		expect(budget).toMatchObject({ offers: 1, offerLowOre: 0, offerHighOre: 0 });

		await t.run(async (ctx) => {
			const sponsor = await ctx.db
				.query("companies")
				.withIndex("by_orgNumber", (q) => q.eq("orgNumber", 1))
				.unique();
			if (!sponsor) throw new Error("missing sponsor");
			await ctx.db.patch(sponsor._id, {
				mainSponsor: false,
				sponsorPeriods: [{ from: 0, until: NOW }],
			});
		});
		const ended = await admin.query(api.engagement.insight.revenue, { now: NOW });
		expect(ended.budget.offerLowOre).toBeGreaterThan(0);
	});

	it("counts a student once per company across its events", async () => {
		const { t, companyId, admin, ada } = await createEventWorld();
		const second = await insertEvent(t, companyId, {
			registrationOpens: OPENS,
			eventStart: START + 7 * DAY_MS,
			participationLimit: 2,
		});
		await t.run(async (ctx) => {
			await ctx.db.insert("registrations", {
				eventId: second,
				userId: ada._id,
				status: "registered",
				registrationTime: OPENS + 1000,
				attendanceStatus: "confirmed",
			});
			await refreshEventStats(ctx, second);
		});
		const { companies } = await admin.query(api.engagement.insight.companies, { now: NOW });
		expect(companies.find((company) => company.companyId === companyId)?.reach).toEqual([
			["Informatikk", 1],
			["Data science", 1],
		]);
	});
});

describe("insight reads stored facts", () => {
	it("reports the stored seat counts without rebuilding them from registrations", async () => {
		const { t, companyId, admin } = await setupAdminAndEditor();
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: OPENS,
			eventStart: START,
			participationLimit: 10,
		});
		await t.run((ctx) =>
			ctx.db.insert("eventStats", {
				eventId,
				eventStart: START,
				participationLimit: 10,
				changedAt: START - 1,
				registered: 7,
				waitlist: 2,
				pending: 0,
				attendanceRecorded: false,
				showedUp: 0,
				noShows: 0,
				filledAt: null,
				lateUnregistrations: 0,
				registrants: [],
			}),
		);
		const rows = await admin.query(api.engagement.insight.events, { now: NOW });
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ registered: 7, waitlist: 2 });
		const students = await admin.query(api.engagement.insight.students, { now: NOW });
		expect(students.participation).toEqual([
			{ code: "H26", students: 0, repeaters: 0, events: 1, first: 0 },
		]);
	});

	it("leaves no-show identities out until the stored row names the students who missed", async () => {
		const { t, companyId, admin } = await setupAdminAndEditor();
		const ada = await insertUser(t, "ada@example.test");
		const bo = await insertUser(t, "bo@example.test");
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: OPENS,
			eventStart: START,
			participationLimit: 2,
		});
		await t.run((ctx) =>
			ctx.db.insert("eventStats", {
				eventId,
				eventStart: START,
				participationLimit: 2,
				changedAt: START - 1,
				registered: 2,
				waitlist: 0,
				pending: 0,
				attendanceRecorded: true,
				showedUp: 1,
				noShows: 1,
				filledAt: null,
				lateUnregistrations: 0,
				registrants: [ada._id, bo._id],
			}),
		);
		const [rows, detail] = await Promise.all([
			admin.query(api.engagement.insight.events, { now: NOW }),
			admin.query(api.engagement.insight.attendanceDetail, { now: NOW }),
		]);
		expect(rows[0]).toMatchObject({ showedUp: 1, fullyRecorded: true });
		expect(detail.repeat).toEqual([]);
		expect(detail.kull).toEqual([]);
	});

	it("leaves out held events that have no stored numbers yet", async () => {
		const { t, companyId, admin } = await setupAdminAndEditor();
		await insertEvent(t, companyId, { registrationOpens: OPENS, eventStart: START });
		expect(await admin.query(api.engagement.insight.events, { now: NOW })).toEqual([]);
		const detail = await admin.query(api.engagement.insight.attendanceDetail, { now: NOW });
		expect(detail.repeat).toEqual([]);
	});
});

describe("insight facts reach stored numbers without a manual backfill", () => {
	it("fills the facts of rows that predate them during the regular sweep", async () => {
		const { t, companyId } = await setupAdminAndEditor();
		const user = await insertUser(t, "ada@example.test");
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: OPENS,
			eventStart: START,
			participationLimit: 5,
		});
		await t.run((ctx) =>
			ctx.db.insert("registrations", {
				eventId,
				userId: user._id,
				status: "registered",
				registrationTime: OPENS + 1000,
				attendanceStatus: "no_show",
			}),
		);
		await t.run((ctx) => refreshEventStats(ctx, eventId));
		await t.run(async (ctx) => {
			const row = await ctx.db.query("eventStats").first();
			const {
				_id,
				_creationTime,
				lateArrivals: _late,
				noShowUsers: _users,
				...numbers
			} = row as NonNullable<typeof row>;
			await ctx.db.replace(_id, numbers);
		});
		await t.mutation(internal.engagement.statsSweep.sweepStats, {});
		const row = await t.run((ctx) => ctx.db.query("eventStats").first());
		expect(row?.lateArrivals).toBe(0);
		expect(row?.noShowUsers).toEqual([user._id]);
	});
});

describe("insight access", () => {
	const queries = [
		(client: ReturnType<typeof asUser>) =>
			client.query(api.engagement.insight.events, { now: NOW }),
		(client: ReturnType<typeof asUser>) =>
			client.query(api.engagement.insight.attendanceDetail, { now: NOW }),
		(client: ReturnType<typeof asUser>) =>
			client.query(api.engagement.insight.students, { now: NOW }),
		(client: ReturnType<typeof asUser>) =>
			client.query(api.engagement.insight.companies, { now: NOW }),
		(client: ReturnType<typeof asUser>) =>
			client.query(api.engagement.insight.revenue, { now: NOW }),
	];

	it("refuses visitors who are not signed in", async () => {
		const { t } = await setup();
		for (const call of queries) await expect(call(t as never)).rejects.toThrow();
	});

	it("refuses signed-in users without an internal role", async () => {
		const { t } = await setup();
		const student = await insertUser(t, "student@example.test");
		for (const call of queries) await expect(call(asUser(t, student))).rejects.toThrow();
	});

	it("lets internal members read every tab", async () => {
		const { t } = await setup();
		const internal = await insertMember(t, "internal", "internal@example.test");
		for (const call of queries) await expect(call(asUser(t, internal))).resolves.toBeDefined();
	});
});

describe("insight query round trips", () => {
	const queries = {
		events: insight.events,
		attendanceDetail: insight.attendanceDetail,
		students: insight.students,
		companies: insight.companies,
		revenue: insight.revenue,
	};
	type Handler = (ctx: unknown, args: { now: number }) => Promise<unknown>;

	async function measureRoundTrips(companyCount: number) {
		const { t, companyId, admin } = await createEventWorld();
		const productId = await getProductId(t, "regularEvent");
		const product = { productId, name: "Bedpres", unitPriceOre: 3_000_000 };
		const companyIds = await t.run(async (ctx) => {
			const template = await ctx.db.get(companyId);
			if (!template) throw new Error("missing company");
			const { _id, _creationTime, ...fields } = template;
			return await Promise.all(
				Array.from({ length: companyCount }, (_, index) =>
					ctx.db.insert("companies", {
						...fields,
						name: `Bedrift ${index}`,
						orgNumber: 500_000 + index,
					}),
				),
			);
		});
		const eventIds: Id<"events">[] = [];
		for (const [index, hostingCompany] of companyIds.entries()) {
			eventIds.push(
				await insertEvent(t, hostingCompany, {
					eventStart: START + index * DAY_MS,
					registrationOpens: OPENS,
					product,
				}),
			);
		}
		await t.run(async (ctx) => {
			for (const eventId of eventIds) await refreshEventStats(ctx, eventId);
		});
		const waves: Record<string, number> = {};
		for (const [name, query] of Object.entries(queries)) {
			waves[name] = await admin.run(async (ctx) => {
				const probe = countRoundTrips(ctx);
				await (query as unknown as { _handler: Handler })._handler(probe.ctx, { now: NOW });
				return probe.waves();
			});
		}
		return waves;
	}

	it("keeps the number of sequential database round trips independent of how many companies there are", async () => {
		const few = await measureRoundTrips(6);
		const many = await measureRoundTrips(24);
		expect(many).toEqual(few);
		for (const count of Object.values(many)) expect(count).toBeLessThanOrEqual(8);
	});
});
