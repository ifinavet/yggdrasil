import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";

const { create, update } = api.events.mutations;
const { linkEvents } = api.semesterPlanning.semesters.backfill;
const FEBRUARY = Date.parse("2027-02-09T15:15:00Z");
const SEPTEMBER = Date.parse("2027-09-07T14:15:00Z");

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.parse("2026-12-27T12:00:00Z"));
});

afterEach(() => {
	vi.useRealTimers();
});

async function fixture() {
	const { t, companyId } = await setup();
	const editor = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, editor._id, "editor");
	await insertInternal(t, editor._id, "Bedriftskontakt");
	const foodItem = await insertFoodItem(t);
	const fields = (eventStart: number) => ({
		title: "Testarrangement",
		teaser: "",
		description: "",
		eventStart,
		registrationOpens: eventStart,
		participationLimit: 20,
		location: "Ole-Johan Dahls hus",
		language: "norsk",
		ageRestriction: "",
		externalEvent: false,
		hostingCompany: companyId,
		published: false,
		foodItem,
		organizers: [],
	});
	const semesterOf = (event: Doc<"events"> | null) =>
		t.run(async (ctx) => (event?.semesterId ? await ctx.db.get(event.semesterId) : null));
	const eventById = (id: Id<"events">) => t.run((ctx) => ctx.db.get(id));
	return { t, companyId, editor, client: asUser(t, editor), fields, semesterOf, eventById };
}

describe("semester of a new event", () => {
	it("uses the semester that exists", async () => {
		const { t, client, fields } = await fixture();
		const semesterId = await insertSemester(t);

		await client.mutation(create, fields(FEBRUARY));

		expect(await t.run((ctx) => ctx.db.query("events").collect())).toMatchObject([{ semesterId }]);
		expect(await t.run((ctx) => ctx.db.query("semesters").collect())).toHaveLength(1);
	});

	it.each([
		["2027-07-31T21:30:00Z", { year: 2027, term: "spring", status: "draft" }],
		["2027-07-31T22:30:00Z", { year: 2027, term: "autumn", status: "draft" }],
		["2026-12-31T22:30:00Z", { year: 2026, term: "autumn", status: "closed" }],
		["2026-12-31T23:30:00Z", { year: 2027, term: "spring", status: "draft" }],
	])("creates the semester for %s", async (eventStart, semester) => {
		const { t, client, fields, semesterOf } = await fixture();

		await client.mutation(create, fields(Date.parse(eventStart)));

		const event = await t.run((ctx) => ctx.db.query("events").first());
		expect(await semesterOf(event)).toMatchObject(semester);
	});

	it("takes the semester of the application", async () => {
		const { t, client } = await fixture();
		const semesterId = await insertSemester(t, { defaultEventStartTime: "16:15" });
		await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2027-02-09",
			productId: await getProductId(t, "regularEvent"),
			orgNumber: String((await t.run((ctx) => ctx.db.query("companies").first()))?.orgNumber),
		});

		await client.mutation(api.semesterPlanning.semesters.mutations.finalizePlan, { semesterId });

		expect(await t.run((ctx) => ctx.db.query("events").collect())).toMatchObject([{ semesterId }]);
	});
});

describe("semester of a moved event", () => {
	it("follows to another semester together with its place in the plan", async () => {
		const { t, companyId, client, editor, fields, eventById } = await fixture();
		const springId = await insertSemester(t);
		const autumnId = await insertSemester(t, { term: "autumn", status: "draft" });
		const eventId = await insertEvent(t, companyId, { eventStart: FEBRUARY });
		await t.run((ctx) =>
			ctx.db.insert("semesterPlanEvents", { semesterId: springId, eventId, addedBy: editor._id }),
		);

		await client.mutation(update, { id: eventId, ...fields(SEPTEMBER) });

		expect(await eventById(eventId)).toMatchObject({ semesterId: autumnId });
		expect(await t.run((ctx) => ctx.db.query("semesterPlanEvents").collect())).toMatchObject([
			{ semesterId: autumnId },
		]);
	});

	it("keeps the stored semester when the event moves within a term", async () => {
		const { t, companyId, client, fields, eventById } = await fixture();
		await insertSemester(t);
		const semesterId = await insertSemester(t, { term: "autumn", status: "draft" });
		const eventId = await insertEvent(t, companyId, { eventStart: FEBRUARY, semesterId });

		await client.mutation(update, { id: eventId, ...fields(FEBRUARY + 86_400_000) });

		expect(await eventById(eventId)).toMatchObject({ semesterId });
	});
});

describe("linkEvents", () => {
	it("links the events that lack a semester, once, and keeps the links that exist", async () => {
		const { t, companyId, semesterOf, eventById } = await fixture();
		const superAdmin = await insertUser(t, "ola@ifinavet.no");
		await grantRole(t, superAdmin._id, "super-admin");
		const client = asUser(t, superAdmin);
		const autumnId = await insertSemester(t, { term: "autumn", status: "draft" });
		const linked = await insertEvent(t, companyId, { eventStart: FEBRUARY, semesterId: autumnId });
		const past = await insertEvent(t, companyId, {
			eventStart: Date.parse("2024-03-05T15:15:00Z"),
		});
		const samePast = await insertEvent(t, companyId, {
			eventStart: Date.parse("2024-04-09T15:15:00Z"),
		});

		expect(await client.mutation(linkEvents, {})).toEqual({ linked: 2 });
		expect(await client.mutation(linkEvents, {})).toEqual({ linked: 0 });

		expect(await eventById(linked)).toMatchObject({ semesterId: autumnId });
		expect(await semesterOf(await eventById(past))).toMatchObject({
			year: 2024,
			term: "spring",
			status: "closed",
		});
		expect((await eventById(samePast))?.semesterId).toBe((await eventById(past))?.semesterId);
	});

	it.each(["admin", "internal"] as const)("refuses an %s", async (role) => {
		const { t } = await fixture();
		const user = await insertUser(t, "ola@ifinavet.no");
		await grantRole(t, user._id, role);

		await expect(asUser(t, user).mutation(linkEvents, {})).rejects.toThrow("Unauthorized");
		await expect(t.mutation(linkEvents, {})).rejects.toThrow();
	});
});
