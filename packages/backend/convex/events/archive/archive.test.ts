import type { EventArchive } from "@workspace/shared/events/archive";
import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	grantRole,
	insertEvent,
	insertOrganizer,
	insertRegistration,
	insertStudent,
	insertUser,
	setup,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { refreshEventStats } from "../../engagement/stats";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const PAST = Date.parse("2016-09-15T14:15:00Z");
const archiveApi = api.events.archive;
const LOGO = btoa("logo");

type ArchiveEvent = EventArchive["events"][number];

const buildAnswers = (count: number): ArchiveEvent["answers"] =>
	Array.from({ length: count }, (_, index) => ({
		submittedAt: PAST + DAY_MS + index,
		data: {
			satisfaction: 4,
			want_to_work: index % 2 ? "nei" : "ja",
			word_of_mouth: ["Ifinavet.no"],
			toughts: `Lærte mye ${index}`,
		},
	}));

const buildArchivedEvent = (overrides: Partial<ArchiveEvent> = {}): ArchiveEvent => ({
	key: "2016-09-15:Fjordkode",
	eventStart: PAST,
	title: "Bedriftspresentasjon med Fjordkode",
	company: "Fjordkode",
	registered: 60,
	attended: 46,
	answers: buildAnswers(6),
	...overrides,
});

const buildArchive = (overrides: Partial<EventArchive> = {}): EventArchive => ({
	companies: [
		{ name: "Fjordkode", registryName: "FJORDKODE AS", orgNumber: 923609016, logo: LOGO },
	],
	events: [buildArchivedEvent()],
	feedback: [],
	...overrides,
});

async function setupArchive() {
	const { t, companyId } = await setup();
	const user = await insertUser(t, "admin@example.test");
	await grantRole(t, user._id, "admin");
	const admin = asUser(t, user);
	const importArchive = (archive: unknown) =>
		admin.action(archiveApi.import.importArchive, { archive });
	const removeArchive = async () => {
		await admin.mutation(archiveApi.remove.removeArchive, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
	};
	const countRows = () =>
		t.run(async (ctx) => {
			const count = async (table: "events" | "companies" | "companyLogos" | "semesters") =>
				(await ctx.db.query(table).collect()).length;
			return {
				events: await count("events"),
				companies: await count("companies"),
				logos: await count("companyLogos"),
				semesters: await count("semesters"),
				files: (await ctx.db.system.query("_storage").collect()).length,
				campaigns: (await ctx.db.query("feedbackCampaigns").collect()).length,
				reports: (await ctx.db.query("feedbackReports").collect()).length,
				answers: (await ctx.db.query("feedbackReportAnswers").collect()).length,
				responses: (await ctx.db.query("formResponses").collect()).length,
				stats: (await ctx.db.query("eventStats").collect()).length,
			};
		});
	const findArchivedEvent = () =>
		t.run(async (ctx) => {
			const event = await ctx.db
				.query("events")
				.withIndex("by_importKey", (q) => q.gt("importKey", ""))
				.first();
			if (!event) throw new Error("Missing archived event");
			return event;
		});
	return { t, companyId, admin, importArchive, removeArchive, countRows, findArchivedEvent };
}

async function insertOwnFeedback(
	t: Awaited<ReturnType<typeof setup>>["t"],
	eventId: Id<"events">,
	{ status, answered }: { status: "open" | "closed" | "cancelled"; answered: boolean },
) {
	await t.run(async (ctx) => {
		const campaignId = await ctx.db.insert("feedbackCampaigns", {
			eventId,
			status,
			opensAt: PAST,
			closesAt: PAST + DAY_MS,
			generation: 1,
		});
		if (answered) await ctx.db.insert("formResponses", { campaignId, submittedAt: PAST, data: {} });
	});
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

describe("event archive access", () => {
	it.each(["editor", "internal", null] as const)("refuses the role %s", async (role) => {
		const { t, countRows } = await setupArchive();
		const user = await insertUser(t, "other@example.test");
		if (role) await grantRole(t, user._id, role);
		const client = asUser(t, user);
		const rows = await countRows();
		await expect(
			client.action(archiveApi.import.importArchive, { archive: buildArchive() }),
		).rejects.toThrow();
		await expect(client.mutation(archiveApi.remove.removeArchive, {})).rejects.toThrow();
		await expect(client.query(archiveApi.helper.getStatus, {})).rejects.toThrow();
		expect(await countRows()).toEqual(rows);
	});

	it("refuses a visitor without a login", async () => {
		const { t } = await setupArchive();
		await expect(
			t.action(archiveApi.import.importArchive, { archive: buildArchive() }),
		).rejects.toThrow();
		await expect(t.mutation(archiveApi.remove.removeArchive, {})).rejects.toThrow();
	});
});

describe("event archive import", () => {
	it("adds the event with its company, turnout, semester and feedback", async () => {
		const { t, admin, importArchive, findArchivedEvent } = await setupArchive();
		expect(await importArchive(buildArchive())).toEqual({
			added: 1,
			attached: 0,
			kept: 0,
			missing: [],
		});
		const event = await findArchivedEvent();
		expect(event).toMatchObject({
			published: true,
			feedbackEnabled: false,
			remindersEnabled: false,
			importedTurnout: { registered: 60, attended: 46 },
		});
		await t.run(async (ctx) => {
			expect(await ctx.db.get(event.hostingCompany)).toMatchObject({
				name: "Fjordkode",
				orgNumber: 923609016,
			});
			expect(event.semesterId && (await ctx.db.get(event.semesterId))).toMatchObject({
				year: 2016,
				status: "closed",
			});
			const [report] = await ctx.db.query("feedbackReports").collect();
			expect(report).toMatchObject({
				status: "approved",
				companyName: "Fjordkode",
				totalResponses: 6,
			});
			expect((await ctx.db.query("eventStats").collect())[0]).toMatchObject({
				registered: 60,
				showedUp: 46,
				noShows: 14,
				attendanceRecorded: true,
			});
		});
		expect(await admin.query(archiveApi.helper.getStatus, {})).toEqual({
			events: 1,
			companies: 1,
			feedback: 1,
		});
	});

	it("adds nothing the second time", async () => {
		const { importArchive, countRows } = await setupArchive();
		await importArchive(buildArchive());
		const rows = await countRows();
		expect(await importArchive(buildArchive())).toMatchObject({ added: 0, attached: 0, kept: 1 });
		expect(await countRows()).toEqual(rows);
	});

	it("keeps the turnout unknown when nobody counted", async () => {
		const { t, importArchive } = await setupArchive();
		await importArchive(
			buildArchive({
				events: [buildArchivedEvent({ registered: undefined, attended: undefined, answers: [] })],
			}),
		);
		const [stats] = await t.run((ctx) => ctx.db.query("eventStats").collect());
		expect(stats).toMatchObject({ registered: 0, showedUp: 0, attendanceRecorded: false });
		expect(await t.run((ctx) => ctx.db.query("feedbackCampaigns").collect())).toEqual([]);
	});

	it("uses the company already registered with the same organization number", async () => {
		const { t, companyId, importArchive, findArchivedEvent, countRows } = await setupArchive();
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: 923609016 }));
		await importArchive(buildArchive());
		expect((await findArchivedEvent()).hostingCompany).toBe(companyId);
		expect(await countRows()).toMatchObject({ companies: 1, logos: 1, files: 1 });
	});

	it.each([
		{
			name: "a company nobody knows",
			archive: buildArchive({ companies: [] }),
			message: "Fjordkode",
		},
		{
			name: "an event that is not held",
			archive: buildArchive({ events: [buildArchivedEvent({ eventStart: NOW + DAY_MS })] }),
			message: "Bare arrangementer som er holdt",
		},
		{
			name: "a rating out of range",
			archive: buildArchive({
				events: [
					buildArchivedEvent({ answers: [{ submittedAt: PAST, data: { satisfaction: 6 } }] }),
				],
			}),
			message: "Velg en verdi fra 1 til 5",
		},
		{ name: "another file", archive: { rows: [] }, message: "Invalid input" },
	])("refuses $name and stores nothing", async ({ archive, message }) => {
		const { importArchive, countRows } = await setupArchive();
		const rows = await countRows();
		await expect(importArchive(archive)).rejects.toThrow(message);
		expect(await countRows()).toEqual(rows);
	});
});

describe("feedback for registered events", () => {
	const title = "Bedriftspresentasjon med Testbedrift";
	const feedback = [
		{ key: "form:1", eventStart: PAST - 60 * 60 * 1000, title, answers: buildAnswers(5) },
	];

	it("joins the event on the same day with the same title", async () => {
		const { t, companyId, importArchive } = await setupArchive();
		const eventId = await insertEvent(t, companyId, { eventStart: PAST, title: `${title} ` });
		expect(await importArchive(buildArchive({ events: [], feedback }))).toMatchObject({
			attached: 1,
			missing: [],
		});
		const [report] = await t.run((ctx) => ctx.db.query("feedbackReports").collect());
		expect(report).toMatchObject({ eventId, totalResponses: 5 });
		expect((await t.run((ctx) => ctx.db.get(eventId)))?.importKey).toBeUndefined();
	});

	it("joins the company's own event that day instead of adding a copy", async () => {
		const { t, companyId, importArchive, countRows } = await setupArchive();
		await insertEvent(t, companyId, { eventStart: PAST });
		const events = [buildArchivedEvent({ company: "Testbedrift" })];
		expect(await importArchive(buildArchive({ companies: [], events }))).toMatchObject({
			added: 0,
			attached: 1,
		});
		expect(await countRows()).toMatchObject({ events: 1, campaigns: 1 });
	});

	it.each([
		{ name: "answers", campaign: { status: "closed", answered: true } as const, outcome: "kept" },
		{
			name: "an open form",
			campaign: { status: "open", answered: false } as const,
			outcome: "kept",
		},
		{
			name: "a cancelled form",
			campaign: { status: "cancelled", answered: false } as const,
			outcome: "attached",
		},
	])("is $outcome for an event with $name", async ({ campaign, outcome }) => {
		const { t, companyId, importArchive } = await setupArchive();
		const eventId = await insertEvent(t, companyId, { eventStart: PAST, title });
		await insertOwnFeedback(t, eventId, campaign);
		expect(await importArchive(buildArchive({ events: [], feedback }))).toMatchObject({
			[outcome]: 1,
		});
	});

	it("never joins a draft", async () => {
		const { t, companyId, importArchive } = await setupArchive();
		await insertEvent(t, companyId, { eventStart: PAST, title, published: false });
		expect(await importArchive(buildArchive({ events: [], feedback }))).toMatchObject({
			missing: ["form:1"],
		});
	});

	it("reports the key when no event matches", async () => {
		const { importArchive } = await setupArchive();
		expect(await importArchive(buildArchive({ events: [], feedback }))).toMatchObject({
			missing: ["form:1"],
		});
	});
});

describe("figures from before the import", () => {
	const OWN_EVENT_START = Date.parse("2026-10-06T14:15:00Z");

	it("stay the same for the company's own events, listings and people", async () => {
		const { t, companyId, admin, importArchive } = await setupArchive();
		const student = await insertUser(t, "student@example.test");
		await insertStudent(t, student._id);
		const eventId = await insertEvent(t, companyId, {
			eventStart: OWN_EVENT_START,
			registrationOpens: OWN_EVENT_START - 7 * DAY_MS,
			participationLimit: 30,
		});
		await insertRegistration(t, eventId, student._id, "registered", OWN_EVENT_START - DAY_MS);
		await t.run((ctx) => refreshEventStats(ctx, eventId));
		const loadFigures = async () => {
			const args = { now: NOW };
			const [events, attendance, students, companies, revenue] = await Promise.all([
				admin.query(api.engagement.insight.events, args),
				admin.query(api.engagement.insight.attendanceDetail, args),
				admin.query(api.engagement.insight.students, args),
				admin.query(api.engagement.insight.companies, args),
				admin.query(api.engagement.insight.revenue, args),
			]);
			return {
				attendance,
				revenue,
				students: { ...students, feedback: null },
				events: events.filter(({ isArchived }) => !isArchived),
				companies: companies.companies
					.filter((company) => company.companyId === companyId)
					.map((company) => ({ ...company, feedback: null })),
			};
		};
		const figures = await loadFigures();
		expect(figures.events).toHaveLength(1);
		const [ownEvent] = await t.run((ctx) => ctx.db.query("events").collect());

		await importArchive(
			buildArchive({
				events: [buildArchivedEvent(), buildArchivedEvent({ key: "own", company: "Testbedrift" })],
			}),
		);
		expect(await loadFigures()).toEqual(figures);
		expect(await t.run((ctx) => ctx.db.get(eventId))).toEqual(ownEvent);
		expect(await admin.query(api.engagement.insight.events, { now: NOW })).toHaveLength(3);
	});
});

describe("event archive removal", () => {
	it("restores every table, and the file can be imported again", async () => {
		const { t, companyId, importArchive, removeArchive, countRows } = await setupArchive();
		await insertEvent(t, companyId, { eventStart: PAST, title: "Egen kveld" });
		const rows = await countRows();
		const events = Array.from({ length: 30 }, (_, index) =>
			buildArchivedEvent({ key: `event:${index}`, eventStart: PAST + index * DAY_MS }),
		);
		const archive = buildArchive({
			events,
			feedback: [
				{ key: "form:1", eventStart: PAST, title: "Egen kveld", answers: buildAnswers(3) },
			],
		});
		expect(await importArchive(archive)).toMatchObject({ added: 30, attached: 1 });
		await removeArchive();
		expect(await countRows()).toEqual(rows);
		expect(await importArchive(archive)).toMatchObject({ added: 30, attached: 1 });
	});

	it("keeps rows somebody has started to use", async () => {
		const { t, admin, importArchive, removeArchive, findArchivedEvent, countRows } =
			await setupArchive();
		await importArchive(buildArchive());
		const event = await findArchivedEvent();
		const organizer = await insertUser(t, "organizer@example.test");
		await insertOrganizer(t, event._id, organizer._id);
		await removeArchive();
		expect(await countRows()).toMatchObject({
			events: 1,
			companies: 2,
			semesters: 1,
			campaigns: 0,
		});
		expect((await t.run((ctx) => ctx.db.get(event._id)))?.importKey).toBeUndefined();
		const [figures] = await admin.query(api.engagement.insight.events, { now: NOW });
		expect(figures).toMatchObject({ isArchived: true, showedUp: 46 });
	});
});

describe("archived events outside the archive page", () => {
	it("are hidden from students", async () => {
		const { t, admin, importArchive, findArchivedEvent } = await setupArchive();
		await importArchive(buildArchive());
		const { _id: identifier } = await findArchivedEvent();
		const student = asUser(t, await insertUser(t, "student@example.test"));
		await expect(student.query(api.events.queries.getEvent, { identifier })).rejects.toThrow(
			"Arrangementet ble ikke funnet.",
		);
		expect(await admin.query(api.events.queries.getEvent, { identifier })).toMatchObject({
			importedTurnout: { registered: 60, attended: 46 },
		});
	});

	it("are in the company's history with the answers", async () => {
		const { companyId, admin, importArchive } = await setupArchive();
		await importArchive(
			buildArchive({ companies: [], events: [buildArchivedEvent({ company: "Testbedrift" })] }),
		);
		const history = JSON.stringify(
			await admin.query(api.companies.history.getHistory, { companyId }),
		);
		expect(history).toContain("Fra Navets arkiv");
		expect(history).toContain("Tilbakemeldinger: Bedriftspresentasjon med Fjordkode");
		expect(history).toContain("Siste svar");
	});

	it("have no form delivery", async () => {
		const { admin, importArchive, findArchivedEvent } = await setupArchive();
		await importArchive(buildArchive());
		const { _id: eventId } = await findArchivedEvent();
		expect(
			await admin.query(api.feedback.delivery.status.getEventFeedbackDelivery, { eventId }),
		).toBeNull();
	});
});
