import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getProductId,
	getRefusalMessage,
	grantRole,
	insertApplication,
	insertEvent,
	insertFoodItem,
	insertInternal,
	insertOrganizer,
	insertSemester,
	insertUser,
	listActivity,
	loadApplication,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { cancelInvoice, findInvoice, scheduleInvoice } from "../invoicing/schedule";

const FEB_9 = Date.parse("2027-02-09T15:15:00Z");
const FEB_11 = Date.parse("2027-02-11T15:15:00Z");

async function createBookedFixture() {
	const { t, companyId } = await setup();
	const editorUser = await insertUser(t, "kari@ifinavet.no", {
		firstName: "Kari",
		lastName: "Nordmann",
	});
	await grantRole(t, editorUser._id, "editor");
	await insertInternal(t, editorUser._id, "Bedriftskontakt");
	const [lead, helper, other] = await Promise.all(
		["ola@ifinavet.no", "per@ifinavet.no", "siri@ifinavet.no"].map(async (email) => {
			const user = await insertUser(t, email);
			await grantRole(t, user._id, "internal");
			return user._id;
		}),
	);
	const semesterId = await insertSemester(t, { status: "open" });
	await t.run(async (ctx) => {
		for (const date of ["2027-02-09", "2027-02-11", "2027-02-16"]) {
			await ctx.db.insert("semesterDates", { semesterId, date });
		}
		await ctx.db.insert("semesterDates", { semesterId, date: "2027-02-18", closedLabel: "Ferie" });
	});
	const eventId = await insertEvent(t, companyId, {
		eventStart: FEB_9,
		registrationOpens: FEB_9 - 7 * 86_400_000,
		published: true,
	});
	await insertOrganizer(t, eventId, lead as Id<"users">);
	await insertOrganizer(t, eventId, helper as Id<"users">, "medhjelper");
	const applicationId = await insertApplication(t, semesterId, {
		status: "confirmed",
		assignedDate: "2027-02-09",
		responsibleUserId: lead,
		helperUserIds: [helper as Id<"users">],
		eventId,
	});
	return {
		t,
		companyId,
		semesterId,
		eventId,
		applicationId,
		editor: asUser(t, editorUser),
		lead: lead as Id<"users">,
		helper: helper as Id<"users">,
		other: other as Id<"users">,
	};
}

async function listOrganizers(t: TestBackend, eventId: Id<"events">) {
	const organizers = await t.run((ctx) =>
		ctx.db
			.query("eventOrganizers")
			.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
			.collect(),
	);
	return organizers
		.map(({ userId, role }) => ({ userId, role }))
		.sort((a, b) => a.userId.localeCompare(b.userId));
}

async function findServiceDate(t: TestBackend, applicationId: Id<"companyApplications">) {
	const invoice = await t.run((ctx) =>
		findInvoice(ctx, { kind: "companyApplication", applicationId }),
	);
	return invoice?.serviceAt;
}

async function saveEvent(
	booked: Awaited<ReturnType<typeof createBookedFixture>>,
	changes: {
		hostingCompany?: Id<"companies">;
		eventStart: number;
		organizers: { userId: Id<"users">; role: "hovedansvarlig" | "medhjelper" }[];
		productId?: Id<"products">;
	},
) {
	const { t, companyId, eventId, editor } = booked;
	const event = await t.run((ctx) => ctx.db.get(eventId));
	if (!event) throw new Error("Expected the event.");
	return editor.mutation(api.events.mutations.update, {
		id: eventId,
		title: event.title,
		teaser: event.teaser,
		description: event.description,
		registrationOpens: event.registrationOpens,
		participationLimit: event.participationLimit,
		location: event.location,
		language: event.language,
		ageRestriction: event.ageRestriction,
		externalEvent: event.externalEvent,
		hostingCompany: companyId,
		published: event.published,
		foodItem: await insertFoodItem(t),
		...changes,
	});
}

const HOUR = 3_600_000;

async function insertHost(
	{ t, companyId }: Awaited<ReturnType<typeof createBookedFixture>>,
	{ mainSponsor }: { mainSponsor: boolean },
) {
	return t.run(async (ctx) => {
		const company = await ctx.db.get(companyId);
		if (!company) throw new Error("Missing company");
		return ctx.db.insert("companies", {
			orgNumber: 987654321,
			name: "Other host",
			description: "",
			mainSponsor,
			logo: company.logo,
		});
	});
}

async function createInvoicedFixture() {
	vi.setSystemTime(FEB_9 - 30 * 24 * HOUR);
	const booked = await createBookedFixture();
	const { t, applicationId, companyId, lead } = booked;
	const source = { kind: "companyApplication", applicationId } as const;
	await t.run((ctx) => scheduleInvoice(ctx, source, FEB_9));
	return {
		...booked,
		lookup: () => t.run((ctx) => findInvoice(ctx, source)),
		cancelManually: () => t.run((ctx) => cancelInvoice(ctx, source)),
		setPeriods: (mainSponsor: boolean, sponsorPeriods: Doc<"companies">["sponsorPeriods"]) =>
			t.run((ctx) => ctx.db.patch(companyId, { mainSponsor, sponsorPeriods })),
		setSponsor: (mainSponsor: boolean) =>
			t.run((ctx) =>
				ctx.db.patch(companyId, {
					mainSponsor,
					sponsorPeriods: mainSponsor ? [{ from: Date.now() }] : undefined,
				}),
			),
		save: (eventStart: number, hostingCompany = companyId) =>
			saveEvent(booked, {
				eventStart,
				hostingCompany,
				organizers: [{ userId: lead, role: "hovedansvarlig" }],
			}),
	};
}

describe("syncApplicationWithEvent", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it.each([
		["a new time the same day", FEB_9 + HOUR],
		["a new day", Date.parse("2027-02-11T15:15:00Z")],
	])("keeps a delivered sponsor event invoiceable after %s", async (_, eventStart) => {
		const { save, lookup, setSponsor } = await createInvoicedFixture();
		vi.setSystemTime(Date.parse("2027-02-12T12:00:00Z"));
		await setSponsor(true);
		await save(eventStart);
		expect(await lookup()).toMatchObject({ status: "pending", serviceAt: eventStart });
	});

	it("does not reopen an exempt sponsor event once it is delivered", async () => {
		const { save, lookup, setSponsor } = await createInvoicedFixture();
		await setSponsor(true);
		await save(FEB_9 + HOUR);
		expect(await lookup()).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
		vi.setSystemTime(FEB_9 + 24 * HOUR);
		await save(FEB_9);
		expect(await lookup()).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
	});

	it.each(["pending", "cancelled"] as const)(
		"keeps a %s invoice exempt with the new date when a former sponsor's event moves",
		async (before) => {
			const { save, lookup, cancelManually, setPeriods } = await createInvoicedFixture();
			await setPeriods(false, [
				{ from: Date.parse("2027-02-01T00:00:00Z"), until: Date.parse("2027-02-12T00:00:00Z") },
			]);
			if (before === "cancelled") await cancelManually();
			else await save(FEB_9 + HOUR);
			await save(FEB_11);
			const invoice = await lookup();
			expect(invoice).toMatchObject({ status: "cancelled", serviceAt: FEB_11 });
			expect(invoice?.cancelledForSponsor).toBe(before === "pending" || undefined);
		},
	);

	it("invoices the current sponsor's event once it moves to before the sponsorship", async () => {
		const { save, lookup, setPeriods } = await createInvoicedFixture();
		await setPeriods(true, [{ from: Date.parse("2027-02-10T00:00:00Z") }]);
		await save(FEB_11);
		expect(await lookup()).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
		await save(FEB_9);
		const invoice = await lookup();
		expect(invoice).toMatchObject({ status: "pending", serviceAt: FEB_9 });
		expect(invoice?.cancelledForSponsor).toBeUndefined();
	});

	it("keeps a cancelled invoice cancelled while the sponsor's start is unknown", async () => {
		const { save, lookup, cancelManually, setPeriods } = await createInvoicedFixture();
		await cancelManually();
		await setPeriods(true, [{ from: Date.parse("2027-02-20T00:00:00Z"), startUnknown: true }]);
		await save(FEB_11);
		expect(await lookup()).toMatchObject({ status: "cancelled", serviceAt: FEB_11 });
	});

	it("keeps a manual cancellation when the event moves to a new day, from the editor or the plan", async () => {
		const { applicationId, editor, save, lookup, cancelManually } = await createInvoicedFixture();
		await cancelManually();
		await save(FEB_11);
		expect(await lookup()).toMatchObject({ status: "cancelled", serviceAt: FEB_11 });
		await editor.mutation(api.semesterPlanning.applications.mutations.assignDate, {
			applicationId,
			date: "2027-02-16",
		});
		expect(await lookup()).toMatchObject({
			status: "cancelled",
			serviceAt: Date.parse("2027-02-16T15:15:00Z"),
		});
	});

	it("keeps a manual cancellation when the time or the host changes the same day", async () => {
		const invoiced = await createInvoicedFixture();
		const { save, lookup, cancelManually } = invoiced;
		await cancelManually();
		await save(FEB_9 + HOUR);
		expect(await lookup()).toMatchObject({ status: "cancelled", serviceAt: FEB_9 + HOUR });
		await save(FEB_9 + HOUR, await insertHost(invoiced, { mainSponsor: false }));
		expect((await lookup())?.status).toBe("cancelled");
	});

	it("host change without rescheduling", async () => {
		vi.setSystemTime(FEB_9 - 30 * 24 * HOUR);
		const booked = await createBookedFixture();
		const { t, companyId, applicationId } = booked;
		const sponsor = await insertHost(booked, { mainSponsor: true });
		const save = (hostingCompany: Id<"companies">) =>
			saveEvent(booked, {
				eventStart: FEB_9,
				hostingCompany,
				organizers: [{ userId: booked.lead, role: "hovedansvarlig" }],
			});
		await save(sponsor);
		await save(companyId);
		expect(await findServiceDate(t, applicationId)).toBe(FEB_9);
		await save(sponsor);
		expect(
			(await t.run((ctx) => findInvoice(ctx, { kind: "companyApplication", applicationId })))
				?.status,
		).toBe("cancelled");
	});
});

describe("moving the date", () => {
	it("in the plan moves the event to the same time on the new day and keeps it confirmed", async () => {
		const booked = await createBookedFixture();
		const { t, eventId, applicationId, editor } = booked;

		await editor.mutation(api.semesterPlanning.applications.mutations.assignDate, {
			applicationId,
			date: "2027-02-16",
		});

		const application = await loadApplication(t, applicationId);
		expect([application.status, application.assignedDate, application.eventId]).toEqual([
			"confirmed",
			"2027-02-16",
			eventId,
		]);
		const moved = Date.parse("2027-02-16T15:15:00Z");
		const event = await t.run((ctx) => ctx.db.get(eventId));
		expect(event?.eventStart).toBe(moved);
		expect(event?.registrationPhase).toBe("upcoming");
		const phaseJobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		expect(
			phaseJobs
				.filter(({ name }) => name.includes("syncRegistrationPhase"))
				.map(({ args }) => args[0].eventStart),
		).toEqual([moved, moved]);
		expect(await findServiceDate(t, applicationId)).toBe(moved);
		expect(await listActivity(t, applicationId)).toMatchObject([
			{ type: "date_assigned", date: "2027-02-16" },
		]);
	});

	it("in the event editor moves the application and its invoice", async () => {
		const booked = await createBookedFixture();
		const { t, applicationId, lead, helper } = booked;
		const eventStart = Date.parse("2027-02-11T17:00:00Z");

		await saveEvent(booked, {
			eventStart,
			organizers: [
				{ userId: lead, role: "hovedansvarlig" },
				{ userId: helper, role: "medhjelper" },
			],
		});

		const application = await loadApplication(t, applicationId);
		expect([application.status, application.assignedDate]).toEqual(["confirmed", "2027-02-11"]);
		expect(await findServiceDate(t, applicationId)).toBe(eventStart);
	});

	it("in the event editor is refused on a day the plan cannot give, and saves nothing", async () => {
		const booked = await createBookedFixture();
		const { t, semesterId, eventId, applicationId, lead } = booked;
		await insertApplication(t, semesterId, {
			status: "offer_sent",
			assignedDate: "2027-02-16",
			registry: {
				name: "ANNEN AS",
				organizationForm: { code: "AS", description: "Aksjeselskap" },
				fetchedAt: 0,
			},
		});
		const organizers = [{ userId: lead, role: "hovedansvarlig" as const }];

		for (const [day, reason] of [
			["2027-02-16", "Datoen er allerede gitt til ANNEN AS."],
			["2027-02-18", "Datoen er stengt: Ferie."],
			["2027-02-10", "Datoen finnes ikke i semesteret."],
		] as const) {
			expect(
				await getRefusalMessage(
					saveEvent(booked, { eventStart: Date.parse(`${day}T15:15:00Z`), organizers }),
				),
			).toBe(
				`Arrangementet hører til søknaden fra FJORDKODE AS i semesterplanen, og datoen må passe der. ${reason}`,
			);
		}
		expect((await t.run((ctx) => ctx.db.get(eventId)))?.eventStart).toBe(FEB_9);
		expect((await loadApplication(t, applicationId)).assignedDate).toBe("2027-02-09");
	});

	it("only changes the time when the event stays on its day", async () => {
		const booked = await createBookedFixture();
		const { t, applicationId, lead } = booked;

		await saveEvent(booked, {
			eventStart: Date.parse("2027-02-09T11:00:00Z"),
			organizers: [{ userId: lead, role: "hovedansvarlig" }],
		});

		expect((await loadApplication(t, applicationId)).assignedDate).toBe("2027-02-09");
		expect(await listActivity(t, applicationId)).toEqual([]);
	});
});

describe("changing the team", () => {
	it("in the plan changes the event's organizers, and keeps another hovedansvarlig", async () => {
		const booked = await createBookedFixture();
		const { t, eventId, applicationId, editor, lead, helper, other } = booked;
		const extraLead = await insertUser(t, "ekstra@ifinavet.no");
		await insertOrganizer(t, eventId, extraLead._id);
		const update = api.semesterPlanning.applications.mutations.updatePlanningDetails;

		await editor.mutation(update, { applicationId, responsibleUserId: other });
		await editor.mutation(update, { applicationId, helperUserIds: [lead] });

		expect(await listOrganizers(t, eventId)).toEqual(
			[
				{ userId: other, role: "hovedansvarlig" },
				{ userId: extraLead._id, role: "hovedansvarlig" },
				{ userId: lead, role: "medhjelper" },
			].sort((a, b) => a.userId.localeCompare(b.userId)),
		);
		expect(await listOrganizers(t, eventId)).not.toContainEqual(
			expect.objectContaining({ userId: helper }),
		);
		const { application } = await editor.query(api.semesterPlanning.applications.queries.get, {
			applicationId,
		});
		expect([application.responsibleUserId, application.helperUserIds]).toEqual([other, [lead]]);
		const [row] = await editor.query(api.semesterPlanning.applications.queries.getPlan, {
			semesterId: booked.semesterId,
		});
		expect([row?.responsibleUserId, row?.helpers.map(({ userId }) => userId)]).toEqual([
			other,
			[lead],
		]);
	});

	it("in the event editor shows in the plan and on the application", async () => {
		const booked = await createBookedFixture();
		const { t, applicationId, editor, lead, other } = booked;

		await saveEvent(booked, {
			eventStart: FEB_9,
			organizers: [
				{ userId: other, role: "hovedansvarlig" },
				{ userId: lead, role: "medhjelper" },
			],
		});

		const application = await loadApplication(t, applicationId);
		expect([application.responsibleUserId, application.helperUserIds]).toEqual([other, [lead]]);
		const [row] = await editor.query(api.semesterPlanning.applications.queries.getPlan, {
			semesterId: booked.semesterId,
		});
		expect(row?.responsibleUserId).toBe(other);
	});

	it("still refuses someone who is not an internal member", async () => {
		const { t, applicationId, editor } = await createBookedFixture();
		const outsider = await insertUser(t, "ute@example.com");

		expect(
			await getRefusalMessage(
				editor.mutation(api.semesterPlanning.applications.mutations.updatePlanningDetails, {
					applicationId,
					responsibleUserId: outsider._id,
				}),
			),
		).toBe("Kontaktpersonen fra Navet må være et internt medlem.");
	});
});

describe("food", () => {
	const { createEvent, updatePlanningDetails } = api.semesterPlanning.applications.mutations;
	const { get } = api.semesterPlanning.applications.queries;

	async function createUnbookedFixture() {
		const booked = await createBookedFixture();
		await booked.t.run(async (ctx) => {
			await ctx.db.patch(booked.applicationId, {
				companyId: booked.companyId,
				eventId: undefined,
			});
			await ctx.db.patch(booked.semesterId, { defaultEventStartTime: "16:15" });
		});
		return booked;
	}

	it("carries the choice to the draft event and its planning form", async () => {
		const { t, applicationId, editor } = await createUnbookedFixture();
		const foodItem = await insertFoodItem(t, "sushi");

		await editor.mutation(updatePlanningDetails, { applicationId, foodItem });
		await editor.mutation(createEvent, { applicationId });

		const { eventId } = await loadApplication(t, applicationId);
		if (!eventId) throw new Error("Expected the event.");
		const { event, initial } = await editor.query(api.events.planning.admin.get, { eventId });
		expect(event.foodItem).toBe(foodItem);
		expect(initial.answers.food).toBe("🍣 Sushi");
	});

	it("creates the event without a choice", async () => {
		const { t, applicationId, editor } = await createUnbookedFixture();
		await editor.mutation(createEvent, { applicationId });

		const { eventId } = await loadApplication(t, applicationId);
		if (!eventId) throw new Error("Expected the event.");
		const event = await t.run((ctx) => ctx.db.get(eventId));
		expect(event).not.toBeNull();
		expect(event).not.toHaveProperty("foodItem");
	});

	it("follows the event in both directions", async () => {
		const booked = await createBookedFixture();
		const { t, applicationId, eventId, editor } = booked;
		const sushi = await insertFoodItem(t, "sushi");
		const taco = await insertFoodItem(t, "taco");

		await editor.mutation(updatePlanningDetails, { applicationId, foodItem: sushi });
		const event = await t.run((ctx) => ctx.db.get(eventId));
		expect(event).toMatchObject({ foodItem: sushi });

		await t.run((ctx) => ctx.db.patch(eventId, { foodItem: taco }));
		expect((await editor.query(get, { applicationId })).application.foodItem).toBe(taco);
	});

	it("refuses an unknown choice and a member without planner access", async () => {
		const { t, applicationId, editor, lead } = await createBookedFixture();
		const foodItem = await insertFoodItem(t);
		const member = await t.run((ctx) => ctx.db.get(lead));
		if (!member) throw new Error("Expected the member.");
		await expect(
			asUser(t, member).mutation(updatePlanningDetails, { applicationId, foodItem }),
		).rejects.toThrow();

		await t.run((ctx) => ctx.db.delete(foodItem));
		expect(
			await getRefusalMessage(editor.mutation(updatePlanningDetails, { applicationId, foodItem })),
		).toBe("Fant ikke matvalget.");
		expect(await loadApplication(t, applicationId)).not.toHaveProperty("foodItem");
	});
});

describe("changing the product", () => {
	it("in the plan gives the event a snapshot of the new product", async () => {
		const { t, eventId, applicationId, editor } = await createBookedFixture();
		const productId = await getProductId(t, "largeEvent");

		await editor.mutation(api.semesterPlanning.applications.mutations.updateDetails, {
			applicationId,
			details: { productId },
		});

		const event = await t.run((ctx) => ctx.db.get(eventId));
		expect(event?.product).toMatchObject({ productId, name: "Stor bedriftspresentasjon" });
	});

	it("in the event editor shows on the application", async () => {
		const booked = await createBookedFixture();
		const { t, applicationId, lead, helper } = booked;
		const productId = await getProductId(t, "largeEvent");

		await saveEvent(booked, {
			eventStart: FEB_9,
			organizers: [
				{ userId: lead, role: "hovedansvarlig" },
				{ userId: helper, role: "medhjelper" },
			],
			productId,
		});

		expect((await loadApplication(t, applicationId)).productId).toBe(productId);
	});
});
