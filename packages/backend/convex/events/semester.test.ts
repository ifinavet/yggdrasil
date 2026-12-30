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
const FEBRUARY = Date.parse("2027-02-09T15:15:00Z");
const SEPTEMBER = Date.parse("2027-09-07T14:15:00Z");

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.parse("2026-12-27T12:00:00Z"));
});

afterEach(() => {
	vi.useRealTimers();
});

async function createSemesterScenario() {
	const { t, companyId } = await setup();
	const editor = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, editor._id, "editor");
	await insertInternal(t, editor._id, "Bedriftskontakt");
	const foodItem = await insertFoodItem(t);
	const buildEventFields = (eventStart: number) => ({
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
	const getEventSemester = (event: Doc<"events"> | null) =>
		t.run(async (ctx) => (event?.semesterId ? await ctx.db.get(event.semesterId) : null));
	const loadEventById = (id: Id<"events">) => t.run((ctx) => ctx.db.get(id));
	return {
		t,
		companyId,
		editor,
		client: asUser(t, editor),
		buildEventFields,
		getEventSemester,
		loadEventById,
	};
}

describe("semester of a new event", () => {
	it("uses the semester that exists", async () => {
		const { t, client, buildEventFields } = await createSemesterScenario();
		const semesterId = await insertSemester(t);

		await client.mutation(create, buildEventFields(FEBRUARY));

		expect(await t.run((ctx) => ctx.db.query("events").collect())).toMatchObject([{ semesterId }]);
		expect(await t.run((ctx) => ctx.db.query("semesters").collect())).toHaveLength(1);
	});

	it.each([
		["2027-07-31T21:30:00Z", { year: 2027, term: "spring", status: "draft" }],
		["2027-07-31T22:30:00Z", { year: 2027, term: "autumn", status: "draft" }],
		["2026-12-31T22:30:00Z", { year: 2026, term: "autumn", status: "closed" }],
		["2026-12-31T23:30:00Z", { year: 2027, term: "spring", status: "draft" }],
	])("creates the semester for %s", async (eventStart, semester) => {
		const { t, client, buildEventFields, getEventSemester } = await createSemesterScenario();

		await client.mutation(create, buildEventFields(Date.parse(eventStart)));

		const event = await t.run((ctx) => ctx.db.query("events").first());
		expect(await getEventSemester(event)).toMatchObject(semester);
	});

	it("takes the semester of the application", async () => {
		const { t, client } = await createSemesterScenario();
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
		const { t, companyId, client, editor, buildEventFields, loadEventById } =
			await createSemesterScenario();
		const springId = await insertSemester(t);
		const autumnId = await insertSemester(t, { term: "autumn", status: "draft" });
		const eventId = await insertEvent(t, companyId, { eventStart: FEBRUARY });
		await t.run((ctx) =>
			ctx.db.insert("semesterPlanEvents", { semesterId: springId, eventId, addedBy: editor._id }),
		);

		await client.mutation(update, { id: eventId, ...buildEventFields(SEPTEMBER) });

		expect(await loadEventById(eventId)).toMatchObject({ semesterId: autumnId });
		expect(await t.run((ctx) => ctx.db.query("semesterPlanEvents").collect())).toMatchObject([
			{ semesterId: autumnId },
		]);
	});

	it("keeps the stored semester when the event moves within a term", async () => {
		const { t, companyId, client, buildEventFields, loadEventById } =
			await createSemesterScenario();
		await insertSemester(t);
		const semesterId = await insertSemester(t, { term: "autumn", status: "draft" });
		const eventId = await insertEvent(t, companyId, { eventStart: FEBRUARY, semesterId });

		await client.mutation(update, { id: eventId, ...buildEventFields(FEBRUARY + 86_400_000) });

		expect(await loadEventById(eventId)).toMatchObject({ semesterId });
	});
});
