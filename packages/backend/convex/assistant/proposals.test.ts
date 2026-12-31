import { DAY_MS } from "@workspace/shared/time";
import type { Infer } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertArticle, setupMember } from "../../test/assistant";
import {
	asUser,
	getRefusalMessage,
	insertEvent,
	insertFoodItem,
	insertOrganizer,
	insertRegistration,
	insertUser,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { actionInput } from "./schema";

type Input = Infer<typeof actionInput>;
const { proposals } = api.assistant;

const listMeetings = (t: TestBackend) => t.run((ctx) => ctx.db.query("boardMeetings").collect());
const insertMeeting = (t: TestBackend, date = "2027-01-12") =>
	t.run((ctx) => ctx.db.insert("boardMeetings", { date, time: "07:30", room: "Awk" }));

const getArticleText = async (t: TestBackend, id: Id<"resources">) =>
	(await t.run((ctx) => ctx.db.get(id)))?.content;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function insertDefaultForm(t: TestBackend, createdBy: Id<"users">) {
	await t.run(async (ctx) => {
		const formId = await ctx.db.insert("feedbackForms", {
			name: "Standard",
			isDefault: true,
			isHidden: false,
		});
		await ctx.db.insert("formVersions", {
			formDefinitionId: formId,
			name: "Standard",
			publishedAt: 1,
			createdBy,
		});
	});
}

const newMeeting = { date: "2027-01-14", time: "17:15", room: "Smalltalk" };

describe("confirming", () => {
	it("saves nothing before the person confirms, and only once", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder" });
		const id = await leader.createProposal("boardMeetings.create", newMeeting);
		expect(await listMeetings(t)).toEqual([]);
		expect(await leader.get(id)).toMatchObject({
			status: "open",
			card: {
				title: "Opprett styremøte",
				changes: [
					{ label: "Tid", to: "torsdag 14. januar kl. 17:15" },
					{ label: "Rom", to: "Smalltalk" },
				],
			},
		});

		await Promise.all([leader.confirm(id), leader.confirm(id)]);
		await leader.confirm(id);
		expect(await listMeetings(t)).toMatchObject([newMeeting]);
		expect(await leader.get(id)).toMatchObject({ status: "done" });
	});

	it("does not save what was cancelled", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder" });
		const id = await leader.createProposal("boardMeetings.create", newMeeting);
		await leader.cancel(id);
		await leader.confirm(id);
		expect(await listMeetings(t)).toEqual([]);
		expect(await leader.get(id)).toMatchObject({ status: "cancelled" });
	});

	it("is only for the one who asked", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder" });
		const deputy = await setupMember(t, { position: "Nestleder" });
		const id = await leader.createProposal("boardMeetings.create", newMeeting);
		expect(await deputy.get(id)).toBeNull();
		expect(await getRefusalMessage(deputy.confirm(id))).toContain("slettet");
		expect(await getRefusalMessage(deputy.cancel(id))).toContain("slettet");
		expect(await listMeetings(t)).toEqual([]);
	});

	it("shows the card again when something changed in the meantime", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder" });
		const meetingId = await insertMeeting(t);
		const id = await leader.createProposal("boardMeetings.reschedule", {
			meeting: "2027-01-12",
			room: "Smalltalk",
		});
		await t.run((ctx) => ctx.db.patch(meetingId, { room: "Java" }));

		await leader.confirm(id);
		expect(await listMeetings(t)).toMatchObject([{ room: "Java" }]);
		expect(await leader.get(id)).toMatchObject({
			status: "open",
			isOutdated: true,
			card: { changes: [{ label: "Rom", from: "Java", to: "Smalltalk" }] },
		});

		await leader.confirm(id);
		expect(await listMeetings(t)).toMatchObject([{ room: "Smalltalk" }]);
	});

	it("keeps the rules from Bifrost, and can be tried again", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder" });
		expect(
			await leader.getProblem("boardMeetings.create", { ...newMeeting, date: "2027-05-17" }),
		).toContain("kolliderer");
		const id = await leader.createProposal("boardMeetings.create", newMeeting);
		expect(await listMeetings(t)).toEqual([]);
		await insertMeeting(t, newMeeting.date);
		expect(await getRefusalMessage(leader.confirm(id))).toContain("allerede");
		expect(await listMeetings(t)).toHaveLength(1);
		expect(await leader.get(id)).toMatchObject({ status: "open" });
	});
});

describe("access", () => {
	const listActionNames = async (caller: Awaited<ReturnType<typeof setupMember>>["caller"]) =>
		(await caller.query(internal.assistant.proposals.listActions, {})).match(/^\w+\.\w+(?=:)/gm);

	it("offers only what the person can do in Bifrost", async () => {
		const { t } = await setup();
		const intern = await setupMember(t);
		const editor = await setupMember(t, { role: "editor" });
		const admin = await setupMember(t, { role: "admin" });
		const leader = await setupMember(t, { position: "Leder" });
		const listAreas = async ({ caller }: typeof intern) =>
			new Set((await listActionNames(caller))?.map((name) => name.split(".")[0]));
		const internalAreas = [
			"events",
			"attendance",
			"jobListings",
			"orders",
			"emails",
			"organization",
			"reminders",
		];
		expect(await listAreas(intern)).toEqual(new Set(internalAreas));
		expect(await listAreas(editor)).toEqual(new Set([...internalAreas, "resources", "pages"]));
		expect(await listAreas(admin)).toEqual(
			new Set([...internalAreas, "companies", "invoices", "products", "resources", "pages"]),
		);
		expect(await listAreas(leader)).toEqual(
			new Set([...internalAreas, "semesters", "applications", "boardMeetings"]),
		);
		for (const { caller } of [intern, editor])
			expect(await listActionNames(caller)).not.toContain("attendance.removePoint");
		expect(await listActionNames(intern.caller)).toContain("attendance.setAttendance");
		expect(await listActionNames(intern.caller)).not.toContain("attendance.givePoints");
		expect(await listActionNames(editor.caller)).toContain("attendance.givePoints");
		expect(await listActionNames(admin.caller)).toContain("attendance.removePoint");
	});

	it("describes which fields an action needs", async () => {
		const { t } = await setup();
		const intern = await setupMember(t);
		const actions = await intern.caller.query(internal.assistant.proposals.listActions, {
			area: "events",
		});
		const fields = /^events\.setChecklistStep: .*\nFelter: (.*)$/m.exec(actions)?.[1] ?? "";
		expect(JSON.parse(fields)).toMatchObject({
			properties: { eventDate: { type: "string", format: "date" }, isDone: { default: true } },
			required: ["event", "step"],
		});
	});

	it("refuses a proposal without access, and confirming after access is lost", async () => {
		const { t } = await setup();
		const intern = await setupMember(t);
		expect(await intern.getProblem("boardMeetings.create", newMeeting)).toContain("ikke tilgang");
		expect(await intern.getProblem("users.remove", {})).toContain("finnes ikke");

		const editor = await setupMember(t, { role: "editor" });
		const articleId = await insertArticle(t);
		const originalText = await getArticleText(t, articleId);
		const id = await editor.createProposal("resources.addText", {
			article: "Bedpres",
			text: "Nytt",
		});
		await t.run(async (ctx) => {
			const rights = await ctx.db
				.query("accessRights")
				.withIndex("by_userId", (q) => q.eq("userId", editor._id))
				.first();
			if (rights) await ctx.db.patch(rights._id, { role: "internal" });
		});
		expect(await getRefusalMessage(editor.confirm(id))).toContain("ikke tilgang");
		expect(await getArticleText(t, articleId)).toBe(originalText);
	});

	it("refuses students and people who are not signed in", async () => {
		const { t } = await setup();
		const student = asUser(t, await insertUser(t, "student@uio.no"));
		const leader = await setupMember(t, { position: "Leder" });
		const proposalId = await leader.createProposal("boardMeetings.create", newMeeting);
		for (const outsider of [student, t]) {
			await expect(outsider.query(proposals.get, { proposalId })).rejects.toThrow();
			await expect(outsider.mutation(proposals.confirm, { proposalId })).rejects.toThrow();
		}
		expect(await listMeetings(t)).toEqual([]);
	});
});

describe("board meetings", () => {
	it("says in the title when the board is told", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder" });
		const meetingId = await insertMeeting(t);
		const getTitle = async () => {
			const id = await leader.createProposal("boardMeetings.cancel", { meeting: "2027-01-12" });
			return (await leader.get(id))?.card.title;
		};
		expect(await getTitle()).toBe("Avlys styremøte");
		await t.run((ctx) =>
			ctx.db.patch(meetingId, {
				announced: { date: "2027-01-12", time: "07:30", room: "Awk" },
			}),
		);
		expect(await getTitle()).toBe("Avlys styremøte og varsle styret");
	});

	it("says in the title when a meeting that is moved gets its invitation", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder" });
		await insertMeeting(t, "2027-02-23");
		await t.run((ctx) =>
			ctx.db.insert("boardMeetingSettings", {
				firstDate: "2027-01-12",
				lastDate: "2027-05-18",
				intervalWeeks: 2,
				time: "07:30",
				room: "Awk",
				noticeDays: 7,
				channel: { id: "C1", name: "styret" },
				template: { id: "D1", name: "Mal" },
			}),
		);
		const getTitle = async (date: string) => {
			const id = await leader.createProposal("boardMeetings.reschedule", {
				meeting: "2027-02-23",
				date,
			});
			return (await leader.get(id))?.card.title;
		};
		expect(await getTitle("2027-02-24")).toBe("Flytt styremøte");
		vi.setSystemTime("2027-02-20T10:00:00Z");
		expect(await getTitle("2027-02-24")).toBe("Flytt styremøte og send innkalling");
	});

	it("changes the secretary by name and cancels", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder", firstName: "Kari" });
		const treasurer = await setupMember(t, { position: "Økonomiansvarlig", firstName: "Ola" });
		await insertMeeting(t);
		const meeting = "2027-01-12";
		expect(
			await leader.getProblem("boardMeetings.setSecretary", { meeting, secretary: "Per" }),
		).toContain("Styret er");
		await leader.confirm(
			await leader.createProposal("boardMeetings.setSecretary", { meeting, secretary: "Kari" }),
		);
		expect(await listMeetings(t)).toMatchObject([{ secretary: leader._id }]);
		await leader.confirm(
			await leader.createProposal("boardMeetings.setSecretary", { meeting, secretary: "ola" }),
		);
		expect(await listMeetings(t)).toMatchObject([{ secretary: treasurer._id }]);

		await leader.confirm(await leader.createProposal("boardMeetings.cancel", { meeting }));
		expect(await listMeetings(t)).toMatchObject([{ cancelled: true }]);
		expect(await leader.getProblem("boardMeetings.cancel", { meeting })).toContain("ikke noe");
	});

	it("refuses to undo a change after a newer one", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder", firstName: "Kari" });
		await insertMeeting(t);
		const { proposalId } = await leader.runAction("boardMeetings.setSecretary", {
			meeting: "2027-01-12",
			secretary: "Kari",
		});
		vi.setSystemTime(Date.now() + 1000);
		await leader.runAction("boardMeetings.reschedule", { meeting: "2027-01-12", room: "Java" });
		expect(await getRefusalMessage(leader.undo(proposalId))).toContain("endret på nytt");
		expect(await listMeetings(t)).toMatchObject([{ secretary: leader._id, room: "Java" }]);
	});

	it.each([
		["boardMeetings.reschedule", { date: "2027-01-13", room: "Java" }],
		["boardMeetings.setSecretary", { secretary: "Kari" }],
		["boardMeetings.cancel", {}],
	])("undoes %s", async (action, change) => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder", firstName: "Kari" });
		await setupMember(t, { position: "Økonomiansvarlig", firstName: "Ola" });
		const meetingId = await insertMeeting(t);
		const getPlan = async () => {
			const meeting = await t.run((ctx) => ctx.db.get(meetingId));
			return [meeting?.date, meeting?.room, meeting?.secretary, meeting?.cancelled ?? false];
		};
		const originalPlan = await getPlan();
		const { proposalId } = await leader.runAction(action, { meeting: "2027-01-12", ...change });
		expect(await getPlan()).not.toEqual(originalPlan);
		expect((await leader.get(proposalId))?.undoDeadline).toBeGreaterThan(Date.now());
		await leader.undo(proposalId);
		expect(await getPlan()).toEqual(originalPlan);
		expect(await leader.get(proposalId)).toMatchObject({ status: "open" });
	});

	it("explains what is wrong with the fields", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder" });
		await insertMeeting(t);
		expect(
			await leader.getProblem("boardMeetings.create", { ...newMeeting, time: "kvart over fem" }),
		).toContain("time");
		expect(
			await leader.getProblem("boardMeetings.reschedule", { meeting: "2027-01-12", room: "Awk" }),
		).toContain("allerede");
	});
});

describe("straffepils", () => {
	const action = "boardMeetings.giveStraffepils";
	const setupBoard = async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder", firstName: "Kari" });
		const member = await setupMember(t, { firstName: "Ola" });
		return { t, leader, member };
	};
	const listNames = async (caller: ReturnType<typeof asUser>, meetingId: Id<"boardMeetings">) =>
		(await caller.query(api.boardMeetings.meetings.get, { meetingId }))?.straffepils;

	it("shows on the next meeting until it is undone, and can be given again", async () => {
		const { t, leader } = await setupBoard();
		const cancelledId = await t.run((ctx) =>
			ctx.db.insert("boardMeetings", {
				date: "2027-01-05",
				time: "07:30",
				room: "Awk",
				cancelled: true,
			}),
		);
		const nextId = await insertMeeting(t);
		const laterId = await insertMeeting(t, "2027-01-26");
		const id = await leader.createProposal(action, { person: "ola", reason: "Kom for sent" });
		expect(await leader.get(id)).toMatchObject({
			isStraffepils: true,
			card: {
				changes: [
					{ label: "Grunn", to: "Kom for sent" },
					{ label: "Styremøte", to: "tirsdag 12. januar" },
				],
				path: `/meetings/${nextId}`,
			},
		});
		expect(await listNames(leader.caller, nextId)).toEqual([]);

		await leader.confirm(id);
		expect(await listNames(leader.caller, nextId)).toMatchObject([{ count: 1 }]);
		expect(await listNames(leader.caller, laterId)).toEqual([]);
		expect(await listNames(leader.caller, cancelledId)).toEqual([]);

		const undo = () => leader.caller.mutation(proposals.undo, { proposalId: id });
		await undo();
		await undo();
		expect(await listNames(leader.caller, nextId)).toEqual([]);
		expect(await leader.get(id)).toMatchObject({ status: "open" });

		await leader.confirm(id);
		await leader.confirm(await leader.createProposal(action, { person: "Ola" }));
		expect(await listNames(leader.caller, nextId)).toMatchObject([{ count: 2 }]);
	});

	it("stays on the meeting that was held, and moves on when a meeting is cancelled", async () => {
		const { t, leader } = await setupBoard();
		const firstId = await insertMeeting(t);
		const secondId = await insertMeeting(t, "2027-01-26");
		await leader.confirm(await leader.createProposal(action, { person: "Ola" }));
		vi.setSystemTime("2027-01-13T10:00:00Z");
		await leader.confirm(await leader.createProposal(action, { person: "Kari" }));
		expect(await listNames(leader.caller, firstId)).toMatchObject([{ name: "Ola Testesen" }]);
		expect(await listNames(leader.caller, secondId)).toMatchObject([{ name: "Kari" }]);

		await t.run((ctx) => ctx.db.patch(secondId, { cancelled: true }));
		const thirdId = await insertMeeting(t, "2027-02-09");
		expect(await listNames(leader.caller, secondId)).toEqual([]);
		expect(await listNames(leader.caller, thirdId)).toMatchObject([{ name: "Kari" }]);
	});

	it("counts everyone, however many were given before the meeting", async () => {
		const { t, leader, member } = await setupBoard();
		const meetingId = await insertMeeting(t);
		await t.run(async (ctx) => {
			await Promise.all(
				Array.from({ length: 200 }, () => ctx.db.insert("straffepils", { userId: member._id })),
			);
		});
		await leader.confirm(await leader.createProposal(action, { person: "Kari" }));
		expect(await listNames(leader.caller, meetingId)).toMatchObject([
			{ count: 200 },
			{ name: "Kari", count: 1 },
		]);
	});

	it("starts from the meeting before, also when that meeting is no longer listed", async () => {
		const { t, leader, member } = await setupBoard();
		const laterDates = Array.from({ length: 501 }, (_, day) =>
			new Date(Date.UTC(2027, 1, 1 + day)).toISOString().slice(0, 10),
		);
		await insertMeeting(t, "2027-01-12");
		const nextId = await insertMeeting(t, "2027-01-26");
		await t.run((ctx) => ctx.db.insert("straffepils", { userId: member._id }));
		await t.run(async (ctx) => {
			await Promise.all(
				laterDates.map((date) =>
					ctx.db.insert("boardMeetings", { date, time: "07:30", room: "Awk" }),
				),
			);
		});
		vi.setSystemTime("2028-12-01T10:00:00Z");
		expect(await listNames(leader.caller, nextId)).toEqual([]);
	});

	it("is only for the board, and only undone by the one who gave it", async () => {
		const { t, leader, member } = await setupBoard();
		const deputy = await setupMember(t, { position: "Nestleder" });
		const meetingId = await insertMeeting(t);
		expect(await member.getProblem(action, { person: "Ola" })).toContain("ikke tilgang");
		const id = await leader.createProposal(action, { person: "Ola" });
		await leader.confirm(id);
		const undo = deputy.caller.mutation(proposals.undo, { proposalId: id });
		expect(await getRefusalMessage(undo)).toContain("slettet");
		expect(await listNames(leader.caller, meetingId)).toHaveLength(1);
	});

	it("needs one person and a next meeting", async () => {
		const { t, leader } = await setupBoard();
		expect(await leader.getProblem(action, { person: "Ola" })).toContain("noe nytt styremøte");
		await insertMeeting(t);
		await setupMember(t, { firstName: "Ola", position: "Webansvarlig" });
		expect(await leader.getProblem(action, { person: "Ola" })).toContain("Flere passer");
		expect(await leader.getProblem(action, { person: "Per" })).toContain("Fant ingen");
	});
});

describe("events", () => {
	const eventStart = Date.parse("2027-01-20T16:15:00Z");

	async function setupEvent() {
		const { t, companyId } = await setup();
		const intern = await setupMember(t);
		const eventId = await insertEvent(t, companyId, {
			title: "Kveld med Testbedrift",
			teaser: "Bli med",
			eventStart,
			participationLimit: 1,
			foodItem: await insertFoodItem(t),
		});
		await insertOrganizer(t, eventId, intern._id);
		const getEvent = () => t.run((ctx) => ctx.db.get(eventId));
		return { t, companyId, intern, eventId, getEvent };
	}

	it("changes only what was asked for, and says who is affected", async () => {
		const { t, intern, eventId, getEvent } = await setupEvent();
		const registeredStudent = await insertUser(t, "a@uio.no");
		const waitingStudent = await insertUser(t, "b@uio.no");
		await insertRegistration(t, eventId, registeredStudent._id, "registered");
		await insertRegistration(t, eventId, waitingStudent._id, "waitlist");
		const originalEvent = await getEvent();

		const id = await intern.createProposal("events.update", {
			event: "testbedrift",
			time: "18:00",
			seats: 5,
		});
		expect((await intern.get(id))?.card).toMatchObject({
			title: "Endre Kveld med Testbedrift og tilby 1 på ventelisten plass",
			changes: [
				{
					label: "Tid",
					from: "onsdag 20. januar kl. 17:15",
					to: "onsdag 20. januar kl. 18:00",
				},
				{ label: "Plasser", from: "1 plass", to: "5 plasser" },
			],
		});
		expect(await getEvent()).toEqual(originalEvent);

		await intern.confirm(id);
		expect(await getEvent()).toMatchObject({
			title: "Kveld med Testbedrift",
			teaser: "Bli med",
			location: originalEvent?.location,
			foodItem: originalEvent?.foodItem,
			published: true,
			eventStart: Date.parse("2027-01-20T17:00:00Z"),
			participationLimit: 5,
		});
		const organizers = await t.run((ctx) => ctx.db.query("eventOrganizers").collect());
		expect(organizers.filter(({ deletedAt }) => !deletedAt)).toMatchObject([
			{ userId: intern._id },
		]);
	});

	it("asks which one when several match", async () => {
		const { t, companyId, intern } = await setupEvent();
		await insertEvent(t, companyId, {
			title: "Kurs",
			eventStart: eventStart + 7 * 86_400_000,
			foodItem: await insertFoodItem(t),
		});
		const input = { event: "Testbedrift", location: "Escape" };
		expect(await intern.getProblem("events.update", input)).toContain(
			"Kveld med Testbedrift, 2027-01-20; Kurs, 2027-01-27",
		);
		expect(
			await intern.getProblem("events.update", { ...input, eventDate: "2027-01-27" }),
		).toBeNull();
		expect(await intern.getProblem("events.update", { ...input, event: "Ukjent" })).toContain(
			"Fant ikke",
		);
	});

	it("does not go below the number of registered", async () => {
		const { t, intern, eventId } = await setupEvent();
		await t.run((ctx) => ctx.db.patch(eventId, { participationLimit: 3 }));
		for (const email of ["a@uio.no", "b@uio.no"])
			await insertRegistration(t, eventId, (await insertUser(t, email))._id, "registered");
		expect(await intern.getProblem("events.update", { event: "Kveld", seats: 1 })).toContain(
			"2 påmeldte",
		);
	});

	it("ticks off the checklist", async () => {
		const { intern, getEvent } = await setupEvent();
		const step = { event: "Kveld", step: "food" };
		await intern.confirm(await intern.createProposal("events.setChecklistStep", step));
		expect((await getEvent())?.completedChecklistSteps).toEqual(["food"]);
		expect(await intern.getProblem("events.setChecklistStep", step)).toContain("allerede");
		await intern.confirm(
			await intern.createProposal("events.setChecklistStep", { ...step, isDone: false }),
		);
		expect((await getEvent())?.completedChecklistSteps).toEqual([]);
	});

	it("turns the feedback form on with the default form", async () => {
		const { t, intern, getEvent } = await setupEvent();
		const input = { event: "Kveld" };
		expect(await intern.getProblem("events.setFeedback", input)).toContain("standardskjema");
		await insertDefaultForm(t, intern._id);
		const id = await intern.createProposal("events.setFeedback", input);
		expect((await intern.get(id))?.card).toMatchObject({
			title: "Slå på tilbakemelding for Kveld med Testbedrift",
			changes: [{ to: "Standard" }],
		});
		await intern.confirm(id);
		expect(await getEvent()).toMatchObject({ feedbackEnabled: true });
		expect(await intern.getProblem("events.setFeedback", input)).toContain("allerede");
	});

	it("knows what remains on the events the person organizes", async () => {
		const { t, intern, eventId } = await setupEvent();
		const colleague = await setupMember(t, { firstName: "Ola" });
		await t.run((ctx) => ctx.db.patch(eventId, { completedChecklistSteps: ["food"] }));
		const { list } = internal.assistant.eventTasks;
		const {
			events: [organizedEvent],
		} = await intern.caller.query(list, {});
		expect(organizedEvent).toMatchObject({
			title: "Kveld med Testbedrift",
			isExternal: false,
			hasFeedbackForm: false,
		});
		expect(organizedEvent?.doneSteps).toContain("Bekreft matbestilling");
		expect(organizedEvent?.remainingSteps).toContainEqual({
			step: "practical",
			label: "Avklar praktisk informasjon med bedriften",
			dueDate: "2027-01-18",
		});
		expect(await colleague.caller.query(list, {})).toEqual({ total: 0, events: [] });
		expect(await colleague.caller.query(list, { event: "testbedrift" })).toMatchObject({
			total: 1,
		});
	});

	it("expects planning to be settled and a forecast to exist only once registration opens", async () => {
		const { t, intern, eventId } = await setupEvent();
		const listRemainingSteps = async (registrationOpens: number) => {
			await t.run((ctx) => ctx.db.patch(eventId, { published: true, registrationOpens }));
			const {
				events: [openEvent],
			} = await intern.caller.query(internal.assistant.eventTasks.list, {});
			return new Map(openEvent?.remainingSteps.map((step) => [step.step, step]));
		};
		const plannedSteps = await listRemainingSteps(Date.now() + 3 * DAY_MS);
		expect(plannedSteps.has("room")).toBe(true);
		expect(plannedSteps.get("promotion")?.label).not.toContain("prognosen");
		expect(plannedSteps.get("promotion")?.dueDate).toBeDefined();
		const openSteps = await listRemainingSteps(Date.now() - DAY_MS);
		const planning = ["company-contact", "room", "format"] as const;
		expect(planning.filter((step) => openSteps.has(step))).toEqual([]);
		expect(openSteps.get("promotion")?.label).toContain("prognosen");
		expect(openSteps.get("promotion")?.dueDate).toBeUndefined();
		expect(openSteps.has("helpers")).toBe(true);
	});
});

describe("articles", () => {
	async function setupArticle() {
		const { t } = await setup();
		return { t, editor: await setupMember(t, { role: "editor" }), id: await insertArticle(t) };
	}

	it("replaces text, and leaves the rest alone", async () => {
		const { t, editor, id } = await setupArticle();
		await t.run((ctx) => ctx.db.patch(id, { owner: "Kari", reviewedAt: 5 }));
		await editor.confirm(
			await editor.createProposal("resources.replaceText", {
				article: "Bedpres",
				oldText: "til 40",
				newText: "til <b>60</b> & litt til",
			}),
		);
		expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
			title: "Bedpres",
			tag: "Guider",
			icon: "book",
			gradient: "blue",
			owner: "Kari",
			reviewedAt: 5,
			published: true,
			content:
				'<h2>Før</h2><p>Bestill mat til &lt;b&gt;60&lt;/b&gt; &amp; litt til.</p><h2>Etter</h2><p>Se <a href="https://ifinavet.no/mat">listen</a>.</p>',
		});
	});

	it("never touches links or text that is there twice", async () => {
		const { t, editor } = await setupArticle();
		const replaceArticleText = (oldText: string) =>
			editor.getProblem("resources.replaceText", { article: "Bedpres", oldText, newText: "x" });
		expect(await replaceArticleText("https://ifinavet.no/mat")).toContain("Fant ikke teksten");
		await insertArticle(t, { title: "Dobbelt", content: "<p>mat</p><p>mat og mat</p>" });
		expect(
			await editor.getProblem("resources.replaceText", {
				article: "Dobbelt",
				oldText: "mat",
				newText: "x",
			}),
		).toContain("flere steder");
	});

	it("finds text with quotes however the editor saved it", async () => {
		const { t, editor } = await setupArticle();
		for (const [title, content] of [
			["Kodet", "<p>Si &quot;hei&quot; til&nbsp;Ola&#39;s gjest</p>"],
			["Rå", `<p>Si "hei" til Ola's gjest</p>`],
		] as const) {
			const id = await insertArticle(t, { title, content });
			await editor.confirm(
				await editor.createProposal("resources.replaceText", {
					article: title,
					oldText: `"hei" til Ola's`,
					newText: "hallo til Karis",
				}),
			);
			expect(await getArticleText(t, id)).toBe("<p>Si hallo til Karis gjest</p>");
		}
	});

	it("adds text under a heading or at the end", async () => {
		const { t, editor, id } = await setupArticle();
		const addArticleText = async (input: Input) =>
			editor.confirm(
				await editor.createProposal("resources.addText", { article: "Bedpres", ...input }),
			);
		await addArticleText({ heading: "før", text: "Husk **drikke**. <script>x</script>" });
		await addArticleText({ text: "Slutt." });
		const content = await getArticleText(t, id);
		expect(content).toContain("Husk <strong>drikke</strong>");
		expect(content).not.toContain("<script>");
		expect(content?.indexOf("drikke")).toBeLessThan(content?.indexOf("Etter") ?? 0);
		expect(content?.trim().endsWith("<p>Slutt.</p>")).toBe(true);
		expect(
			await editor.getProblem("resources.addText", {
				article: "Bedpres",
				heading: "Under",
				text: "x",
			}),
		).toContain("Før, Etter");
	});

	it("saves a new article as a draft", async () => {
		const { t, editor } = await setupArticle();
		await editor.confirm(
			await editor.createProposal("resources.create", {
				title: "Stand",
				excerpt: "Slik står du på stand",
				folder: "Guider",
				text: "## Før\n\nBook bord.",
			}),
		);
		const savedArticle = await t.run((ctx) => ctx.db.query("resources").order("desc").first());
		expect(savedArticle).toMatchObject({ title: "Stand", published: false });
		expect(savedArticle?.content).toContain("<h2>Før</h2>");
	});
});

describe("erasing", () => {
	it("goes with the conversation, and when it is old", async () => {
		const { t } = await setup();
		const leader = await setupMember(t, { position: "Leder" });
		const countProposals = async () =>
			(await t.run((ctx) => ctx.db.query("assistantProposals").collect())).length;
		const proposal = await leader.createProposal("boardMeetings.create", newMeeting);
		const { conversationId } = await leader.caller.mutation(internal.assistant.conversations.save, {
			questionId: "q1",
			question: "Lag et møte",
			answer: { text: "Her er forslaget.", sources: [], proposals: [proposal] },
		});
		await leader.createProposal("boardMeetings.create", newMeeting);

		vi.setSystemTime("2027-01-25T10:00:00Z");
		await leader.caller.mutation(internal.assistant.conversations.save, {
			conversationId,
			questionId: "q2",
			question: "Og nå?",
			answer: { text: "Ingenting nytt.", sources: [] },
		});
		vi.setSystemTime("2027-02-10T10:00:00Z");
		await t.mutation(internal.assistant.conversations.eraseExpired, {});
		expect(await leader.get(proposal)).not.toBeNull();
		expect(await countProposals()).toBe(1);

		await leader.caller.mutation(api.assistant.conversations.remove, { conversationId });
		expect(await countProposals()).toBe(0);
	});
});
