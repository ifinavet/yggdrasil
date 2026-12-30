import { EVENT_CHECKLIST } from "@workspace/shared/events/checklist";
import { NO_POSITION } from "@workspace/shared/organization/position";
import { convertOsloDateTime, DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertDocument, setupIntern } from "../../test/assistant";
import {
	asUser,
	getRefusalMessage,
	insertEvent,
	insertInternal,
	insertOrganizer,
	insertSemester,
	insertUser,
	type SemesterOverrides,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { TOOL_READERS } from "./reportAccess";
import { TOPICS } from "./suggestionTopics";
import { buildConversationTitle } from "./turns";

const { list } = api.assistant.suggestions;

const MID_SEMESTER = "2026-10-14";
const ROUTINE = "Hvordan holder jeg en bedpres?";
const PRICE = "Hva koster en bedriftspresentasjon?";
const IDEA = "Hvordan kan vi få flere studenter på arrangementene?";
const PROGRAMS = "Hvilke studieprogram hadde lavest oppmøte høsten 2026?";
const RESULTS = "Hvordan gikk arrangementene høsten 2026?";
const FUTURE_EVENTS = "Hvilke arrangementer har vi fremover?";

const ALL_STEPS = EVENT_CHECKLIST.flatMap(({ steps }) => steps.map(({ id }) => id));
const COMPLETE_TEXTS = { teaser: "Kort", description: "Lang" };

const setDay = (day: string) => vi.setSystemTime(convertOsloDateTime(day, "12:00"));

type Intern = Awaited<ReturnType<typeof setupIntern>>;

const insertTurn = (
	{ t, user }: Pick<Intern, "t" | "user">,
	question: string,
	tools?: string[],
	updatedAt = Date.now(),
) =>
	t.run(async (ctx) => {
		const conversationId = await ctx.db.insert("assistantConversations", {
			userId: user._id,
			title: buildConversationTitle(question),
			updatedAt,
		});
		await ctx.db.insert("assistantTurns", {
			conversationId,
			question,
			answer: {
				text: "Svar.",
				sources: [],
				toolCalls: tools?.map((name, index) => ({ id: String(index), name })),
			},
		});
	});

async function insertOwnEvent(
	{ t, companyId, user }: Intern,
	title: string,
	day: string,
	overrides: Parameters<typeof insertEvent>[2] = {},
) {
	const eventStart = convertOsloDateTime(day, "16:15");
	const eventId = await insertEvent(t, companyId, {
		title,
		eventStart,
		registrationOpens: eventStart - 14 * DAY_MS,
		...overrides,
	});
	await insertOrganizer(t, eventId, user._id);
	return eventId;
}

const insertReport = (
	{ t }: Intern,
	eventId: Id<"events">,
	{ status = "approved", totalResponses = 5 }: Partial<Doc<"feedbackReports">> = {},
) =>
	t.run(async (ctx) => {
		const campaignId = await ctx.db.insert("feedbackCampaigns", {
			eventId,
			status: "closed",
			opensAt: 1,
			closesAt: 2,
			generation: 1,
		});
		await ctx.db.insert("feedbackReports", {
			campaignId,
			eventId,
			eventTitle: "Holdt",
			eventStart: 1,
			companyName: "Testbedrift",
			recipientEmail: "kontakt@testbedrift.no",
			status,
			questions: [],
			totalResponses,
			buildCursor: null,
			revision: 0,
			retentionAt: Date.now() + DAY_MS,
		});
	});

async function insertMeeting({ t }: Intern, date: string, isCancelled = false) {
	await t.run(async (ctx) => {
		await ctx.db.insert("boardMeetingSettings", {
			firstDate: "2026-09-01",
			lastDate: "2026-12-15",
			intervalWeeks: 2,
			time: "07:30",
			room: "Awk",
			noticeDays: 7,
			channel: { id: "C1", name: "styret" },
			template: { id: "D1", name: "Mal" },
		});
		await ctx.db.insert("boardMeetings", {
			date,
			time: "07:30",
			room: "Awk",
			cancelled: isCancelled || undefined,
		});
	});
}

beforeEach(() => {
	vi.useFakeTimers();
	setDay(MID_SEMESTER);
});
afterEach(() => {
	vi.useRealTimers();
});

describe("suggestions", () => {
	it("refuses people who are not internals", async () => {
		const { t } = await setup();
		const student = await insertUser(t, "student@student.no");
		expect(await getRefusalMessage(asUser(t, student).query(list, { now: Date.now() }))).toContain(
			"Unauthorized",
		);
		await expect(t.query(list, { now: Date.now() })).rejects.toThrow("Unauthorized");
	});

	it("gives an intern without any data three questions", async () => {
		const { intern } = await setupIntern();
		expect(await intern.query(list, { now: Date.now() })).toEqual([IDEA, ROUTINE, PRICE]);
	});

	it.each([
		["2026-08-09", [IDEA, ROUTINE, PRICE]],
		["2026-07-01", ["Hvordan gikk arrangementene våren 2026?", ROUTINE, PRICE]],
		["2026-12-15", [IDEA, ROUTINE, PRICE]],
		["2026-12-16", [RESULTS, ROUTINE, PRICE]],
		["2027-01-14", [RESULTS, ROUTINE, PRICE]],
		["2027-01-15", [IDEA, ROUTINE, PRICE]],
	])("semester results on %s", async (day, questions) => {
		setDay(day);
		const { intern } = await setupIntern();
		expect(await intern.query(list, { now: Date.now() })).toEqual(questions);
	});
});

describe("event suggestions", () => {
	const HELD_QUESTION = "Hva gjenstår etter «Bedpres»?";
	const UPCOMING_QUESTION = "Hva gjenstår før «Bedpres»?";
	const REGISTRATION_QUESTION = "Hvor mange er påmeldt til «Bedpres»?";
	const allDone = { ...COMPLETE_TEXTS, completedChecklistSteps: ALL_STEPS };

	it.each<[string, string, Parameters<typeof insertEvent>[2], string]>([
		["overdue steps", "2026-10-20", {}, UPCOMING_QUESTION],
		["steps with time left", "2026-12-10", {}, UPCOMING_QUESTION],
		["finished checklist, open registration", "2026-10-20", allDone, REGISTRATION_QUESTION],
		["external event", "2026-10-20", { ...allDone, externalEvent: true }, IDEA],
		["follow-up", "2026-10-13", {}, HELD_QUESTION],
		["finished checklist, held", "2026-10-13", allDone, IDEA],
		["follow-up deadline passed", "2026-09-01", {}, IDEA],
		["held long ago", "2026-06-01", {}, IDEA],
	])("%s", async (_name, day, overrides, question) => {
		const context = await setupIntern();
		await insertOwnEvent(context, "Bedpres", day, overrides);
		expect((await context.intern.query(list, { now: Date.now() }))[0]).toBe(question);
	});

	it("offers the next event when the first is asked about", async () => {
		const context = await setupIntern();
		await insertOwnEvent(context, "Første", "2026-10-20");
		await insertOwnEvent(context, "Andre", "2026-10-22");
		const first = await context.intern.query(list, { now: Date.now() });
		expect(first[0]).toBe("Hva gjenstår før «Første»?");
		expect(first.join()).not.toContain("Andre");
		await insertTurn(context, "Hva gjenstår før «Første»?");
		expect((await context.intern.query(list, { now: Date.now() }))[0]).toBe(
			"Hva gjenstår før «Andre»?",
		);
	});

	it("leaves out events other people are responsible for", async () => {
		const context = await setupIntern();
		const colleague = await insertUser(context.t, "kollega@ifinavet.no");
		await insertOwnEvent({ ...context, user: colleague }, "Bedpres", "2026-10-20");
		const questions = await context.intern.query(list, { now: Date.now() });
		expect(questions.join()).not.toContain("Bedpres");
		expect(questions).toContain(FUTURE_EVENTS);
	});

	it.each<[string, Partial<Doc<"feedbackReports">>, boolean]>([
		["a finished report", {}, true],
		["a report being built", { status: "building" }, false],
		["a report without answers", { totalResponses: 0 }, false],
	])("%s", async (_name, report, isShown) => {
		const context = await setupIntern();
		const eventId = await insertOwnEvent(context, "Bedpres", "2026-10-01", allDone);
		await insertReport(context, eventId, report);
		const questions = await context.intern.query(list, { now: Date.now() });
		expect(questions.includes("Hva syntes studentene om «Bedpres»?")).toBe(isShown);
	});

	it("asks about the newest event with a finished report", async () => {
		const context = await setupIntern();
		const eventId = await insertOwnEvent(context, "Eldre", "2026-09-25", allDone);
		await insertReport(context, eventId);
		await insertOwnEvent(context, "Nyere", "2026-10-05", allDone);
		expect((await context.intern.query(list, { now: Date.now() }))[0]).toBe(
			"Hva syntes studentene om «Eldre»?",
		);
	});

	it("does not count drafts as coming events", async () => {
		const { t, companyId, intern } = await setupIntern();
		await insertEvent(t, companyId, { published: false });
		expect(await intern.query(list, { now: Date.now() })).not.toContain(FUTURE_EVENTS);
	});
});

describe("semester plan suggestions", () => {
	const CONTACT = "Hvilke bedrifter bør vi kontakte før våren 2027?";
	const DEADLINE = "Hvilke bedrifter bør vi kontakte før søknadsfristen 4. desember?";
	const DATES = "Hvilke datoer er ledige våren 2027?";

	it.each<[string, SemesterOverrides | null, string]>([
		["no semester", null, CONTACT],
		["draft", { status: "draft" }, CONTACT],
		["open", {}, DEADLINE],
		[
			"open on the last day",
			{ applicationDeadline: MID_SEMESTER },
			"Hvilke bedrifter bør vi kontakte før søknadsfristen 14. oktober?",
		],
		["open without a deadline", { applicationDeadline: undefined }, CONTACT],
		["closed", { status: "closed" }, DATES],
		["deadline passed", { applicationDeadline: "2026-10-13" }, DATES],
		["finished plan", { planFinalizedAt: 1 }, "Hvordan ser planen for våren 2027 ut?"],
	])("%s", async (_name, semester, question) => {
		const { t, user, intern } = await setupIntern();
		await insertInternal(t, user._id, NO_POSITION, { semesterPlanAccess: true });
		if (semester) await insertSemester(t, semester);
		expect((await intern.query(list, { now: Date.now() }))[0]).toBe(question);
	});

	it("needs access to the plan", async () => {
		const { t, user, intern } = await setupIntern();
		await insertInternal(t, user._id, NO_POSITION);
		await insertSemester(t);
		expect(await intern.query(list, { now: Date.now() })).toEqual([IDEA, ROUTINE, PRICE]);
	});
});

describe("board suggestions", () => {
	it.each([
		["notice sent", "2026-10-20", "Økonomiansvarlig", false, 0],
		["notice later", "2026-10-30", "Økonomiansvarlig", false, 1],
		["cancelled", "2026-10-20", "Økonomiansvarlig", true, -1],
		["not on the board", "2026-10-20", NO_POSITION, false, -1],
		["planner outside the board", "2026-10-20", NO_POSITION, false, -1, true],
	])("%s", async (_name, date, position, isCancelled, index, semesterPlanAccess = false) => {
		const context = await setupIntern();
		await insertInternal(context.t, context.user._id, position, {
			semesterPlanAccess,
		});
		await insertMeeting(context, date, isCancelled);
		const questions = await context.intern.query(list, { now: Date.now() });
		expect(questions.findIndex((question) => question.startsWith("Hvem er referent"))).toBe(index);
	});

	it("asks about the position without naming it", async () => {
		const { t, user, intern } = await setupIntern();
		await insertInternal(t, user._id, "Økonomiansvarlig");
		const questions = await intern.query(list, { now: Date.now() });
		expect(questions).toContain("Hva har jeg ansvar for i vervet mitt?");
		expect(questions.join().toLowerCase()).not.toContain("økonomiansvarlig");
	});

	it.each([
		["member", false, "Hva gjør gruppen min?"],
		["leader", true, "Hva har jeg ansvar for som gruppeleder?"],
	])("group %s", async (_name, isLeader, question) => {
		const { t, user, intern } = await setupIntern();
		const groupId = await t.run((ctx) =>
			ctx.db.insert("internalGroups", {
				name: "Webgruppen",
				description: "",
				...(isLeader && { leader: user._id }),
			}),
		);
		await insertInternal(t, user._id, NO_POSITION, { groupId });
		expect(await intern.query(list, { now: Date.now() })).toContain(question);
	});

	it.each([
		["cancelled", [true], false],
		["cancelled and replaced", [true, undefined], true],
		["held", [undefined], true],
		["not in the plan", [], true],
	])("minutes of a meeting %s", async (_name, cancellations, isShown) => {
		const { t, intern } = await setupIntern();
		const date = "2026-10-06";
		await insertDocument(t, date, "Vedtak", { meetingDate: date });
		await t.run(async (ctx) => {
			for (const cancelled of cancellations)
				await ctx.db.insert("boardMeetings", { date, time: "07:30", room: "Awk", cancelled });
		});
		const questions = await intern.query(list, { now: Date.now() });
		expect(questions.includes("Hva ble vedtatt på styremøtet 6. oktober 2026?")).toBe(isShown);
	});

	it("names the latest meeting that has been held", async () => {
		const { t, intern } = await setupIntern();
		for (const meetingDate of ["2026-09-22", "2026-10-06", MID_SEMESTER, "2026-10-20"])
			await insertDocument(t, meetingDate, "Vedtak", { meetingDate });
		await insertDocument(t, "avlyst", "Agenda", { meetingDate: "2026-10-12" });
		await t.run((ctx) =>
			ctx.db.insert("boardMeetings", {
				date: "2026-10-12",
				time: "07:30",
				room: "Awk",
				cancelled: true,
			}),
		);
		await insertDocument(t, "uten dato", "Vedtak", { modifiedAt: Date.now() });
		await insertDocument(t, "uten tekst", "", { meetingDate: "2026-10-13", hasText: false });
		expect(await intern.query(list, { now: Date.now() })).toContain(
			"Hva ble vedtatt på styremøtet 6. oktober 2026?",
		);
	});
});

describe("earlier conversations", () => {
	it("replaces questions already asked", async () => {
		const context = await setupIntern();
		await insertTurn(context, IDEA);
		await insertTurn(context, ROUTINE);
		expect(await context.intern.query(list, { now: Date.now() })).toEqual([PRICE]);
	});

	it("offers the next question about the same subject", async () => {
		setDay("2026-12-20");
		const context = await setupIntern();
		await insertTurn(context, RESULTS);
		expect(await context.intern.query(list, { now: Date.now() })).toEqual([
			PROGRAMS,
			ROUTINE,
			PRICE,
		]);
	});

	it("moves subjects the user asks about first", async () => {
		const context = await setupIntern();
		await insertTurn(context, "Hvem er Testbedrift?", ["get_companies"]);
		expect(await context.intern.query(list, { now: Date.now() })).toEqual([PRICE, IDEA, ROUTINE]);
	});

	it("keeps what is due before familiar subjects", async () => {
		const context = await setupIntern();
		await insertOwnEvent(context, "Bedpres", "2026-10-20");
		await insertTurn(context, "Hvem er Testbedrift?", ["get_companies"]);
		expect((await context.intern.query(list, { now: Date.now() })).slice(0, 2)).toEqual([
			"Hva gjenstår før «Bedpres»?",
			PRICE,
		]);
	});

	it("ignores other people's conversations", async () => {
		const context = await setupIntern();
		const colleague = await insertUser(context.t, "kollega@ifinavet.no");
		await insertTurn({ t: context.t, user: colleague }, IDEA, ["get_companies"]);
		expect(await context.intern.query(list, { now: Date.now() })).toEqual([IDEA, ROUTINE, PRICE]);
	});

	it("remembers questions behind many newer conversations", async () => {
		const context = await setupIntern();
		await insertTurn(context, IDEA, undefined, 1);
		for (let index = 0; index < 20; index++) await insertTurn(context, `Spørsmål ${index}`);
		expect(await context.intern.query(list, { now: Date.now() })).toEqual([ROUTINE, PRICE]);
	});

	it("remembers questions with a long event title", async () => {
		const context = await setupIntern();
		const title = "Workshop i kunstig intelligens ".repeat(5).trim();
		await insertOwnEvent(context, title, "2026-10-20");
		const question = `Hva gjenstår før «${title}»?`;
		expect(await context.intern.query(list, { now: Date.now() })).toContain(question);
		await insertTurn(context, question);
		expect(await context.intern.query(list, { now: Date.now() })).not.toContain(question);
	});

	it("knows every tool the subjects list", () => {
		const tools = TOPICS.flatMap((topic) => topic.tools);
		expect(tools.filter((name) => !TOOL_READERS.has(name))).toEqual([]);
	});
});
