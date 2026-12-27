import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	grantRole,
	insertApplication,
	insertEvent,
	insertInternal,
	insertOrganizer,
	insertSemester,
	insertUser,
	refusalMessageFrom,
	runLive,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const mutations = api.semesterPlanning.planEvents.mutations;
const queries = api.semesterPlanning.planEvents.queries;

const AUTUMN = {
	year: 2026,
	term: "autumn",
	firstDate: "2026-08-18",
	lastDate: "2026-11-26",
	applicationDeadline: "2026-06-01",
	status: "draft",
} as const;

async function planSetup() {
	const { t, companyId } = await setup();
	const editorUser = await insertUser(t, "kari@ifinavet.no", {
		firstName: "Kari",
		lastName: "Nordmann",
	});
	await grantRole(t, editorUser._id, "editor");
	await insertInternal(t, editorUser._id, "Bedriftskontakt");
	const member = await insertUser(t, "ola@ifinavet.no", { firstName: "Ola", lastName: "Hansen" });
	await grantRole(t, member._id, "internal");
	const semesterId = await insertSemester(t, AUTUMN);
	return { t, companyId, semesterId, editorUser, editor: asUser(t, editorUser), member };
}

async function fetchPlanEvents(t: TestBackend, semesterId: Id<"semesters">) {
	return runLive(t, (ctx) =>
		ctx.db
			.query("semesterPlanEvents")
			.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId))
			.collect(),
	);
}

const TUESDAY_START = Date.parse("2026-09-29T14:15:00Z");
const WEDNESDAY_START = Date.parse("2026-09-30T14:15:00Z");

describe("addEvent", () => {
	it("puts an event in the plan on the Oslo day it starts", async () => {
		const { t, companyId, semesterId, editor, editorUser, member } = await planSetup();
		const eventId = await insertEvent(t, companyId, {
			title: "Bedpres med Testbedrift",
			eventStart: TUESDAY_START,
			published: false,
		});
		await insertOrganizer(t, eventId, member._id);

		await editor.mutation(mutations.addEvent, { semesterId, eventId });

		expect(await fetchPlanEvents(t, semesterId)).toMatchObject([
			{ eventId, addedBy: editorUser._id },
		]);
		const [row] = await asUser(t, member).query(queries.listForSemester, { semesterId });
		expect(row).toMatchObject({
			eventId,
			date: "2026-09-29",
			title: "Bedpres med Testbedrift",
			companyName: "Testbedrift",
			published: false,
			participationLimit: 10,
			responsibleUserId: member._id,
			responsibleName: "Ola Hansen",
			helpers: [],
		});
	});

	it("allows a date an application or another event already holds; the plan shows both", async () => {
		const { t, companyId, semesterId, editor } = await planSetup();
		await insertApplication(t, semesterId, { status: "confirmed", assignedDate: "2026-09-29" });
		const first = await insertEvent(t, companyId, { eventStart: TUESDAY_START });
		const second = await insertEvent(t, companyId, { eventStart: TUESDAY_START + 3_600_000 });

		await editor.mutation(mutations.addEvent, { semesterId, eventId: first });
		await editor.mutation(mutations.addEvent, { semesterId, eventId: second });

		expect(await fetchPlanEvents(t, semesterId)).toHaveLength(2);
	});

	it("follows the stored semester, whatever the date says", async () => {
		const { t, companyId, semesterId, editor } = await planSetup();
		const springId = await insertSemester(t);
		const lateStart = await insertEvent(t, companyId, {
			eventStart: Date.parse("2027-01-05T15:15:00Z"),
			semesterId,
		});
		const elsewhere = await insertEvent(t, companyId, {
			eventStart: TUESDAY_START,
			semesterId: springId,
		});
		const unlinked = await insertEvent(t, companyId, {
			eventStart: TUESDAY_START,
			semesterId: undefined,
		});

		expect(await editor.query(queries.candidates, { semesterId })).toMatchObject([
			{ _id: lateStart },
		]);
		await editor.mutation(mutations.addEvent, { semesterId, eventId: lateStart });
		for (const eventId of [elsewhere, unlinked]) {
			expect(
				await refusalMessageFrom(editor.mutation(mutations.addEvent, { semesterId, eventId })),
			).toBe("Arrangementet hører til et annet semester.");
		}
	});

	it("refuses an event that is already in a plan, by hand or through an application", async () => {
		const { t, companyId, semesterId, editor } = await planSetup();
		const byHand = await insertEvent(t, companyId, { eventStart: TUESDAY_START });
		await editor.mutation(mutations.addEvent, { semesterId, eventId: byHand });
		expect(
			await refusalMessageFrom(
				editor.mutation(mutations.addEvent, { semesterId, eventId: byHand }),
			),
		).toBe("Arrangementet er allerede i en semesterplan.");

		const fromApplication = await insertEvent(t, companyId, { eventStart: WEDNESDAY_START });
		await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2026-09-30",
			eventId: fromApplication,
		});
		expect(
			await refusalMessageFrom(
				editor.mutation(mutations.addEvent, { semesterId, eventId: fromApplication }),
			),
		).toBe("Arrangementet er allerede i en semesterplan.");
	});

	it("refuses a closed semester", async () => {
		const { t, companyId, editor } = await planSetup();
		const eventId = await insertEvent(t, companyId, { eventStart: TUESDAY_START });

		const closed = await insertSemester(t, { ...AUTUMN, status: "closed" });
		expect(
			await refusalMessageFrom(
				editor.mutation(mutations.addEvent, { semesterId: closed, eventId }),
			),
		).toBe("Semesteret er stengt og kan ikke endres.");
	});

	it("requires an editor", async () => {
		const { t, companyId, semesterId, member } = await planSetup();
		const eventId = await insertEvent(t, companyId, { eventStart: TUESDAY_START });

		expect(
			await refusalMessageFrom(
				asUser(t, member).mutation(mutations.addEvent, { semesterId, eventId }),
			),
		).toContain("Unauthorized");
	});
});

describe("removeEvent", () => {
	it("takes the event out of the plan and keeps the event", async () => {
		const { t, companyId, semesterId, editor } = await planSetup();
		const eventId = await insertEvent(t, companyId, { eventStart: TUESDAY_START });
		await editor.mutation(mutations.addEvent, { semesterId, eventId });
		const [planEvent] = await fetchPlanEvents(t, semesterId);

		await editor.mutation(mutations.removeEvent, {
			planEventId: planEvent?._id as Id<"semesterPlanEvents">,
		});

		expect(await fetchPlanEvents(t, semesterId)).toEqual([]);
		expect(await t.run((ctx) => ctx.db.get(eventId))).not.toBeNull();
	});

	it("refuses a row that is gone, and a closed semester", async () => {
		const { t, companyId, semesterId, editor } = await planSetup();
		const eventId = await insertEvent(t, companyId, { eventStart: TUESDAY_START });
		await editor.mutation(mutations.addEvent, { semesterId, eventId });
		const [planEvent] = await fetchPlanEvents(t, semesterId);
		const planEventId = planEvent?._id as Id<"semesterPlanEvents">;

		await editor.mutation(mutations.removeEvent, { planEventId });
		expect(await refusalMessageFrom(editor.mutation(mutations.removeEvent, { planEventId }))).toBe(
			"Arrangementet er ikke i planen.",
		);

		await editor.mutation(mutations.addEvent, { semesterId, eventId });
		const [again] = await fetchPlanEvents(t, semesterId);
		await t.run((ctx) => ctx.db.patch(semesterId, { status: "closed" }));
		expect(
			await refusalMessageFrom(
				editor.mutation(mutations.removeEvent, {
					planEventId: again?._id as Id<"semesterPlanEvents">,
				}),
			),
		).toBe("Semesteret er stengt og kan ikke endres.");
	});
});

describe("importFromCalendar", () => {
	it("links every event of the semester that is not in a plan yet, on any weekday, published or not", async () => {
		const { t, companyId, semesterId, editor } = await planSetup();
		const tuesday = await insertEvent(t, companyId, { eventStart: TUESDAY_START });
		const wednesday = await insertEvent(t, companyId, {
			eventStart: WEDNESDAY_START,
			published: false,
		});
		const linked = await insertEvent(t, companyId, {
			eventStart: Date.parse("2026-10-06T14:15:00Z"),
		});
		await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2026-10-06",
			eventId: linked,
		});
		await insertSemester(t);
		await insertEvent(t, companyId, { eventStart: Date.parse("2027-02-09T15:15:00Z") });

		const result = await editor.mutation(mutations.importFromCalendar, { semesterId });

		expect(result).toEqual({ added: 2, skipped: 1 });
		expect((await fetchPlanEvents(t, semesterId)).map((row) => row.eventId).sort()).toEqual(
			[tuesday, wednesday].sort(),
		);
	});

	it("is idempotent", async () => {
		const { t, companyId, semesterId, editor } = await planSetup();
		await insertEvent(t, companyId, { eventStart: TUESDAY_START });

		await editor.mutation(mutations.importFromCalendar, { semesterId });
		const second = await editor.mutation(mutations.importFromCalendar, { semesterId });

		expect(second).toEqual({ added: 0, skipped: 1 });
		expect(await fetchPlanEvents(t, semesterId)).toHaveLength(1);
	});

	it("requires an editor", async () => {
		const { t, semesterId, member } = await planSetup();

		expect(
			await refusalMessageFrom(
				asUser(t, member).mutation(mutations.importFromCalendar, { semesterId }),
			),
		).toContain("Unauthorized");
	});
});

describe("queries", () => {
	it("candidates lists events of the semester that are in no plan", async () => {
		const { t, companyId, semesterId, editor } = await planSetup();
		const free = await insertEvent(t, companyId, { title: "Ledig", eventStart: WEDNESDAY_START });
		const inPlan = await insertEvent(t, companyId, { eventStart: TUESDAY_START });
		await editor.mutation(mutations.addEvent, { semesterId, eventId: inPlan });
		const fromApplication = await insertEvent(t, companyId, {
			eventStart: Date.parse("2026-10-06T14:15:00Z"),
		});
		await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2026-10-06",
			eventId: fromApplication,
		});
		await insertEvent(t, companyId, { eventStart: Date.parse("2027-02-09T15:15:00Z") });

		const candidates = await editor.query(queries.candidates, { semesterId });
		expect(candidates).toMatchObject([
			{ _id: free, date: "2026-09-30", title: "Ledig", companyName: "Testbedrift" },
		]);
	});

	it("listForSemester sorts by start, names the helpers, skips deleted events and needs an internal member", async () => {
		const { t, companyId, semesterId, editor, member } = await planSetup();
		const later = await insertEvent(t, companyId, { title: "Senere", eventStart: WEDNESDAY_START });
		const earlier = await insertEvent(t, companyId, { title: "Først", eventStart: TUESDAY_START });
		const gone = await insertEvent(t, companyId, { eventStart: TUESDAY_START + 60_000 });
		for (const eventId of [later, earlier, gone]) {
			await editor.mutation(mutations.addEvent, { semesterId, eventId });
		}
		await insertOrganizer(t, earlier, member._id, "medhjelper");
		await t.run((ctx) => ctx.db.delete(gone));

		const rows = await asUser(t, member).query(queries.listForSemester, { semesterId });
		expect(rows.map((row) => row.title)).toEqual(["Først", "Senere"]);
		expect(rows[0]?.helpers).toEqual([{ userId: member._id, name: "Ola Hansen" }]);

		expect(rows[1]).not.toHaveProperty("responsibleUserId");

		expect(await refusalMessageFrom(t.query(queries.listForSemester, { semesterId }))).toContain(
			"innlogget",
		);
		expect(
			await refusalMessageFrom(asUser(t, member).query(queries.candidates, { semesterId })),
		).toContain("Unauthorized");
	});

	it("listForSemester returns a row, never null fields, when the company or its logo is gone", async () => {
		const { t, companyId, semesterId, editor, member } = await planSetup();
		const eventId = await insertEvent(t, companyId, { eventStart: TUESDAY_START });
		await editor.mutation(mutations.addEvent, { semesterId, eventId });
		const noLogo = await t.run(async (ctx) => {
			const company = await ctx.db.get(companyId);
			if (!company) throw new Error("Expected the company.");
			await ctx.db.delete(company.logo);
			return company;
		});

		const [withoutLogo] = await asUser(t, member).query(queries.listForSemester, { semesterId });
		expect(withoutLogo).toMatchObject({ companyName: noLogo.name });
		expect(withoutLogo).not.toHaveProperty("logoUrl");

		await t.run((ctx) => ctx.db.delete(companyId));
		const [withoutCompany] = await asUser(t, member).query(queries.listForSemester, {
			semesterId,
		});
		expect(withoutCompany).toMatchObject({ eventId, companyName: "Ukjent" });
	});
});

describe("ended semesters", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.parse("2026-12-15T22:30:00Z"));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("shows every event that belongs to the semester, planned or not, but no deleted ones", async () => {
		const { t, companyId, semesterId, editor, member } = await planSetup();
		const planned = await insertEvent(t, companyId, {
			title: "I planen",
			eventStart: TUESDAY_START,
		});
		const draft = await insertEvent(t, companyId, {
			title: "Utkast",
			eventStart: WEDNESDAY_START,
			published: false,
		});
		await insertOrganizer(t, draft, member._id);
		await insertEvent(t, companyId, { eventStart: TUESDAY_START, deletedAt: TUESDAY_START });
		await editor.mutation(mutations.addEvent, { semesterId, eventId: planned });
		const listed = () => asUser(t, member).query(queries.listForSemester, { semesterId });

		expect((await listed()).map((row) => row.title)).toEqual(["I planen"]);

		vi.setSystemTime(Date.parse("2026-12-15T23:30:00Z"));
		const rows = await listed();
		expect(rows.map((row) => row.title)).toEqual(["I planen", "Utkast"]);
		expect(rows[0]).toHaveProperty("planEventId");
		expect(rows[1]).toMatchObject({ published: false, responsibleName: "Ola Hansen" });
		expect(rows[1]).not.toHaveProperty("planEventId");
	});

	it("refuses students and visitors", async () => {
		const { t, semesterId } = await planSetup();
		const student = asUser(t, await insertUser(t, "student@example.com"));

		for (const caller of [t, student]) {
			await expect(caller.query(queries.listForSemester, { semesterId })).rejects.toThrow();
		}
	});
});
