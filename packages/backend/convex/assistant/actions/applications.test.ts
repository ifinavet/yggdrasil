import { STATUS_LABELS } from "@workspace/shared/semester/labels";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import { insertApplication, insertFoodItem, insertSemester, runLive } from "../../../test/fixtures";
import { PLAN_DATE, setupPlan } from "../../../test/semesterPlan";

const target = { company: "fjordkode" };

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

describe("access to the semester plan", () => {
	it("is for the board and those who were given it", async () => {
		const { t, getApplication } = await setupPlan();
		const intern = await setupMember(t, { firstName: "Ola" });
		const input = { ...target, date: PLAN_DATE };
		expect(await intern.getProblem("applications.assignDate", input)).toContain("ikke tilgang");
		await t.run(async (ctx) => {
			const internals = await ctx.db.query("internals").collect();
			const internal = internals.find(({ userId }) => userId === intern._id);
			if (internal) await ctx.db.patch(internal._id, { semesterPlanAccess: true });
		});
		await intern.runAction("applications.assignDate", input);
		expect(await getApplication()).toMatchObject({ assignedDate: PLAN_DATE });
	});
});

describe("an application", () => {
	it("gets a date, an offer and an answer", async () => {
		const { leader, getApplication } = await setupPlan();
		expect(await leader.getProblem("applications.createOffer", target)).toContain("dato");
		const { card } = await leader.runAction("applications.assignDate", {
			...target,
			date: PLAN_DATE,
		});
		expect(card).toMatchObject({
			title: "Gi FJORDKODE AS (våren 2027) en dato",
			changes: [{ label: "Dato", to: "tirsdag 9. februar 2027" }],
		});
		await leader.runAction("applications.createOffer", target);
		expect(await getApplication()).toMatchObject({ status: "offer_sent" });
		expect(await leader.getProblem("applications.createOffer", target)).toContain("allerede");
		await leader.runAction("applications.confirm", { ...target, comment: "På telefon" });
		expect(await getApplication()).toMatchObject({ status: "confirmed", assignedDate: PLAN_DATE });
	});

	it("says when the company did not ask for the date", async () => {
		const { t, leader, semesterId } = await setupPlan();
		await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: "2027-02-23" }));
		const id = await leader.createProposal("applications.assignDate", {
			...target,
			date: "2027-02-23",
		});
		expect((await leader.get(id))?.card.title).toContain("ikke har sagt at passer");
	});

	it("is rejected, reopened, archived and deleted with undo", async () => {
		const { t, leader, getApplication } = await setupPlan();
		expect(await leader.getProblem("applications.remove", target)).toContain("arkiverte");
		await leader.runAction("applications.reject", { ...target, reason: "other" });
		expect(await getApplication()).toMatchObject({ status: "rejected" });
		await leader.runAction("applications.reopen", target);
		await leader.runAction("applications.archive", target);
		const { proposalId } = await leader.runAction("applications.remove", target);
		const countApplications = async () =>
			(await runLive(t, (ctx) => ctx.db.query("companyApplications").collect())).length;
		expect(await countApplications()).toBe(0);
		await leader.undo(proposalId);
		expect(await countApplications()).toBe(1);
	});

	it("shows the date it loses when it is opened again", async () => {
		const { leader, getApplication } = await setupPlan();
		await leader.runAction("applications.assignDate", { ...target, date: PLAN_DATE });
		await leader.runAction("applications.archive", target);
		expect(await getApplication()).toMatchObject({ assignedDate: PLAN_DATE });
		const { card } = await leader.runAction("applications.reopen", target);
		expect((await getApplication())?.assignedDate).toBeUndefined();
		expect(card?.changes).toContainEqual({
			label: "Dato",
			from: "tirsdag 9. februar 2027",
			to: "Ingen dato",
		});
	});

	it("asks which one when a company applied for two semesters", async () => {
		const { t, leader } = await setupPlan();
		const autumnId = await insertSemester(t, { term: "autumn" });
		await insertApplication(t, autumnId);
		const problem = await leader.getProblem("applications.archive", target);
		expect(problem).toContain("Flere passer");
		expect(problem).toContain("FJORDKODE AS, Høsten 2027");
		expect(
			await leader.getProblem("applications.archive", { ...target, term: "autumn" }),
		).toBeNull();
		expect(await leader.getProblem("applications.archive", { company: "Ukjent" })).toContain(
			"FJORDKODE AS",
		);
	});

	it("shows on the card which one of two applications in the semester it changes", async () => {
		const { t, leader, semesterId, getApplication } = await setupPlan();
		const applicationId = await insertApplication(t, semesterId, {
			submittedAt: Date.parse("2026-12-01T09:30:00Z"),
			status: "offer_sent",
			assignedDate: PLAN_DATE,
		});
		const otherApplication = await getApplication();
		const name = "FJORDKODE AS, søkte tirsdag 1. desember kl. 10:30 (våren 2027)";
		const createCard = async (action: string, input = {}) => {
			const id = await leader.createProposal(action, { ...target, applicationId, ...input });
			return (await leader.get(id))?.card;
		};
		expect(await createCard("applications.confirm", { comment: "På telefon" })).toMatchObject({
			title: `Registrer at ${name} har takket ja`,
		});
		expect(await createCard("applications.archive")).toMatchObject({
			title: `Arkiver søknaden fra ${name}`,
		});
		const rejection = { status: "offer_sent", reason: "late" };
		expect(await createCard("applications.reject", rejection)).toMatchObject({
			title: `Avslå søknaden fra ${name}`,
		});
		await leader.runAction("applications.reject", { ...target, applicationId, ...rejection });
		expect(await runLive(t, (ctx) => ctx.db.get(applicationId))).toMatchObject({
			status: "rejected",
		});
		expect(await getApplication()).toEqual(otherApplication);
	});

	it("changes only the details that were mentioned", async () => {
		const { t, leader, getApplication } = await setupPlan();
		await insertFoodItem(t);
		const originalApplication = await getApplication();
		await leader.runAction("applications.update", {
			...target,
			contactPhone: "+4798765432",
		});
		const { contact, minStudents, maxStudents, description, billing } = await getApplication();
		expect(contact).toEqual({ ...originalApplication.contact, phone: "+4798765432" });
		expect({ minStudents, maxStudents, description, billing }).toEqual({
			minStudents: originalApplication.minStudents,
			maxStudents: originalApplication.maxStudents,
			description: originalApplication.description,
			billing: originalApplication.billing,
		});
		await leader.runAction("applications.updatePlanning", {
			...target,
			responsible: "Lea",
			room: "Smalltalk",
		});
		expect(await getApplication()).toMatchObject({ room: "Smalltalk" });
	});

	it("says that the offer stops working when the date is taken away", async () => {
		const { leader, getApplication } = await setupPlan();
		await leader.runAction("applications.assignDate", { ...target, date: PLAN_DATE });
		await leader.runAction("applications.createOffer", target);
		const { card } = await leader.runAction("applications.clearDate", target);
		expect(card?.changes).toEqual([
			{ label: "Dato", from: "tirsdag 9. februar 2027", to: "Ingen dato" },
			{ label: "Status", from: STATUS_LABELS.offer_sent, to: STATUS_LABELS.applied },
			{ label: "Tilbud", to: "Lenken bedriften har fått, slutter å virke for godt" },
		]);
		expect(await getApplication()).toMatchObject({ status: "applied" });
		expect((await getApplication()).assignedDate).toBeUndefined();
		expect(await leader.getProblem("applications.clearDate", target)).toContain("allerede");
	});

	it("is declined with a reason", async () => {
		const { leader, getApplication } = await setupPlan();
		await leader.runAction("applications.assignDate", { ...target, date: PLAN_DATE });
		await leader.runAction("applications.createOffer", target);
		await leader.runAction("applications.decline", { ...target, comment: "På telefon" });
		expect(await getApplication()).toMatchObject({ status: "declined" });
	});

	it("becomes a draft event, and loses it when it is archived", async () => {
		const { t, companyId, leader, getApplication } = await setupPlan();
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: 924773189 }));
		await insertFoodItem(t);
		await leader.runAction("applications.assignDate", { ...target, date: PLAN_DATE });
		await leader.runAction("applications.createOffer", target);
		await leader.runAction("applications.confirm", { ...target, comment: "På telefon" });
		const { card } = await leader.runAction("applications.createEvent", target);
		expect(card?.changes.map(({ label }) => label)).toEqual(["Bedrift", "Dato", "Faktura"]);
		const { eventId } = await getApplication();
		const findEvent = () => runLive(t, async (ctx) => (eventId ? await ctx.db.get(eventId) : null));
		expect(await findEvent()).toMatchObject({ published: false, hostingCompany: companyId });
		expect(await leader.getProblem("applications.createEvent", target)).toContain("allerede");
		const archived = await leader.runAction("applications.archive", target);
		expect(archived.card?.changes.map(({ label }) => label)).toContain("Arrangement som fjernes");
		expect(await findEvent()).toBeNull();
		await leader.undo(archived.proposalId);
		expect(await findEvent()).not.toBeNull();
	});

	it("keeps an event with a feedback form, and says so", async () => {
		const { t, companyId, leader, getApplication } = await setupPlan();
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: 924773189 }));
		await insertFoodItem(t);
		await leader.runAction("applications.assignDate", { ...target, date: PLAN_DATE });
		await leader.runAction("applications.createOffer", target);
		await leader.runAction("applications.confirm", { ...target, comment: "På telefon" });
		await leader.runAction("applications.createEvent", target);
		const { eventId } = await getApplication();
		if (!eventId) throw new Error("The application has no event");
		await t.run((ctx) =>
			ctx.db.insert("feedbackCampaigns", {
				eventId,
				status: "scheduled",
				generation: 1,
				opensAt: Date.now(),
				closesAt: Date.now() + 1000,
			}),
		);
		const { card } = await leader.runAction("applications.archive", target);
		const labels = card?.changes.map(({ label }) => label);
		expect(labels).toContain("Arrangement som blir stående uten søknad");
		expect(labels).not.toContain("Arrangement som fjernes");
		expect(await runLive(t, (ctx) => ctx.db.get(eventId))).not.toBeNull();
	});

	it("takes its date and invoice from the event", async () => {
		const { t, companyId, leader, getApplication } = await setupPlan();
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: 924773189 }));
		const foodItem = await insertFoodItem(t);
		await leader.runAction("applications.assignDate", { ...target, date: PLAN_DATE });
		await leader.runAction("applications.createOffer", target);
		await leader.runAction("applications.confirm", { ...target, comment: "På telefon" });
		await leader.runAction("applications.createEvent", target);
		const { eventId } = await getApplication();
		if (!eventId) throw new Error("The application has no event");
		await t.run((ctx) => ctx.db.patch(eventId, { title: "Kveld med Fjordkode", foodItem }));
		const { card } = await leader.runAction("events.update", {
			event: "Kveld med Fjordkode",
			date: "2027-02-16",
		});
		expect(card?.changes).toEqual(
			expect.arrayContaining([
				{ label: "Semesterplanen", to: "Søknaden fra FJORDKODE AS får samme dato" },
				{ label: "Faktura", to: "Følger den nye datoen" },
			]),
		);
		expect(await getApplication()).toMatchObject({ assignedDate: "2027-02-16" });
	});

	it("is found by the exact name before a longer one", async () => {
		const { t, leader, semesterId, getApplication } = await setupPlan();
		const { registry } = await getApplication();
		await insertApplication(t, semesterId, {
			registry: { ...registry, name: "FJORDKODE AS AVD NORD" },
		});
		expect(
			await leader.getProblem("applications.assignDate", { ...target, date: PLAN_DATE }),
		).toContain("Flere passer");
		await leader.runAction("applications.assignDate", { company: "Fjordkode AS", date: PLAN_DATE });
		expect(await getApplication()).toMatchObject({ assignedDate: PLAN_DATE });
	});
});
