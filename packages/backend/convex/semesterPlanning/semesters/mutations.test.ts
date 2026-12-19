import { MIDGARD_URL } from "@workspace/shared/constants";
import { describe, expect, it } from "vitest";
import {
	activityFor,
	applicationById,
	asUser,
	DAY_IN_MS,
	grantRole,
	insertApplication,
	insertEvent,
	insertInternal,
	insertOrganizer,
	insertSemester,
	insertUser,
	refusalMessageFrom,
	seededProductId,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const mutations = api.semesterPlanning.semesters.mutations;
const queries = api.semesterPlanning.semesters.queries;

async function createEditor(t: TestBackend) {
	const editor = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, editor._id, "editor");
	await insertInternal(t, editor._id, "Bedriftskontakt");
	return asUser(t, editor);
}

async function listDates(t: TestBackend, semesterId: Id<"semesters">) {
	return t.run((ctx) =>
		ctx.db
			.query("semesterDates")
			.withIndex("by_semesterId_and_date", (q) => q.eq("semesterId", semesterId))
			.collect(),
	);
}

async function semesterById(t: TestBackend, semesterId: Id<"semesters">) {
	const semester = await t.run((ctx) => ctx.db.get(semesterId));
	if (!semester) throw new Error("Expected the semester to exist.");
	return semester;
}

describe("create", () => {
	it("creates an empty draft that copies settings from the latest semester, but no dates", async () => {
		const { t } = await setup();
		await insertSemester(t, {
			year: 2026,
			term: "autumn",
			infoText: "Velkommen",
			termsUrl: `${MIDGARD_URL}/vilkar`,
			defaultEventStartTime: "16:15",
			status: "closed",
		});
		await insertSemester(t, { year: 2026, term: "spring", infoText: "Gammel", status: "closed" });

		const semesterId = await (await createEditor(t)).mutation(mutations.create, {
			year: 2027,
			term: "spring",
		});

		const semester = await semesterById(t, semesterId);
		expect(semester).toMatchObject({
			year: 2027,
			term: "spring",
			status: "draft",
			infoText: "Velkommen",
			termsUrl: `${MIDGARD_URL}/vilkar`,
			defaultEventStartTime: "16:15",
		});
		expect(semester.firstDate).toBeUndefined();
		expect(semester.lastDate).toBeUndefined();
		expect(semester.applicationDeadline).toBeUndefined();
		expect(await listDates(t, semesterId)).toHaveLength(0);
	});

	it("refuses a semester that already exists", async () => {
		const { t } = await setup();
		await insertSemester(t, { year: 2027, term: "spring" });

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.create, { year: 2027, term: "spring" }),
		);
		expect(message).toBe("Våren 2027 finnes allerede.");
	});

	it("refuses internal members who are not editors", async () => {
		const { t } = await setup();
		const member = await insertUser(t, "medlem@ifinavet.no");
		await grantRole(t, member._id, "internal");

		const message = await refusalMessageFrom(
			asUser(t, member).mutation(mutations.create, { year: 2027, term: "spring" }),
		);
		expect(message).toContain("Unauthorized");
	});
});

describe("setRange", () => {
	it("generates the Tuesdays and Thursdays in the range", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, {
			status: "draft",
			firstDate: undefined,
			lastDate: undefined,
		});

		await (await createEditor(t)).mutation(mutations.setRange, {
			semesterId,
			firstDate: "2027-01-19",
			lastDate: "2027-05-06",
		});

		expect(await listDates(t, semesterId)).toHaveLength(32);
		expect(await semesterById(t, semesterId)).toMatchObject({
			firstDate: "2027-01-19",
			lastDate: "2027-05-06",
		});
	});

	it("keeps closed labels on dates that stay in the range", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft" });
		const editor = await createEditor(t);
		await editor.mutation(mutations.setRange, {
			semesterId,
			firstDate: "2027-01-19",
			lastDate: "2027-02-11",
		});
		const kickoff = (await listDates(t, semesterId)).find((date) => date.date === "2027-01-19");
		if (!kickoff) throw new Error("missing");
		await editor.mutation(mutations.setDateClosed, { dateId: kickoff._id, label: "Kickoff" });

		await editor.mutation(mutations.setRange, {
			semesterId,
			firstDate: "2027-01-19",
			lastDate: "2027-01-28",
		});

		const dates = await listDates(t, semesterId);
		expect(dates.map((date) => [date.date, date.closedLabel])).toEqual([
			["2027-01-19", "Kickoff"],
			["2027-01-21", undefined],
			["2027-01-26", undefined],
			["2027-01-28", undefined],
		]);
	});

	it("refuses to remove a date that a company has been given", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "open" });
		const editor = await createEditor(t);
		await editor.mutation(mutations.setRange, {
			semesterId,
			firstDate: "2027-01-19",
			lastDate: "2027-02-11",
		});
		await insertApplication(t, semesterId, { status: "offer_sent", assignedDate: "2027-02-09" });

		const message = await refusalMessageFrom(
			editor.mutation(mutations.setRange, {
				semesterId,
				firstDate: "2027-01-19",
				lastDate: "2027-01-31",
			}),
		);

		expect(message).toBe(
			"2027-02-09 er gitt til FJORDKODE AS. Flytt søknaden før du endrer perioden.",
		);
		expect(await listDates(t, semesterId)).toHaveLength(8);
	});

	it.each([
		[
			"an invalid date",
			"2027-02-30",
			"2027-05-06",
			"Første dato må være en gyldig dato (ÅÅÅÅ-MM-DD).",
		],
		["a reversed range", "2027-05-06", "2027-01-19", "Første dato må være før siste dato."],
		[
			"a range without Tuesdays or Thursdays",
			"2027-01-22",
			"2027-01-24",
			"Perioden har ingen tirsdager eller torsdager.",
		],
	])("refuses %s", async (_case, firstDate, lastDate, expected) => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft" });

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.setRange, { semesterId, firstDate, lastDate }),
		);
		expect(message).toBe(expected);
	});

	it("refuses changes to a closed semester", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "closed" });

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.setRange, {
				semesterId,
				firstDate: "2027-01-19",
				lastDate: "2027-05-06",
			}),
		);
		expect(message).toBe("Semesteret er stengt og kan ikke endres.");
	});
});

describe("setDateClosed", () => {
	async function withOneDate() {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "open" });
		const dateId = await t.run((ctx) =>
			ctx.db.insert("semesterDates", { semesterId, date: "2027-02-09" }),
		);
		return { t, semesterId, dateId, editor: await createEditor(t) };
	}

	it("closes a date with a reason and opens it again", async () => {
		const { t, dateId, editor } = await withOneDate();

		await editor.mutation(mutations.setDateClosed, { dateId, label: "  Internkveld " });
		expect((await t.run((ctx) => ctx.db.get(dateId)))?.closedLabel).toBe("Internkveld");

		await editor.mutation(mutations.setDateClosed, { dateId, label: null });
		expect((await t.run((ctx) => ctx.db.get(dateId)))?.closedLabel).toBeUndefined();
	});

	it("refuses to close a date that a company has been given", async () => {
		const { t, semesterId, dateId, editor } = await withOneDate();
		await insertApplication(t, semesterId, { status: "confirmed", assignedDate: "2027-02-09" });

		const message = await refusalMessageFrom(
			editor.mutation(mutations.setDateClosed, { dateId, label: "Påske" }),
		);
		expect(message).toBe("Datoen er gitt til FJORDKODE AS. Flytt søknaden først.");
	});

	it("allows closing a date held only by a withdrawn application", async () => {
		const { t, semesterId, dateId, editor } = await withOneDate();
		await insertApplication(t, semesterId, { status: "withdrawn", assignedDate: "2027-02-09" });

		await editor.mutation(mutations.setDateClosed, { dateId, label: "Påske" });
		expect((await t.run((ctx) => ctx.db.get(dateId)))?.closedLabel).toBe("Påske");
	});

	it("closes a date without a reason as an empty label", async () => {
		const { t, dateId, editor } = await withOneDate();

		await editor.mutation(mutations.setDateClosed, { dateId, label: "  " });
		expect((await t.run((ctx) => ctx.db.get(dateId)))?.closedLabel).toBe("");

		await editor.mutation(mutations.setDateClosed, { dateId, label: null });
		expect((await t.run((ctx) => ctx.db.get(dateId)))?.closedLabel).toBeUndefined();
	});

	it("changes the reason of a closed date", async () => {
		const { t, dateId, editor } = await withOneDate();

		await editor.mutation(mutations.setDateClosed, { dateId, label: "" });
		await editor.mutation(mutations.setDateClosed, { dateId, label: "Eksamen" });
		expect((await t.run((ctx) => ctx.db.get(dateId)))?.closedLabel).toBe("Eksamen");
	});

	it("refuses to close a date that a company has been given, even without a reason", async () => {
		const { t, semesterId, dateId, editor } = await withOneDate();
		await insertApplication(t, semesterId, { status: "confirmed", assignedDate: "2027-02-09" });

		const message = await refusalMessageFrom(
			editor.mutation(mutations.setDateClosed, { dateId, label: "" }),
		);
		expect(message).toBe("Datoen er gitt til FJORDKODE AS. Flytt søknaden først.");
	});
});

describe("updateSettings", () => {
	it("saves the deadline and start time, and clears a text with an empty string", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft", infoText: "Gammel tekst" });

		await (await createEditor(t)).mutation(mutations.updateSettings, {
			semesterId,
			applicationDeadline: "2026-12-04",
			infoText: "",
			defaultEventStartTime: "16:15",
		});

		const semester = await semesterById(t, semesterId);
		expect(semester.applicationDeadline).toBe("2026-12-04");
		expect(semester.infoText).toBeUndefined();
		expect(semester.defaultEventStartTime).toBe("16:15");
	});

	it("saves the confirmation email trimmed, and an empty one goes back to the default", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft" });
		const editor = await createEditor(t);

		await editor.mutation(mutations.updateSettings, {
			semesterId,
			confirmEmailSubject: "  Bekreft, {bedrift} ",
			confirmEmailText: " Hei!\n\nTakk. ",
		});
		expect(await semesterById(t, semesterId)).toMatchObject({
			confirmEmailSubject: "Bekreft, {bedrift}",
			confirmEmailText: "Hei!\n\nTakk.",
		});

		await editor.mutation(mutations.updateSettings, {
			semesterId,
			confirmEmailSubject: "",
			confirmEmailText: "",
		});
		const semester = await semesterById(t, semesterId);
		expect(semester.confirmEmailSubject).toBeUndefined();
		expect(semester.confirmEmailText).toBeUndefined();
	});

	it("copies the confirmation email to the next semester", async () => {
		const { t } = await setup();
		await insertSemester(t, {
			year: 2026,
			term: "autumn",
			status: "closed",
			confirmEmailSubject: "Emne",
			confirmEmailText: "Tekst",
		});

		const semesterId = await (await createEditor(t)).mutation(mutations.create, {
			year: 2027,
			term: "spring",
		});

		expect(await semesterById(t, semesterId)).toMatchObject({
			confirmEmailSubject: "Emne",
			confirmEmailText: "Tekst",
		});
	});

	it.each([
		[{ applicationDeadline: "4. desember" }, "Søknadsfristen må være en gyldig dato (ÅÅÅÅ-MM-DD)."],
		[{ termsUrl: "ikke en lenke" }, "Lenken til standardvilkårene er ugyldig."],
		[{ defaultEventStartTime: "9:00" }, "Starttiden må være et gyldig klokkeslett (TT:MM)."],
		[{ defaultEventStartTime: "25:00" }, "Starttiden må være et gyldig klokkeslett (TT:MM)."],
		[{ confirmEmailSubject: "x".repeat(151) }, "Emnet kan ha høyst 150 tegn."],
		[{ confirmEmailText: "x".repeat(3001) }, "Teksten kan ha høyst 3000 tegn."],
	])("refuses %o", async (settings, expected) => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft" });

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.updateSettings, { semesterId, ...settings }),
		);
		expect(message).toBe(expected);
	});
});

describe("setStatus", () => {
	it("refuses to open a semester without dates and a deadline", async () => {
		const { t } = await setup();
		const semesterId = await t.run((ctx) =>
			ctx.db.insert("semesters", { year: 2027, term: "spring", status: "draft" }),
		);

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.setStatus, { semesterId, status: "open" }),
		);
		expect(message).toBe("Sett første dato, siste dato og søknadsfrist før du åpner semesteret.");
	});

	it("refuses to open a semester where every date is closed", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft" });
		await t.run((ctx) =>
			ctx.db.insert("semesterDates", { semesterId, date: "2027-01-19", closedLabel: "Kickoff" }),
		);

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.setStatus, { semesterId, status: "open" }),
		);
		expect(message).toBe("Semesteret har ingen åpne datoer.");
	});

	it("opens a second semester while another is open, so companies can choose", async () => {
		const { t } = await setup();
		const autumn = await insertSemester(t, {
			year: 2026,
			term: "autumn",
			status: "open",
			lastDate: "2099-11-26",
		});
		const semesterId = await insertSemester(t, { status: "draft", lastDate: "2099-05-13" });
		await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: "2027-01-21" }));

		await (await createEditor(t)).mutation(mutations.setStatus, { semesterId, status: "open" });

		expect((await semesterById(t, autumn)).status).toBe("open");
		expect((await semesterById(t, semesterId)).status).toBe("open");
	});

	it("refuses to open a semester whose last date has passed", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, {
			year: 2020,
			firstDate: "2020-01-14",
			lastDate: "2020-05-14",
			status: "closed",
		});
		await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: "2020-01-14" }));

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.setStatus, { semesterId, status: "open" }),
		);
		expect(message).toBe("Semesteret er over og kan ikke åpnes.");
	});

	it("opens a ready semester", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft", lastDate: "2099-12-31" });
		await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: "2027-01-21" }));

		await (await createEditor(t)).mutation(mutations.setStatus, { semesterId, status: "open" });
		expect((await semesterById(t, semesterId)).status).toBe("open");
	});
});

describe("finalizePlan", () => {
	it("records who finalized the plan and keeps the first time", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { defaultEventStartTime: "16:15" });
		const editor = await createEditor(t);

		await editor.mutation(mutations.finalizePlan, { semesterId });
		const first = await semesterById(t, semesterId);
		await editor.mutation(mutations.finalizePlan, { semesterId });

		expect(first.planFinalizedAt).toBeDefined();
		expect(first.planFinalizedBy).toBeDefined();
		expect((await semesterById(t, semesterId)).planFinalizedAt).toBe(first.planFinalizedAt);
	});

	it("refuses members who are not editors", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { defaultEventStartTime: "16:15" });
		const member = await insertUser(t, "ola@ifinavet.no");
		await grantRole(t, member._id, "internal");

		const message = await refusalMessageFrom(
			asUser(t, member).mutation(mutations.finalizePlan, { semesterId }),
		);
		expect(message).toContain("Unauthorized");
		expect((await semesterById(t, semesterId)).planFinalizedAt).toBeUndefined();
	});

	it("is undone when an application needs an offer again, and by unfinalizePlan", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { defaultEventStartTime: "16:15" });
		await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: "2027-02-16" }));
		const applicationId = await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2027-02-09",
		});
		const editor = await createEditor(t);

		await editor.mutation(mutations.finalizePlan, { semesterId });
		await editor.mutation(api.semesterPlanning.applications.mutations.assignDate, {
			applicationId,
			date: "2027-02-16",
		});
		expect((await semesterById(t, semesterId)).planFinalizedAt).toBeUndefined();

		await t.run((ctx) => ctx.db.patch(applicationId, { status: "confirmed" }));
		await editor.mutation(mutations.finalizePlan, { semesterId });
		expect((await semesterById(t, semesterId)).planFinalizedBy).toBeDefined();
		await editor.mutation(mutations.unfinalizePlan, { semesterId });
		const semester = await semesterById(t, semesterId);
		expect([semester.planFinalizedAt, semester.planFinalizedBy]).toEqual([undefined, undefined]);
	});

	async function withConfirmedApplications() {
		const { t, companyId } = await setup();
		const [responsible, helper] = await Promise.all(
			["emil@ifinavet.no", "ida@ifinavet.no"].map(async (email) => {
				const user = await insertUser(t, email);
				await grantRole(t, user._id, "internal");
				return user;
			}),
		);
		const semesterId = await insertSemester(t, { defaultEventStartTime: "16:15" });
		const applicationId = await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2027-02-09",
			// The org.nr. of the fixture's company profile, «Testbedrift».
			orgNumber: "123456789",
			registry: {
				name: "TESTBEDRIFT AS",
				organizationForm: { code: "AS", description: "Aksjeselskap" },
				fetchedAt: Date.now(),
			},
			responsibleUserId: responsible._id,
			helperUserIds: [helper._id],
		});
		// FJORDKODE AS has no company profile.
		await insertApplication(t, semesterId, { status: "confirmed", assignedDate: "2027-02-11" });
		await insertApplication(t, semesterId, { status: "declined" });
		return {
			t,
			companyId,
			semesterId,
			applicationId,
			responsible,
			helper,
			editor: await createEditor(t),
		};
	}

	async function listEvents(t: TestBackend) {
		return t.run((ctx) => ctx.db.query("events").collect());
	}

	it("creates a draft event for each confirmed application, and names companies without a profile", async () => {
		const { t, companyId, semesterId, applicationId, responsible, helper, editor } =
			await withConfirmedApplications();

		const result = await editor.mutation(mutations.finalizePlan, { semesterId });

		expect(result).toEqual({ created: 1, missingProfile: ["FJORDKODE AS"], waiting: 0 });
		const [event] = await listEvents(t);
		expect(event).toMatchObject({
			hostingCompany: companyId,
			published: false,
			eventStart: Date.parse("2027-02-09T15:15:00Z"),
		});
		expect((await applicationById(t, applicationId)).eventId).toBe(event?._id);
		const organizers = await t.run((ctx) => ctx.db.query("eventOrganizers").collect());
		// The hand-picked team is kept; the last medhjelper is proposed.
		expect(organizers.map((row) => [row.userId, row.role]).slice(0, 2)).toEqual([
			[responsible._id, "hovedansvarlig"],
			[helper._id, "medhjelper"],
		]);
		expect(organizers).toHaveLength(3);
		const [linked] = await activityFor(t, applicationId);
		expect(linked).toMatchObject({
			type: "event_linked",
			actorUserId: (await semesterById(t, semesterId)).planFinalizedBy,
		});
	});

	it("creates the events while applications wait for an offer or an answer, and keeps the plan open", async () => {
		const { t, semesterId, applicationId, editor } = await withConfirmedApplications();
		for (const status of ["applied", "offer_sent", "new_date_requested"] as const) {
			await insertApplication(t, semesterId, { status });
		}

		const result = await editor.mutation(mutations.finalizePlan, { semesterId });

		expect(result).toEqual({ created: 1, missingProfile: ["FJORDKODE AS"], waiting: 3 });
		expect((await applicationById(t, applicationId)).eventId).toBeDefined();
		expect(await listEvents(t)).toHaveLength(1);
		const semester = await semesterById(t, semesterId);
		expect([semester.planFinalizedAt, semester.planFinalizedBy]).toEqual([undefined, undefined]);
	});

	it("reopens a finished plan when an application has come in since", async () => {
		const { t, semesterId, editor } = await withConfirmedApplications();
		await editor.mutation(mutations.finalizePlan, { semesterId });
		expect((await semesterById(t, semesterId)).planFinalizedAt).toBeDefined();
		await insertApplication(t, semesterId, { status: "applied" });

		const result = await editor.mutation(mutations.finalizePlan, { semesterId });

		expect(result.waiting).toBe(1);
		const semester = await semesterById(t, semesterId);
		expect([semester.planFinalizedAt, semester.planFinalizedBy]).toEqual([undefined, undefined]);
	});

	it("proposes a Navet team for applications without one, least loaded first", async () => {
		const { t, companyId, semesterId, applicationId, responsible, helper, editor } =
			await withConfirmedApplications();
		await t.run((ctx) =>
			ctx.db.patch(applicationId, { responsibleUserId: undefined, helperUserIds: undefined }),
		);
		// Emil already organizes an event in the semester, so he is picked last.
		const otherEventId = await insertEvent(t, companyId, {
			eventStart: Date.parse("2027-03-02T15:15:00Z"),
		});
		await insertOrganizer(t, otherEventId, responsible._id);

		await editor.mutation(mutations.finalizePlan, { semesterId });

		const { eventId, responsibleUserId, helperUserIds } = await applicationById(t, applicationId);
		expect(helperUserIds).toHaveLength(2);
		expect(responsibleUserId).toBe(helper._id);
		expect(helperUserIds?.at(-1)).toBe(responsible._id);
		const organizers = await t.run((ctx) =>
			ctx.db
				.query("eventOrganizers")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId as Id<"events">))
				.collect(),
		);
		expect(organizers.map((row) => row.role).sort()).toEqual([
			"hovedansvarlig",
			"medhjelper",
			"medhjelper",
		]);
	});

	it("is safe to repeat, and moves a draft whose date changed", async () => {
		const { t, semesterId, applicationId, editor } = await withConfirmedApplications();
		await editor.mutation(mutations.finalizePlan, { semesterId });

		const again = await editor.mutation(mutations.finalizePlan, { semesterId });
		expect(again.created).toBe(0);

		await editor.mutation(mutations.unfinalizePlan, { semesterId });
		await t.run((ctx) => ctx.db.patch(applicationId, { assignedDate: "2027-02-16" }));
		await editor.mutation(mutations.finalizePlan, { semesterId });

		const events = await listEvents(t);
		expect(events).toHaveLength(1);
		expect(events[0]?.eventStart).toBe(Date.parse("2027-02-16T15:15:00Z"));
	});

	it("refuses without a start time for events, and makes nothing", async () => {
		const { t, semesterId, editor } = await withConfirmedApplications();
		await t.run((ctx) => ctx.db.patch(semesterId, { defaultEventStartTime: undefined }));

		const message = await refusalMessageFrom(
			editor.mutation(mutations.finalizePlan, { semesterId }),
		);
		expect(message).toBe("Sett starttid for arrangementer i innstillingene først.");
		expect(await listEvents(t)).toHaveLength(0);
	});

	it("refuses the whole run with the company's name when an event cannot be made", async () => {
		const { t, semesterId, applicationId, responsible, editor } = await withConfirmedApplications();
		await t.run((ctx) =>
			ctx.db.patch(applicationId, { helperUserIds: [responsible._id, responsible._id] }),
		);

		const message = await refusalMessageFrom(
			editor.mutation(mutations.finalizePlan, { semesterId }),
		);
		expect(message).toBe("TESTBEDRIFT AS: Samme person er valgt som medhjelper to ganger.");
		expect((await semesterById(t, semesterId)).planFinalizedAt).toBeUndefined();
	});
});

describe("rolloverSemesters (rollover cron)", () => {
	const rolloverSemesters = internal.semesterPlanning.semesters.mutations.rolloverSemesters;

	async function listTerms(t: TestBackend, ids: Id<"semesters">[]) {
		const semesters = await Promise.all(ids.map((id) => semesterById(t, id)));
		return semesters.map((semester) => [semester.year, semester.term]);
	}

	it("creates next semester as an empty draft with inherited settings", async () => {
		const { t } = await setup();
		await insertSemester(t, {
			year: 2026,
			term: "autumn",
			status: "open",
			termsUrl: `${MIDGARD_URL}/vilkar`,
		});

		const result = await t.mutation(rolloverSemesters, {
			now: Date.parse("2026-09-23T10:00:00Z"),
		});

		expect(result.closedSemesters).toBe(0);
		expect(result.createdSemesterIds).toHaveLength(1);
		const created = await semesterById(t, result.createdSemesterIds[0] as Id<"semesters">);
		expect(created).toMatchObject({
			year: 2027,
			term: "spring",
			status: "draft",
			termsUrl: `${MIDGARD_URL}/vilkar`,
		});
		expect(created.firstDate).toBeUndefined();
		expect(created.applicationDeadline).toBeUndefined();
		expect(await listDates(t, created._id)).toHaveLength(0);
	});

	it("also creates the running semester when it is missing", async () => {
		const { t } = await setup();

		const result = await t.mutation(rolloverSemesters, {
			now: Date.parse("2026-09-28T10:00:00Z"),
		});

		expect(await listTerms(t, result.createdSemesterIds)).toEqual([
			[2026, "autumn"],
			[2027, "spring"],
		]);
	});

	it("is idempotent: running twice creates the semesters once", async () => {
		const { t } = await setup();
		const now = Date.parse("2026-09-23T10:00:00Z");

		await t.mutation(rolloverSemesters, { now });
		const second = await t.mutation(rolloverSemesters, { now });

		expect(second.createdSemesterIds).toEqual([]);
		expect(await t.run((ctx) => ctx.db.query("semesters").collect())).toHaveLength(2);
	});

	it("uses the Oslo day: 31 July 23:30 in Oslo is still spring, so autumn comes next", async () => {
		const { t } = await setup();

		const result = await t.mutation(rolloverSemesters, {
			now: Date.parse("2026-07-31T21:30:00Z"),
		});

		expect(await listTerms(t, result.createdSemesterIds)).toEqual([
			[2026, "spring"],
			[2026, "autumn"],
		]);
	});

	it("uses the Oslo day: 1 August 00:30 in Oslo is autumn, so spring comes next", async () => {
		const { t } = await setup();

		const result = await t.mutation(rolloverSemesters, {
			now: Date.parse("2026-07-31T22:30:00Z"),
		});

		expect(await listTerms(t, result.createdSemesterIds)).toEqual([
			[2026, "autumn"],
			[2027, "spring"],
		]);
	});

	it("closes open semesters whose last date has passed, and nothing else", async () => {
		const { t } = await setup();
		const finishedId = await insertSemester(t, {
			year: 2026,
			term: "spring",
			status: "open",
			lastDate: "2026-05-14",
		});
		const runningId = await insertSemester(t, {
			year: 2026,
			term: "autumn",
			status: "open",
			lastDate: "2026-11-26",
		});
		const draftId = await insertSemester(t, {
			year: 2025,
			term: "autumn",
			status: "draft",
			lastDate: "2025-11-27",
		});

		const result = await t.mutation(rolloverSemesters, {
			now: Date.parse("2026-09-23T10:00:00Z"),
		});

		expect(result.closedSemesters).toBe(1);
		expect((await semesterById(t, finishedId)).status).toBe("closed");
		expect((await semesterById(t, runningId)).status).toBe("open");
		expect((await semesterById(t, draftId)).status).toBe("draft");
	});

	it("never opens a semester", async () => {
		const { t } = await setup();
		await t.mutation(rolloverSemesters, { now: Date.parse("2026-09-23T10:00:00Z") });

		const open = await t.run((ctx) =>
			ctx.db
				.query("semesters")
				.withIndex("by_status", (q) => q.eq("status", "open"))
				.collect(),
		);
		expect(open).toHaveLength(0);
	});
});

describe("deleteSemester", () => {
	/** A draft semester with one of each thing that belongs to it, and one other semester. */
	async function semesterWithEverything(t: TestBackend, companyId: Id<"companies">) {
		const semesterId = await insertSemester(t, { status: "draft" });
		const otherId = await insertSemester(t, { year: 2027, term: "autumn", status: "draft" });
		const applicationId = await insertApplication(t, semesterId, { status: "offer_sent" });
		const otherApplicationId = await insertApplication(t, otherId);
		const eventId = await insertEvent(t, companyId);
		const editor = await insertUser(t, "ola@ifinavet.no");
		await t.run(async (ctx) => {
			await ctx.db.insert("semesterDates", { semesterId, date: "2027-02-09" });
			await ctx.db.insert("semesterDates", { semesterId: otherId, date: "2027-09-07" });
			await ctx.db.insert("semesterPlanEvents", { semesterId, eventId, addedBy: editor._id });
			await ctx.db.insert("companyApplicationOffers", {
				applicationId,
				date: "2027-02-09",
				productId: await seededProductId(ctx, "regularEvent"),
				maxStudents: 40,
				linkToken: "offer-token",
				sentAt: Date.now(),
				sentBy: editor._id,
				status: "pending",
			});
			await ctx.db.insert("companyApplicationActivity", {
				applicationId,
				type: "submitted",
				actor: "company",
			});
			const pendingId = await ctx.db.insert("pendingCompanyApplications", {
				semesterId,
				submissionId: "pending-abcdef",
				form: {
					orgNumber: "924773189",
					contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no", phone: "+4741234567" },
					productId: await seededProductId(ctx, "regularEvent"),
					minStudents: 25,
					maxStudents: 40,
					description: "Presentasjon og kodeoppgave.",
					availableDates: ["2027-02-09"],
					venue: "campus",
					wantsToUseEscape: "unsure",
					foodAndDrinks: false,
					foodPurchasedBy: "undecided",
					billing: { email: "faktura@fjordkode.no" },
					targetDegrees: [],
					targetStudyPrograms: [],
					consent: true,
				},
				registry: {
					name: "FJORDKODE AS",
					organizationForm: { code: "AS", description: "Aksjeselskap" },
					fetchedAt: Date.now(),
				},
				submittedAt: Date.now(),
			});
			await ctx.db.insert("companyApplicationConfirmations", {
				pendingId,
				tokenHash: "hash",
				expiresAt: Date.now() + DAY_IN_MS,
			});
		});
		return { semesterId, otherId, applicationId, otherApplicationId, eventId };
	}

	async function rowsFor(t: TestBackend) {
		return t.run(async (ctx) => ({
			semesters: (await ctx.db.query("semesters").take(10)).length,
			dates: (await ctx.db.query("semesterDates").take(10)).length,
			planEvents: (await ctx.db.query("semesterPlanEvents").take(10)).length,
			applications: (await ctx.db.query("companyApplications").take(10)).length,
			offers: (await ctx.db.query("companyApplicationOffers").take(10)).length,
			activity: (await ctx.db.query("companyApplicationActivity").take(10)).length,
			pending: (await ctx.db.query("pendingCompanyApplications").take(10)).length,
			links: (await ctx.db.query("companyApplicationConfirmations").take(10)).length,
			events: (await ctx.db.query("events").take(10)).length,
		}));
	}

	it("deletes the semester and everything in it, and leaves other semesters and events alone", async () => {
		const { t, companyId } = await setup();
		const { semesterId } = await semesterWithEverything(t, companyId);

		const result = await (await createEditor(t)).mutation(mutations.deleteSemester, { semesterId });

		expect(result).toEqual({ applications: 1 });
		expect(await rowsFor(t)).toEqual({
			semesters: 1,
			dates: 1,
			planEvents: 0,
			applications: 1,
			offers: 0,
			activity: 0,
			pending: 0,
			links: 0,
			events: 1,
		});
	});

	it("refuses an open semester", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "open" });

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.deleteSemester, { semesterId }),
		);

		expect(message).toBe("Steng semesteret for søknader før du sletter det.");
		expect(await semesterById(t, semesterId)).toBeTruthy();
	});

	it("refuses while an event made from the plan exists, and deletes once it is gone", async () => {
		const { t, companyId } = await setup();
		const { semesterId, applicationId, eventId } = await semesterWithEverything(t, companyId);
		await t.run((ctx) => ctx.db.patch(applicationId, { eventId }));
		const editor = await createEditor(t);

		const message = await refusalMessageFrom(
			editor.mutation(mutations.deleteSemester, { semesterId }),
		);
		expect(message).toBe("FJORDKODE AS har et arrangement fra planen. Slett arrangementet først.");
		expect((await rowsFor(t)).applications).toBe(2);

		await t.run((ctx) => ctx.db.delete(eventId));
		await editor.mutation(mutations.deleteSemester, { semesterId });
		expect((await rowsFor(t)).semesters).toBe(1);
	});

	it("refuses a semester with an invoiced application", async () => {
		const { t, companyId } = await setup();
		const { semesterId, applicationId } = await semesterWithEverything(t, companyId);
		await t.run((ctx) =>
			ctx.db.insert("invoices", {
				source: { kind: "companyApplication", applicationId },
				sourceKey: `companyApplication:${applicationId}`,
				serviceAt: Date.now(),
				status: "pending",
			}),
		);

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.deleteSemester, { semesterId }),
		);

		expect(message).toBe("FJORDKODE AS er fakturert, så semesteret kan ikke slettes.");
		expect((await rowsFor(t)).semesters).toBe(2);
	});

	it("refuses a semester too big to delete in one go, and keeps all of it", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft" });
		await t.run(async (ctx) => {
			for (let day = 0; day <= 2000; day++) {
				await ctx.db.insert("semesterDates", { semesterId, date: `2027-01-${day}` });
			}
		});

		const message = await refusalMessageFrom(
			(await createEditor(t)).mutation(mutations.deleteSemester, { semesterId }),
		);

		expect(message).toBe("Semesteret er for stort til å slettes herfra.");
		expect(await listDates(t, semesterId)).toHaveLength(2001);
	});

	it("refuses members who are not editors", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft" });
		const member = await insertUser(t, "per@ifinavet.no");
		await grantRole(t, member._id, "internal");

		await expect(
			asUser(t, member).mutation(mutations.deleteSemester, { semesterId }),
		).rejects.toThrow();
		expect(await semesterById(t, semesterId)).toBeTruthy();
	});
});

describe("queries", () => {
	it("listOpenForApplications returns only open dates and needs no login", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "open", infoText: "Hei" });
		// The information text is no longer shown to companies, so it is left out.
		await t.run(async (ctx) => {
			await ctx.db.insert("semesterDates", {
				semesterId,
				date: "2027-01-19",
				closedLabel: "Kickoff",
			});
			await ctx.db.insert("semesterDates", { semesterId, date: "2027-01-21" });
		});
		await insertApplication(t, semesterId, { assignedDate: "2027-01-21", status: "confirmed" });

		const [open] = await t.query(queries.listOpenForApplications, {});

		expect(open).toEqual({
			_id: semesterId,
			year: 2027,
			term: "spring",
			applicationDeadline: "2026-12-04",
			dates: ["2027-01-21"],
		});
	});

	it("listOpenForApplications leaves out an open semester without a deadline", async () => {
		const { t } = await setup();
		await insertSemester(t, { status: "open", applicationDeadline: undefined });

		expect(await t.query(queries.listOpenForApplications, {})).toEqual([]);
	});

	it("listOpenForApplications lists the open semesters earliest first, with their open dates", async () => {
		const { t } = await setup();
		const spring = await insertSemester(t, { status: "open" });
		const autumn = await insertSemester(t, {
			year: 2026,
			term: "autumn",
			applicationDeadline: "2026-06-01",
			status: "open",
		});
		await insertSemester(t, { year: 2027, term: "autumn", status: "draft" });
		await t.run(async (ctx) => {
			await ctx.db.insert("semesterDates", { semesterId: spring, date: "2027-01-21" });
			await ctx.db.insert("semesterDates", { semesterId: autumn, date: "2026-09-29" });
			await ctx.db.insert("semesterDates", {
				semesterId: autumn,
				date: "2026-10-01",
				closedLabel: "",
			});
		});

		const open = await t.query(queries.listOpenForApplications, {});

		expect(open.map((semester) => [semester._id, semester.dates])).toEqual([
			[autumn, ["2026-09-29"]],
			[spring, ["2027-01-21"]],
		]);
	});

	it("listOpenForApplications leaves out drafts and semesters past a hard deadline", async () => {
		const { t } = await setup();
		await insertSemester(t, { status: "draft" });
		const passed = await insertSemester(t, {
			year: 2026,
			term: "autumn",
			status: "open",
			applicationDeadline: "2020-01-01",
			hardDeadline: true,
		});

		expect(await t.query(queries.listOpenForApplications, {})).toEqual([]);

		await t.run((ctx) => ctx.db.patch(passed, { hardDeadline: false }));
		expect(await t.query(queries.listOpenForApplications, {})).toHaveLength(1);
	});

	it("list and get require an internal member", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t);

		expect(await refusalMessageFrom(t.query(queries.list, {}))).toContain("innlogget");
		expect(await refusalMessageFrom(t.query(queries.get, { semesterId }))).toContain("innlogget");

		const member = await insertUser(t, "medlem@ifinavet.no");
		await grantRole(t, member._id, "internal");
		const { semester, dates, finalizedByName } = await asUser(t, member).query(queries.get, {
			semesterId,
		});
		expect(semester._id).toBe(semesterId);
		expect(dates).toEqual([]);
		expect(finalizedByName).toBeNull();
	});

	it("get names who finished the plan", async () => {
		const { t } = await setup();
		const member = await insertUser(t, "medlem@ifinavet.no", {
			firstName: "Emil",
			lastName: "Moe",
		});
		await grantRole(t, member._id, "internal");
		const semesterId = await insertSemester(t, {
			planFinalizedAt: Date.now(),
			planFinalizedBy: member._id,
		});

		const { finalizedByName } = await asUser(t, member).query(queries.get, { semesterId });
		expect(finalizedByName).toBe("Emil Moe");
	});

	it("list sorts autumn after spring in the same year", async () => {
		const { t } = await setup();
		await insertSemester(t, { year: 2026, term: "spring" });
		await insertSemester(t, { year: 2026, term: "autumn" });
		await insertSemester(t, { year: 2027, term: "spring" });
		const member = await insertUser(t, "medlem@ifinavet.no");
		await grantRole(t, member._id, "internal");

		const semesters = await asUser(t, member).query(queries.list, {});
		expect(semesters.map((semester) => `${semester.term} ${semester.year}`)).toEqual([
			"spring 2027",
			"autumn 2026",
			"spring 2026",
		]);
	});
});

describe("setTermsFile", () => {
	async function storeFile(t: TestBackend, type: string) {
		return await t.run((ctx) => ctx.storage.store(new Blob(["%PDF-1.7"], { type })));
	}

	it("shows an uploaded PDF in Hugin instead of the old link, and a new semester inherits it", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, {
			year: 2027,
			term: "spring",
			status: "open",
			applicationDeadline: "2099-01-01",
			termsUrl: `${MIDGARD_URL}/vilkar`,
		});
		const fileId = await storeFile(t, "application/pdf");
		const editor = await createEditor(t);

		await editor.mutation(mutations.setTermsFile, { semesterId, fileId });

		const [open] = await t.query(queries.listOpenForApplications, {});
		expect(open?.termsUrl).toMatch(new RegExp(`/bestill-bedpres/vilkar/${semesterId}$`));
		expect(await t.query(queries.terms, { semesterId })).toMatchObject({ name: "Våren 2027" });

		const nextId = await editor.mutation(mutations.create, { year: 2027, term: "autumn" });
		expect((await semesterById(t, nextId)).termsFileId).toBe(fileId);

		await editor.mutation(mutations.setTermsFile, { semesterId, fileId: null });
		expect(await t.query(queries.terms, { semesterId })).toBeNull();
		const [withLink] = await t.query(queries.listOpenForApplications, {});
		expect(withLink?.termsUrl).toBe(`${MIDGARD_URL}/vilkar`);
	});

	it("refuses a file over the size limit", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "draft" });
		const fileId = await t.run((ctx) =>
			ctx.storage.store(
				new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: "application/pdf" }),
			),
		);

		expect(
			await refusalMessageFrom(
				(await createEditor(t)).mutation(mutations.setTermsFile, { semesterId, fileId }),
			),
		).toBe("Standardvilkårene må være en PDF på høyst 10 MB.");
		expect((await semesterById(t, semesterId)).termsFileId).toBeUndefined();
	});
});
