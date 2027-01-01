import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	insertApplication,
	insertEvent,
	insertInternal,
	insertMember,
	insertRegistration,
	insertSemester,
	insertUser,
	setup,
	type TestBackend,
	type TestUser,
} from "../../test/fixtures";
import { eventProduct } from "../../test/products";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";

const FALL_EVENT_START = new Date(2026, 8, 8, 16, 15).getTime();

async function insertOrganizerWithRole(
	t: TestBackend,
	eventId: Id<"events">,
	userId: Id<"users">,
	role: Doc<"eventOrganizers">["role"],
) {
	await t.run((ctx) => ctx.db.insert("eventOrganizers", { eventId, userId, role }));
}

async function insertCampaign(
	t: TestBackend,
	eventId: Id<"events">,
	status: Doc<"feedbackCampaigns">["status"],
) {
	return t.run((ctx) =>
		ctx.db.insert("feedbackCampaigns", {
			eventId,
			status,
			opensAt: FALL_EVENT_START,
			closesAt: FALL_EVENT_START,
			generation: 1,
		}),
	);
}

async function insertReport(
	t: TestBackend,
	eventId: Id<"events">,
	campaignId: Id<"feedbackCampaigns">,
	fields: Pick<Doc<"feedbackReports">, "status"> &
		Partial<Pick<Doc<"feedbackReports">, "deliveryStatus">>,
) {
	await t.run((ctx) =>
		ctx.db.insert("feedbackReports", {
			campaignId,
			eventId,
			eventTitle: "Testarrangement",
			eventStart: FALL_EVENT_START,
			companyName: "Testbedrift",
			recipientEmail: "bedrift@example.com",
			questions: [],
			totalResponses: 0,
			buildCursor: null,
			revision: 0,
			retentionAt: FALL_EVENT_START,
			...fields,
		}),
	);
}

async function insertInternalUser(t: TestBackend, email: string) {
	const user = await insertMember(t, "internal", email);
	return user;
}

function fetchOverview(t: TestBackend, user: TestUser) {
	return asUser(t, user).query(api.events.queries.getAll, { semester: "høst", year: 2026 });
}

describe("getAll", () => {
	it("refuses callers who are not signed in", async () => {
		const { t } = await setup();

		await expect(
			t.query(api.events.queries.getAll, { semester: "høst", year: 2026 }),
		).rejects.toThrow();
	});

	it("refuses signed-in users without an internal role", async () => {
		const { t } = await setup();
		const student = await insertUser(t, "student@example.com");

		expect(await getRefusalMessage(fetchOverview(t, student))).toContain("Unauthorized");
	});

	it("returns only events in the requested semester, sorted by start", async () => {
		const { t, companyId } = await setup();
		const viewer = await insertInternalUser(t, "intern@example.com");
		await insertEvent(t, companyId, { title: "Senere", eventStart: FALL_EVENT_START + 1000 });
		await insertEvent(t, companyId, { title: "Først", eventStart: FALL_EVENT_START });
		await insertEvent(t, companyId, { title: "Vår", eventStart: new Date(2026, 2, 1).getTime() });

		const overview = await fetchOverview(t, viewer);

		expect(overview.map((event) => event.title)).toEqual(["Først", "Senere"]);
	});

	it("includes events on the last days of the semester in Oslo time", async () => {
		const { t, companyId } = await setup();
		const viewer = await insertInternalUser(t, "intern@example.com");
		await insertEvent(t, companyId, {
			title: "Første høstdag",
			eventStart: Date.parse("2026-07-31T22:30:00Z"),
		});
		await insertEvent(t, companyId, {
			title: "Nyttårsaften",
			eventStart: Date.parse("2026-12-31T20:00:00Z"),
		});
		await insertEvent(t, companyId, {
			title: "Siste vårdag",
			eventStart: Date.parse("2026-07-31T18:00:00Z"),
		});
		await insertEvent(t, companyId, {
			title: "Nyttårsdag",
			eventStart: Date.parse("2026-12-31T23:30:00Z"),
		});

		const autumn = await fetchOverview(t, viewer);
		const spring = await asUser(t, viewer).query(api.events.queries.getAll, {
			semester: "vår",
			year: 2026,
		});

		expect(autumn.map((event) => event.title)).toEqual(["Første høstdag", "Nyttårsaften"]);
		expect(spring.map((event) => event.title)).toEqual(["Siste vårdag"]);
	});

	it("includes unpublished events, company name and logo url", async () => {
		const { t, companyId } = await setup();
		const viewer = await insertInternalUser(t, "intern@example.com");
		await insertEvent(t, companyId, { eventStart: FALL_EVENT_START, published: false });

		const [event] = await fetchOverview(t, viewer);

		expect(event?.published).toBe(false);
		expect(event?.companyName).toBe("Testbedrift");
		expect(event?.companyLogoUrl).toEqual(expect.stringContaining("http"));
	});

	it("counts registered and pending as registered, and waitlist separately", async () => {
		const { t, companyId } = await setup();
		const viewer = await insertInternalUser(t, "intern@example.com");
		const eventId = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START });
		const statuses = ["registered", "pending", "waitlist", "waitlist"] as const;
		for (const [index, status] of statuses.entries()) {
			const student = await insertUser(t, `student${index}@example.com`);
			await insertRegistration(t, eventId, student._id, status);
		}

		const [event] = await fetchOverview(t, viewer);

		expect(event?.registeredCount).toBe(2);
		expect(event?.waitlistCount).toBe(2);
	});

	it("names the lead organizer and the viewer's own role", async () => {
		const { t, companyId } = await setup();
		const viewer = await insertInternalUser(t, "intern@example.com");
		const lead = await insertUser(t, "lead@example.com", {
			firstName: "Daniel",
			lastName: "Brunvoll",
		});
		const helped = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START });
		const led = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START + 1 });
		const unstaffedEventId = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START + 2 });
		await insertOrganizerWithRole(t, helped, lead._id, "hovedansvarlig");
		await insertOrganizerWithRole(t, helped, viewer._id, "medhjelper");
		await insertOrganizerWithRole(t, led, viewer._id, "hovedansvarlig");

		const overview = await fetchOverview(t, viewer);
		const eventById = new Map(overview.map((event) => [event._id, event]));

		expect(eventById.get(helped)).toMatchObject({
			leadName: "Daniel Brunvoll",
			viewerRole: "medhjelper",
			myRole: "medhjelper",
		});
		expect(eventById.get(led)).toMatchObject({
			leadName: "Test Testesen",
			viewerRole: "hovedansvarlig",
		});
		expect(eventById.get(unstaffedEventId)).toMatchObject({
			leadName: null,
			viewerRole: null,
			myRole: null,
		});
	});

	it("reports open and scheduled feedback campaigns", async () => {
		const { t, companyId } = await setup();
		const viewer = await insertInternalUser(t, "intern@example.com");
		const open = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START });
		const scheduled = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START + 1 });
		const closed = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START + 2 });
		await insertCampaign(t, open, "open");
		await insertCampaign(t, scheduled, "scheduled");
		await insertCampaign(t, closed, "closed");

		const overview = await fetchOverview(t, viewer);

		expect(overview.map((event) => event.feedbackStatus)).toEqual(["open", "scheduled", null]);
	});

	it("shows draft and delivered reports to organizers", async () => {
		const { t, companyId } = await setup();
		const viewer = await insertInternalUser(t, "intern@example.com");
		const draft = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START });
		const delivered = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START + 1 });
		for (const eventId of [draft, delivered]) {
			await insertOrganizerWithRole(t, eventId, viewer._id, "medhjelper");
		}
		await insertReport(t, draft, await insertCampaign(t, draft, "closed"), { status: "draft" });
		await insertReport(t, delivered, await insertCampaign(t, delivered, "closed"), {
			status: "approved",
			deliveryStatus: "delivered",
		});

		const overview = await fetchOverview(t, viewer);

		expect(overview.map((event) => event.feedbackStatus)).toEqual(["draft", "delivered"]);
	});

	it("shows report status to internals who do not organize the event", async () => {
		const { t, companyId } = await setup();
		const viewer = await insertInternalUser(t, "intern@example.com");
		const eventId = await insertEvent(t, companyId, { eventStart: FALL_EVENT_START });
		await insertReport(t, eventId, await insertCampaign(t, eventId, "closed"), { status: "draft" });

		const [event] = await fetchOverview(t, viewer);

		expect(event?.feedbackStatus).toBe("draft");
	});
});

describe("getPossibleSemesters", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it.each([
		{
			name: "new year without events",
			now: "2027-01-01T12:00:00Z",
			events: ["2026-09-08"],
			years: [2026, 2027],
		},
		{
			name: "new year in Oslo before UTC",
			now: "2026-12-31T23:30:00Z",
			events: ["2026-09-08"],
			years: [2026, 2027],
		},
		{
			name: "years between events",
			now: "2026-10-01T12:00:00Z",
			events: ["2024-09-08", "2026-09-08"],
			years: [2024, 2025, 2026],
		},
		{
			name: "events next year",
			now: "2026-12-01T12:00:00Z",
			events: ["2026-09-08", "2027-02-02"],
			years: [2026, 2027],
		},
		{
			name: "only events next year",
			now: "2026-12-01T12:00:00Z",
			events: ["2027-02-02"],
			years: [2026, 2027],
		},
		{ name: "no events", now: "2027-01-01T12:00:00Z", events: [], years: [2027] },
	])("$name", async ({ now, events, years }) => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.parse(now));
		const { t, companyId } = await setup();
		for (const day of events) {
			await insertEvent(t, companyId, { eventStart: Date.parse(`${day}T14:15:00Z`) });
		}

		expect(await t.query(api.events.queries.getPossibleSemesters)).toEqual(
			years.flatMap((year) => [
				{ year, semester: "vår" },
				{ year, semester: "høst" },
			]),
		);
	});
});

describe("event queries hosting company data", () => {
	it("getUpcoming returns the hosting company name and logo url", async () => {
		const { t, companyId } = await setup();
		await insertEvent(t, companyId, { eventStart: Date.now() + 60_000 });

		const [event] = await t.query(api.events.queries.getUpcoming, { n: 3 });

		expect(event.hostingCompanyName).toBe("Testbedrift");
		expect(event.hostingCompanyLogoUrl).toMatch(/^http/);
	});

	it("getCurrentSemester returns the hosting company logo url for every event", async () => {
		const { t, companyId } = await setup();
		await insertEvent(t, companyId, { eventStart: Date.now() + 60_000 });

		const monthlyEvents = await t.query(api.events.queries.getCurrentSemester, {
			isExternal: false,
		});
		const events = Object.values(monthlyEvents).flat();

		expect(events.length).toBeGreaterThan(0);
		for (const event of events) {
			expect(event.hostingCompanyName).toBe("Testbedrift");
			expect(event.hostingCompanyLogoUrl).toMatch(/^http/);
		}
	});

	it("getEvent returns the hosting company description and logo url", async () => {
		const { t, companyId } = await setup();
		await t.run(async (ctx) => {
			await ctx.db.patch(companyId, { description: "<p>Om bedriften</p>" });
		});
		const eventId = await insertEvent(t, companyId, { eventStart: Date.now() + 60_000 });

		const event = await t.query(api.events.queries.getEvent, { identifier: eventId });

		expect(event.hostingCompanyName).toBe("Testbedrift");
		expect(event.hostingCompanyDescription).toBe("<p>Om bedriften</p>");
		expect(event.hostingCompanyLogoUrl).toMatch(/^http/);
	});

	it("keeps the event of a deleted company open, without the company", async () => {
		const { t, companyId } = await setup();
		const user = await insertMember(t, "admin", "admin@example.com");
		const eventId = await insertEvent(t, companyId, { eventStart: Date.now() + 60_000 });

		await asUser(t, user).mutation(api.companies.mutations.remove, { id: companyId });

		const [upcoming] = await t.query(api.events.queries.getUpcoming, { n: 3 });
		expect(upcoming).toMatchObject({ _id: eventId, hostingCompanyName: "Ukjent" });
		const event = await t.query(api.events.queries.getEvent, { identifier: eventId });
		expect(event).toMatchObject({
			hostingCompanyName: "Ukjent",
			hostingCompanyDescription: "",
			hostingCompanyLogoUrl: null,
		});
	});

	it("getUpcoming returns a null logo url when the company has no stored logo", async () => {
		const { t, companyId } = await setup();
		await t.run(async (ctx) => {
			const company = await ctx.db.get(companyId);
			if (!company) throw new Error("missing company");
			await ctx.db.delete(company.logo);
		});
		await insertEvent(t, companyId, { eventStart: Date.now() + 60_000 });

		const [event] = await t.query(api.events.queries.getUpcoming, { n: 3 });

		expect(event.hostingCompanyLogoUrl).toBeNull();
	});
});

const INTERNAL_EVENT_FIELDS = [
	"product",
	"productGuessed",
	"completedChecklistSteps",
	"feedbackEnabled",
	"remindersEnabled",
	"feedbackFormId",
	"formId",
] as const;

async function setupEventWithInternalFields() {
	const { t, companyId } = await setup();
	const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
	const eventId = await insertEvent(t, companyId, {
		eventStart: Date.now() + 60_000,
		product: {
			productId,
			name: "Ordinær bedriftspresentasjon",
			unitPriceOre: 3_000_000,
			vatRate: 25,
		},
		productGuessed: true,
		completedChecklistSteps: ["invoice-sent"],
		feedbackEnabled: true,
		remindersEnabled: true,
		formId: "form-1",
	});
	const organizer = await insertUser(t, "ansvarlig@example.com");
	await insertOrganizerWithRole(t, eventId, organizer._id, "hovedansvarlig");
	await t.run((ctx) =>
		ctx.db.insert("memberAccounts", {
			userId: organizer._id,
			workspaceEmail: "ansvarlig@ifinavet.no",
			firstName: "Test",
			lastName: "Testesen",
			stage: "active",
			google: "created",
			slackUserId: "U0123456",
			updatedAt: Date.now(),
		}),
	);
	return { t, eventId, organizer };
}

function expectNoInternalEventFields(event: object) {
	for (const field of INTERNAL_EVENT_FIELDS) {
		expect(event).not.toHaveProperty(field);
	}
}

describe("event queries withhold internal fields", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.parse("2026-10-15T10:00:00Z"));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("getEvent returns no price, checklist or Slack id to a visitor", async () => {
		const { t, eventId, organizer } = await setupEventWithInternalFields();

		const event = await t.query(api.events.queries.getEvent, { identifier: eventId });

		expect(event.title).toBe("Testarrangement");
		expectNoInternalEventFields(event);
		expect(event.organizers).toEqual([
			{
				id: expect.any(String),
				name: "Test Testesen",
				role: "hovedansvarlig",
				userId: organizer._id,
				imageUrl: "",
				email: "ansvarlig@example.com",
			},
		]);
	});

	it("getEvent returns no internal field to a signed-in student", async () => {
		const { t, eventId } = await setupEventWithInternalFields();
		const student = await insertUser(t, "student@example.com");

		const event = await asUser(t, student).query(api.events.queries.getEvent, {
			identifier: eventId,
		});

		expectNoInternalEventFields(event);
	});

	it("getEvent still returns the product and checklist to an internal", async () => {
		const { t, eventId } = await setupEventWithInternalFields();
		const internal = await insertMember(t, "internal", "intern@example.com");

		const event = await asUser(t, internal).query(api.events.queries.getEvent, {
			identifier: eventId,
		});

		expect(event.product?.unitPriceOre).toBe(3_000_000);
		expect(event.completedChecklistSteps).toEqual(["invoice-sent"]);
		for (const organizer of event.organizers) {
			expect(organizer).not.toHaveProperty("slackUserId");
		}
	});

	it("the event lists return no internal field to a visitor", async () => {
		const { t } = await setupEventWithInternalFields();

		const upcoming = await t.query(api.events.queries.getUpcoming, { n: 3 });
		const monthlyEvents = await t.query(api.events.queries.getCurrentSemester, {
			isExternal: false,
		});
		const events = [...upcoming, ...Object.values(monthlyEvents).flat()];

		expect(upcoming).toHaveLength(1);
		expect(events).toHaveLength(2);
		for (const event of events) {
			expectNoInternalEventFields(event);
		}
	});
});

describe("getLinks", () => {
	it("gives the company to admins and the application to planners", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const semesterId = await insertSemester(t);
		const productId = await t.run((ctx) =>
			ctx.db.insert("products", {
				name: "Bedriftspresentasjon",
				shortDescription: "",
				longDescription: "",
				category: "event",
				vatRate: 25,
				sortOrder: 0,
				active: true,
			}),
		);
		const applicationId = await insertApplication(t, semesterId, { eventId, productId });
		const fetchLinks = async (role: "super-admin" | "admin" | "internal", planner = false) => {
			const user = await insertMember(t, role, `${role}-${planner}@example.com`);
			if (planner) {
				await insertInternal(t, user._id, "Intern", { semesterPlanAccess: true });
			}
			return asUser(t, user).query(api.events.queries.getLinks, { identifier: eventId });
		};

		expect(await fetchLinks("super-admin")).toEqual({ companyId, applicationId });
		expect(await fetchLinks("admin")).toEqual({ companyId });
		expect(await fetchLinks("internal", true)).toEqual({ applicationId });
		expect(await fetchLinks("internal")).toEqual({});

		await t.run(async (ctx) => {
			await ctx.db.patch(companyId, { deletedAt: 1 });
			await ctx.db.patch(applicationId, { deletedAt: 1 });
		});
		const user = await insertMember(t, "super-admin", "later@example.com");
		expect(
			await asUser(t, user).query(api.events.queries.getLinks, { identifier: eventId }),
		).toEqual({});
	});

	it("refuses students", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const student = await insertUser(t, "student@example.com");

		expect(
			await getRefusalMessage(
				asUser(t, student).query(api.events.queries.getLinks, { identifier: eventId }),
			),
		).toContain("Unauthorized");
	});
});
