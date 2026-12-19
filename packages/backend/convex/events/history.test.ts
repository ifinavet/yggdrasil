import { describe, expect, it } from "vitest";
import {
	asUser,
	getProductId,
	grantRole,
	insertApplication,
	insertEvent,
	insertFoodItem,
	insertInternal,
	insertSemester,
	insertUser,
	refusalMessageFrom,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const EVENT_START = Date.parse("2027-02-09T15:15:00Z");
const REGISTRATION_OPENS = EVENT_START - 7 * 86_400_000;

async function fixture() {
	const { t, companyId } = await setup();
	const editor = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, editor._id, "editor");
	await insertInternal(t, editor._id, "Bedriftskontakt");
	const eventId = await insertEvent(t, companyId, {
		eventStart: EVENT_START,
		registrationOpens: REGISTRATION_OPENS,
		participationLimit: 20,
	});
	return { t, companyId, eventId, editor, client: asUser(t, editor) };
}

async function updateEvent(
	f: Awaited<ReturnType<typeof fixture>>,
	changes: { eventStart?: number; registrationOpens?: number; participationLimit?: number },
	client = f.client,
) {
	return client.mutation(api.events.mutations.update, {
		id: f.eventId,
		title: "Testarrangement",
		teaser: "",
		description: "",
		eventStart: EVENT_START,
		registrationOpens: REGISTRATION_OPENS,
		participationLimit: 20,
		location: "Ole-Johan Dahls hus",
		language: "norsk",
		ageRestriction: "",
		externalEvent: false,
		hostingCompany: f.companyId,
		published: true,
		foodItem: await insertFoodItem(f.t),
		organizers: [],
		...changes,
	});
}

async function listChanges(t: TestBackend, eventId: Id<"events">) {
	const rows = await t.run((ctx) =>
		ctx.db
			.query("eventFieldChanges")
			.withIndex("by_eventId_and_field_and_changedAt", (q) => q.eq("eventId", eventId))
			.collect(),
	);
	return rows.map(({ field, before, after, changedBy }) => ({ field, before, after, changedBy }));
}

describe("event change history from the event editor", () => {
	it("records each changed field with old value, new value and who", async () => {
		const f = await fixture();

		await updateEvent(f, {
			participationLimit: 30,
			eventStart: EVENT_START + 3_600_000,
			registrationOpens: REGISTRATION_OPENS - 3_600_000,
		});

		expect(await listChanges(f.t, f.eventId)).toEqual([
			{
				field: "eventStart",
				before: EVENT_START,
				after: EVENT_START + 3_600_000,
				changedBy: f.editor._id,
			},
			{
				field: "participationLimit",
				before: 20,
				after: 30,
				changedBy: f.editor._id,
			},
			{
				field: "registrationOpens",
				before: REGISTRATION_OPENS,
				after: REGISTRATION_OPENS - 3_600_000,
				changedBy: f.editor._id,
			},
		]);
	});

	it("records nothing when the values are unchanged", async () => {
		const f = await fixture();

		await updateEvent(f, {});

		expect(await listChanges(f.t, f.eventId)).toEqual([]);
	});

	it("records nothing for an edit by someone who may not edit events", async () => {
		const f = await fixture();
		const outsider = await insertUser(f.t, "outsider@uio.no");

		await refusalMessageFrom(updateEvent(f, { participationLimit: 5 }, asUser(f.t, outsider)));

		expect(await listChanges(f.t, f.eventId)).toEqual([]);
		expect((await f.t.run((ctx) => ctx.db.get(f.eventId)))?.participationLimit).toBe(20);
	});

	it("does not record creating an event", async () => {
		const f = await fixture();
		await f.client.mutation(api.events.mutations.create, {
			title: "Nytt",
			teaser: "",
			description: "",
			eventStart: EVENT_START,
			registrationOpens: REGISTRATION_OPENS,
			participationLimit: 12,
			location: "Ole-Johan Dahls hus",
			language: "norsk",
			ageRestriction: "",
			externalEvent: false,
			hostingCompany: f.companyId,
			published: false,
			foodItem: await insertFoodItem(f.t),
			organizers: [],
		});

		expect(await f.t.run((ctx) => ctx.db.query("eventFieldChanges").collect())).toEqual([]);
	});
});

describe("event change history from the semester plan", () => {
	it("records the start moved with the application and leaves an unaffected opening alone", async () => {
		const f = await fixture();
		const semesterId = await insertSemester(f.t, { status: "open" });
		await f.t.run(async (ctx) => {
			for (const date of ["2027-02-09", "2027-02-16"]) {
				await ctx.db.insert("semesterDates", { semesterId, date });
			}
		});
		await getProductId(f.t, "regularEvent");
		const applicationId = await insertApplication(f.t, semesterId, {
			status: "confirmed",
			assignedDate: "2027-02-09",
			eventId: f.eventId,
		});

		await f.client.mutation(api.semesterPlanning.applications.mutations.assignDate, {
			applicationId,
			date: "2027-02-16",
		});

		expect(await listChanges(f.t, f.eventId)).toEqual([
			{
				field: "eventStart",
				before: EVENT_START,
				after: Date.parse("2027-02-16T15:15:00Z"),
				changedBy: f.editor._id,
			},
		]);
	});
});

describe("events.history.participationLimitAt", () => {
	async function insertLimitChange(
		f: Awaited<ReturnType<typeof fixture>>,
		before: number,
		after: number,
		changedAt: number,
	) {
		await f.t.run((ctx) =>
			ctx.db.insert("eventFieldChanges", {
				eventId: f.eventId,
				field: "participationLimit",
				before,
				after,
				changedAt,
			}),
		);
	}

	it("returns the limit in force at the given time", async () => {
		const f = await fixture();
		await insertLimitChange(f, 10, 15, 1_000);
		await insertLimitChange(f, 15, 20, 2_000);
		const limitAt = (at: number) =>
			f.t.query(internal.events.history.participationLimitAt, { eventId: f.eventId, at });

		expect(await limitAt(500)).toBe(10);
		expect(await limitAt(1_000)).toBe(15);
		expect(await limitAt(1_999)).toBe(15);
		expect(await limitAt(2_000)).toBe(20);
		expect(await limitAt(9_999)).toBe(20);
	});

	it("ignores changes to other fields and events", async () => {
		const f = await fixture();
		const otherId = await insertEvent(f.t, f.companyId, { participationLimit: 99 });
		await f.t.run(async (ctx) => {
			await ctx.db.insert("eventFieldChanges", {
				eventId: f.eventId,
				field: "eventStart",
				before: 1,
				after: 2,
				changedAt: 1_000,
			});
			await ctx.db.insert("eventFieldChanges", {
				eventId: otherId,
				field: "participationLimit",
				before: 5,
				after: 99,
				changedAt: 1_000,
			});
		});

		expect(
			await f.t.query(internal.events.history.participationLimitAt, { eventId: f.eventId, at: 0 }),
		).toBe(20);
	});

	it("returns null for a missing event", async () => {
		const f = await fixture();
		await f.t.run((ctx) => ctx.db.delete(f.eventId));

		expect(
			await f.t.query(internal.events.history.participationLimitAt, { eventId: f.eventId, at: 0 }),
		).toBeNull();
	});
});
