import { describe, expect, it } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertApplication,
	insertInternal,
	insertSemester,
	insertUser,
	listActivity,
	loadApplication,
	setup,
	type TestBackend,
	uploadLogo,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { resolveInvoice } from "../../invoicing/details";

const createEvent = api.semesterPlanning.applications.mutations.createEvent;

async function createEventFixture() {
	const { t, companyId } = await setup();
	const editorUser = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, editorUser._id, "editor");
	await insertInternal(t, editorUser._id, "Bedriftskontakt");
	const responsible = await insertUser(t, "emil@ifinavet.no");
	await grantRole(t, responsible._id, "internal");
	const helper = await insertUser(t, "ida@ifinavet.no");
	await grantRole(t, helper._id, "internal");
	const semesterId = await insertSemester(t, { defaultEventStartTime: "16:15" });
	const applicationId = await insertApplication(t, semesterId, {
		status: "confirmed",
		assignedDate: "2027-02-09",
		orgNumber: "123456789",
		responsibleUserId: responsible._id,
		helperUserIds: [helper._id],
		maxStudents: 35,
	});
	return {
		t,
		companyId,
		semesterId,
		applicationId,
		responsible,
		helper,
		editor: asUser(t, editorUser),
	};
}

async function listOrganizers(t: TestBackend, eventId: Id<"events">) {
	return t.run((ctx) =>
		ctx.db
			.query("eventOrganizers")
			.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
			.collect(),
	);
}

async function loadEvent(t: TestBackend, eventId: Id<"events">) {
	return t.run((ctx) => ctx.db.get(eventId));
}

describe("createEvent", () => {
	it("creates an unpublished draft on the date with the Navet team, and links it", async () => {
		const { t, companyId, applicationId, responsible, helper, editor } = await createEventFixture();

		const eventId = await editor.mutation(createEvent, { applicationId });

		const event = await loadEvent(t, eventId);
		expect(event).toMatchObject({
			title: "TBD",
			teaser: "TBD",
			description: "TBD",
			location: "TBD",
			language: "Norsk",
			eventStart: Date.parse("2027-02-09T15:15:00Z"),
			registrationOpens: Date.parse("2027-02-09T15:15:00Z"),
			participationLimit: 35,
			hostingCompany: companyId,
			published: false,
			externalEvent: false,
		});
		expect(event?.slug).toBe(eventId);
		expect((await listOrganizers(t, eventId)).map((row) => [row.userId, row.role])).toEqual([
			[responsible._id, "hovedansvarlig"],
			[helper._id, "medhjelper"],
		]);
		expect((await loadApplication(t, applicationId)).eventId).toBe(eventId);
		expect((await listActivity(t, applicationId)).map((row) => row.type)).toEqual(["event_linked"]);
	});

	it("is safe to run again, and moves its event to the application's date", async () => {
		const { t, applicationId, editor } = await createEventFixture();
		const eventId = await editor.mutation(createEvent, { applicationId });

		expect(await editor.mutation(createEvent, { applicationId })).toBe(eventId);
		expect(await listActivity(t, applicationId)).toHaveLength(1);

		await t.run((ctx) => ctx.db.patch(applicationId, { assignedDate: "2027-02-11" }));
		await editor.mutation(createEvent, { applicationId });
		expect((await loadEvent(t, eventId))?.eventStart).toBe(Date.parse("2027-02-11T15:15:00Z"));

		await t.run(async (ctx) => {
			await ctx.db.patch(eventId, { published: true });
			await ctx.db.patch(applicationId, { assignedDate: "2027-02-16" });
		});
		expect(await editor.mutation(createEvent, { applicationId })).toBe(eventId);
		expect((await loadEvent(t, eventId))?.eventStart).toBe(Date.parse("2027-02-16T15:15:00Z"));
	});

	it("refuses until the semester has a start time for events", async () => {
		const { t, semesterId, applicationId, editor } = await createEventFixture();
		await t.run((ctx) => ctx.db.patch(semesterId, { defaultEventStartTime: undefined }));

		expect(await getRefusalMessage(editor.mutation(createEvent, { applicationId }))).toBe(
			"Sett starttid for arrangementer i innstillingene først.",
		);
	});

	it("refuses a company without a profile with the same org.nr.", async () => {
		const { t, applicationId, editor } = await createEventFixture();
		await t.run((ctx) => ctx.db.patch(applicationId, { orgNumber: "924773189" }));

		expect(await getRefusalMessage(editor.mutation(createEvent, { applicationId }))).toBe(
			"Fant ingen bedriftsprofil med samme organisasjonsnummer. Opprett bedriften først.",
		);
		expect((await loadApplication(t, applicationId)).eventId).toBeUndefined();
	});

	it("registers the new company from the application and links its other applications", async () => {
		const { t, semesterId, applicationId, editor } = await createEventFixture();
		const image = await uploadLogo(t);
		const newCompany = { displayName: "Fjordkode", description: "<p>Betaling</p>", logo: image };
		await t.run((ctx) => ctx.db.patch(applicationId, { orgNumber: "924773189", newCompany }));
		const otherId = await insertApplication(t, semesterId, { newCompany });

		const eventId = await editor.mutation(createEvent, { applicationId });

		const { hostingCompany } = (await loadEvent(t, eventId)) ?? {};
		const companies = await t.run((ctx) =>
			ctx.db
				.query("companies")
				.withIndex("by_orgNumber", (q) => q.eq("orgNumber", 924773189))
				.collect(),
		);
		expect(companies).toMatchObject([
			{
				_id: hostingCompany,
				name: "Fjordkode",
				registryName: "FJORDKODE AS",
				description: "<p>Betaling</p>",
				mainSponsor: false,
			},
		]);
		const logo = await t.run((ctx) => ctx.db.query("companyLogos").order("desc").first());
		expect(logo).toMatchObject({ _id: companies[0]?.logo, image });
		for (const id of [applicationId, otherId]) {
			expect((await loadApplication(t, id)).companyId).toBe(hostingCompany);
		}
	});

	it("refuses to register a company for an unauthorized user", async () => {
		const { t, applicationId } = await createEventFixture();
		const newCompany = { displayName: "Fjordkode", description: "", logo: await uploadLogo(t) };
		await t.run((ctx) => ctx.db.patch(applicationId, { orgNumber: "924773189", newCompany }));
		const student = asUser(t, await insertUser(t, "student@example.test"));

		for (const caller of [t, student]) {
			await expect(caller.mutation(createEvent, { applicationId })).rejects.toThrow();
		}
		expect(await t.run((ctx) => ctx.db.query("companies").collect())).toHaveLength(1);
	});

	it("refuses an application that is not confirmed", async () => {
		const { t, applicationId, editor } = await createEventFixture();
		await t.run((ctx) => ctx.db.patch(applicationId, { status: "offer_sent" }));

		expect(await getRefusalMessage(editor.mutation(createEvent, { applicationId }))).toBe(
			"Bare bekreftede søknader kan få et arrangement.",
		);
	});
});

it("freezes the product price and VAT when a semester application creates its event", async () => {
	const { t, applicationId, editor } = await createEventFixture();
	const productId = await t.run((ctx) =>
		ctx.db.insert("products", {
			name: "Presentation",
			category: "event",
			shortDescription: "",
			longDescription: "",
			unitPriceOre: 300000,
			vatRate: 25,
			active: true,
			sortOrder: 0,
		}),
	);
	await t.run((ctx) => ctx.db.patch(applicationId, { productId }));
	const eventId = await editor.mutation(createEvent, { applicationId });
	expect((await loadEvent(t, eventId))?.product).toMatchObject({
		productId,
		unitPriceOre: 300000,
		vatRate: 25,
	});
	await t.run((ctx) => ctx.db.patch(productId, { unitPriceOre: 900000, vatRate: 0 }));
	const preview = await t.run(async (ctx) => {
		const invoice = await ctx.db.query("invoices").first();
		if (!invoice) throw new Error("Missing invoice");
		return resolveInvoice(ctx, invoice);
	});
	expect(preview).toMatchObject({
		kind: "ready",
		details: { line: { unitPrice: 300000, vatRate: 25 } },
	});
});
