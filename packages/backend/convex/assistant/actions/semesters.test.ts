import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	insertApplication,
	insertEvent,
	insertPendingApplication,
	runLive,
} from "../../../test/fixtures";
import { PLAN_DATE, setupPlan } from "../../../test/semesterPlan";

const spring = { year: 2027, term: "spring" };

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

describe("a semester", () => {
	it("is created once", async () => {
		const { leader } = await setupPlan();
		expect(await leader.getProblem("semesters.create", spring)).toContain("finnes allerede");
		await leader.runAction("semesters.create", { year: 2028, term: "spring" });
		expect(await leader.getProblem("semesters.create", { year: 2028, term: "spring" })).toContain(
			"finnes allerede",
		);
	});

	it("keeps the settings that were not mentioned", async () => {
		const { leader, getSemester } = await setupPlan();
		const { card } = await leader.runAction("semesters.updateSettings", {
			...spring,
			applicationDeadline: "2027-01-15",
			isDeadlineHard: true,
		});
		expect(card?.changes.map(({ label }) => label)).toEqual(["Søknadsfrist", "Etter fristen"]);
		expect(await getSemester()).toMatchObject({
			applicationDeadline: "2027-01-15",
			hardDeadline: true,
			defaultEventStartTime: "16:15",
			status: "open",
		});
	});

	it("says that opening sends email", async () => {
		const { leader, getSemester } = await setupPlan();
		await leader.runAction("semesters.setStatus", { ...spring, status: "draft" });
		expect(await getSemester()).toMatchObject({ status: "draft" });
		const { card } = await leader.runAction("semesters.setStatus", { ...spring, status: "open" });
		expect(card?.title).toContain("send e-post");
		expect(await getSemester()).toMatchObject({ status: "open" });
	});

	it("closes and opens a date", async () => {
		const { t, leader, datesByDay } = await setupPlan();
		const getLabel = async () => {
			const dateId = datesByDay.get(PLAN_DATE);
			return dateId && (await t.run((ctx) => ctx.db.get(dateId)))?.closedLabel;
		};
		await leader.runAction("semesters.setDateClosed", {
			date: PLAN_DATE,
			isClosed: true,
			reason: "Ferie",
		});
		expect(await getLabel()).toBe("Ferie");
		await leader.runAction("semesters.setDateClosed", { date: PLAN_DATE, isClosed: false });
		expect(await getLabel()).toBeUndefined();
		expect(
			await leader.getProblem("semesters.setDateClosed", { date: "2027-02-10", isClosed: true }),
		).toContain("ikke en dag");
	});

	it("is not deleted while it has applications", async () => {
		const { leader, getSemester } = await setupPlan();
		await leader.runAction("semesters.setStatus", { ...spring, status: "closed" });
		expect(await leader.getProblem("semesters.remove", spring)).toContain("søknader");
		expect(await getSemester()).not.toBeNull();
	});

	it("names the unconfirmed applications that are deleted with it, and restores them", async () => {
		const { t, leader } = await setupPlan();
		const autumn = { year: 2028, term: "autumn" };
		await leader.runAction("semesters.create", autumn);
		await t.run(async (ctx) => {
			const semester = await ctx.db
				.query("semesters")
				.withIndex("by_year_and_term", (q) => q.eq("year", 2028).eq("term", "autumn"))
				.first();
			if (semester) await insertPendingApplication(ctx, semester._id);
		});
		const countPending = () =>
			runLive(
				t,
				async (ctx) => (await ctx.db.query("pendingCompanyApplications").collect()).length,
			);
		const { card, proposalId } = await leader.runAction("semesters.remove", autumn);
		expect(card?.changes[1]).toEqual({
			label: "Søknader som slettes før bedriften har bekreftet dem",
			to: "FJORDKODE AS",
		});
		expect(await countPending()).toBe(0);
		await leader.undo(proposalId);
		expect(await countPending()).toBe(1);
	});
});

describe("events in the plan", () => {
	it("are added and removed without touching the event", async () => {
		const { t, companyId, leader } = await setupPlan();
		const eventId = await insertEvent(t, companyId, {
			title: "Kveld",
			eventStart: Date.parse("2027-02-23T16:15:00Z"),
		});
		const originalEvent = await t.run((ctx) => ctx.db.get(eventId));
		await leader.runAction("semesters.addEvent", { event: "Kveld" });
		expect(await leader.getProblem("semesters.addEvent", { event: "Kveld" })).toContain("allerede");
		await leader.runAction("semesters.removeEvent", { event: "Kveld" });
		expect(await t.run((ctx) => ctx.db.get(eventId))).toEqual(originalEvent);
	});

	it("are all added at once", async () => {
		const { t, companyId, leader, semesterId } = await setupPlan();
		for (const title of ["Kveld", "Kurs"])
			await insertEvent(t, companyId, {
				title,
				semesterId,
				eventStart: Date.parse("2027-02-23T16:15:00Z"),
			});
		await leader.runAction("semesters.addEvent", { event: "Kveld" });
		const { card } = await leader.runAction("semesters.importEvents", spring);
		expect(card?.changes).toEqual([{ label: "Arrangementer", to: "Kurs" }]);
		expect(await leader.getProblem("semesters.importEvents", spring)).toContain("allerede");
	});
});

describe("finishing the plan", () => {
	it("says which companies get no event, and can be reopened", async () => {
		const { t, leader, semesterId, getApplication, getSemester } = await setupPlan();
		await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2027-02-16",
			orgNumber: "923609016",
			registry: {
				name: "NORDLYS AS",
				organizationForm: { code: "AS", description: "Aksjeselskap" },
				fetchedAt: Date.now(),
			},
		});
		const id = await leader.createProposal("semesters.finalizePlan", spring);
		const labels = (await leader.get(id))?.card.changes;
		expect(labels).toEqual(
			expect.arrayContaining([
				{ label: "Bekreftede søknader", to: "1" },
				{ label: "Søknader som venter", to: "1" },
				{
					label: "Får ikke arrangement fordi bedriften mangler i Bifrost",
					to: "NORDLYS AS",
				},
			]),
		);
		await leader.runAction("applications.archive", { company: "fjordkode" });
		await leader.runAction("applications.archive", { company: "nordlys" });
		expect(await getApplication()).toMatchObject({ status: "withdrawn" });
		await leader.runAction("semesters.finalizePlan", spring);
		expect((await getSemester())?.planFinalizedAt).toBeDefined();
		await leader.runAction("semesters.reopenPlan", spring);
		expect((await getSemester())?.planFinalizedAt).toBeUndefined();
	});
});
