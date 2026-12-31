import { describe, expect, it } from "vitest";
import {
	asUser,
	DAY_IN_MS,
	getProductId,
	getRefusalMessage,
	grantRole,
	insertApplication,
	insertEvent,
	insertSemester,
	insertUser,
	requireValue,
	runLive,
	setup,
	setupAdminAndEditor,
	type TestBackend,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { upsertContact } from "./contacts";

const { contacts } = api.companies;
const KARI = { name: "Kari Eksempel", email: "kari@example.test", phone: "40000000" };

async function createContactFixture() {
	const { t, companyId } = await setup();
	const people = await Promise.all(
		(["super-admin", "internal", null] as const).map(async (role) => {
			const user = await insertUser(t, `${role}@example.test`);
			if (role) await grantRole(t, user._id, role);
			return asUser(t, user);
		}),
	);
	const [admin, internal, student] = people as [
		(typeof people)[number],
		(typeof people)[number],
		(typeof people)[number],
	];
	const list = async () =>
		(await admin.query(contacts.list, { companyId })).map(({ _id, ...contact }) => contact);
	return { t, companyId, admin, internal, student, list };
}

const buildListing = (company: Id<"companies">) => ({
	title: "Sommerjobb",
	type: "Sommerjobb",
	teaser: "",
	description: "",
	applicationUrl: "",
	published: true,
	deadline: Date.now() + 10 * DAY_IN_MS,
	company,
});

describe("upsertContact", () => {
	it("changes the namesake without an address when none is given", async () => {
		const { t, companyId, list } = await createContactFixture();
		await t.run(async (ctx) => {
			await ctx.db.insert("companyContacts", { companyId, ...KARI });
			await ctx.db.insert("companyContacts", { companyId, name: KARI.name, phone: "41111111" });
		});
		await runLive(t, (ctx) =>
			upsertContact(ctx, companyId, { name: KARI.name, email: "", phone: "42222222" }),
		);
		expect(await list()).toEqual([KARI, { name: KARI.name, phone: "42222222" }]);
	});

	const cases = [
		[
			"the same address",
			{ ...KARI, name: "Kari E.", email: " KARI@example.test " },
			[{ ...KARI, name: "Kari E." }],
		],
		["a missing phone", { name: KARI.name, email: KARI.email }, [KARI]],
		[
			"the same name without an address",
			{ name: "kari eksempel", phone: "41111111" },
			[{ ...KARI, name: "kari eksempel", phone: "41111111" }],
		],
		[
			"the same name with another address",
			{ ...KARI, email: "ny@example.test" },
			[KARI, { ...KARI, email: "ny@example.test" }],
		],
		["no way to reach the person", { name: "Ola", email: " " }, [KARI]],
		["no name", { name: " ", email: "ola@example.test" }, [KARI]],
	] as const;

	it.each(cases)("%s", async (_, contact, expected) => {
		const { t, companyId, list } = await createContactFixture();
		await runLive(t, (ctx) => upsertContact(ctx, companyId, KARI));
		await runLive(t, (ctx) => upsertContact(ctx, companyId, contact));
		expect(await list()).toEqual(expected);
	});

	it("prefers the address over the name", async () => {
		const { t, companyId, list } = await createContactFixture();
		await runLive(t, async (ctx) => {
			await upsertContact(ctx, companyId, { name: "Kari Eksempel", phone: "41111111" });
			await upsertContact(ctx, companyId, { name: "Ola", email: KARI.email });
			await upsertContact(ctx, companyId, KARI);
		});
		expect(await list()).toEqual([{ name: "Kari Eksempel", phone: "41111111" }, KARI]);
	});
});

describe("contacts from other features", () => {
	it("come from the application when its event is created or its contact is changed", async () => {
		const { t, companyId, admin, list } = await createContactFixture();
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: 924773189 }));
		const semesterId = await insertSemester(t, { defaultEventStartTime: "16:15" });
		await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: "2027-02-09" }));
		const { mutations } = api.semesterPlanning.applications;
		const applicationId = await insertApplication(t, semesterId, {
			companyId,
			contact: KARI,
			status: "confirmed",
			assignedDate: "2027-02-09",
		});
		const change = (name: string) =>
			admin.mutation(mutations.updateDetails, {
				applicationId,
				details: { contact: { ...KARI, name } },
			});

		await change("Kari Før");
		expect(await list()).toEqual([]);
		await admin.mutation(mutations.createEvent, { applicationId });
		expect(await list()).toEqual([{ ...KARI, name: "Kari Før" }]);
		await change("Kari Etter");
		expect(await list()).toEqual([{ ...KARI, name: "Kari Etter" }]);
	});

	it("come from an approved job listing order", async () => {
		const { t, companyId, admin, list } = await createContactFixture();
		const productId = await getProductId(t, "jobListing");
		const orderId = await t.run((ctx) =>
			ctx.db.insert("jobListingOrders", {
				reference: "1",
				submissionId: "1",
				status: "confirmed",
				companyId,
				productId,
				productName: "Annonse",
				startup: false,
				quantity: 1,
				priceOre: 100,
				contact: KARI,
			}),
		);
		expect(await list()).toEqual([]);
		await admin.mutation(api.jobListingOrders.admin.approve, { orderId });
		expect(await list()).toEqual([KARI]);
	});

	it("come from new contacts on a job listing, not from removed ones", async () => {
		const { companyId, admin, list } = await createContactFixture();
		const { create, update } = api.jobListings.mutations;
		const id = await admin.mutation(create, { ...buildListing(companyId), contacts: [KARI] });
		expect(await list()).toEqual([KARI]);

		const [saved] = await admin.query(contacts.list, { companyId });
		if (!saved) throw new Error("Expected the contact.");
		await admin.mutation(contacts.remove, { contactId: saved._id });
		const ola = { name: "Ola", phone: "41111111" };
		await admin.mutation(update, {
			...buildListing(companyId),
			id,
			contacts: [{ ...KARI, contactId: saved._id }, ola],
		});
		expect(await list()).toEqual([ola]);
	});

	it("come from the planning form when the contact is changed", async () => {
		const { t, companyId, admin, list } = await createContactFixture();
		const eventStart = Date.now() + 40 * DAY_IN_MS;
		const eventId = await insertEvent(t, companyId, { eventStart, published: false });
		const { initial } = await admin.query(api.events.planning.admin.get, { eventId });
		const save = (revision: number, contactName: string) =>
			admin.mutation(api.events.planning.admin.savePreparation, {
				...initial,
				eventId,
				revision,
				contactName,
				contactEmail: contactName && KARI.email,
			});
		await save(0, "");
		expect(await list()).toEqual([]);
		await save(1, KARI.name);
		expect(await list()).toEqual([{ name: KARI.name, email: KARI.email }]);
	});
});

describe("the planning form", () => {
	const OLA = { name: "Ola", email: "ola@example.test" };
	it.each([
		["no contact", [], undefined, { name: "", email: "" }],
		["the only contact", [KARI], undefined, KARI],
		["neither of two", [KARI, OLA], undefined, { name: "", email: "" }],
		["the application first", [KARI], { ...OLA, phone: "41111111" }, OLA],
	])("starts with %s", async (_, known, applicant, expected) => {
		const { t, companyId, admin } = await createContactFixture();
		const eventStart = Date.now() + 40 * DAY_IN_MS;
		const eventId = await insertEvent(t, companyId, { eventStart, published: false });
		for (const contact of known) {
			await runLive(t, (ctx) => upsertContact(ctx, companyId, contact));
		}
		if (applicant) {
			await insertApplication(t, await insertSemester(t), {
				eventId,
				companyId,
				contact: applicant,
			});
		}
		const { initial } = await admin.query(api.events.planning.admin.get, { eventId });
		expect({ name: initial.contactName, email: initial.contactEmail }).toEqual({
			name: expected.name,
			email: expected.email,
		});
	});
});

describe("an event that gets another host company", () => {
	async function replaceHost(t: TestBackend, eventId: Id<"events">) {
		return await t.run(async (ctx) => {
			const { _id, _creationTime, ...company } = requireValue(
				await ctx.db.query("companies").first(),
			);
			const hostingCompany = await ctx.db.insert("companies", {
				...company,
				name: "Ny bedrift",
				orgNumber: company.orgNumber + 1,
			});
			await ctx.db.patch(eventId, { hostingCompany });
			return hostingCompany;
		});
	}

	async function setupHost() {
		const fixture = await createContactFixture();
		const eventId = await insertEvent(fixture.t, fixture.companyId, {
			eventStart: Date.now() + 40 * DAY_IN_MS,
			published: false,
		});
		const loadInitial = async () =>
			(await fixture.admin.query(api.events.planning.admin.get, { eventId })).initial;
		return { ...fixture, eventId, loadInitial };
	}

	it("drops the saved contact and answers from the planning form", async () => {
		const { t, admin, eventId, loadInitial } = await setupHost();
		const { answers } = await loadInitial();
		await admin.mutation(api.events.planning.admin.savePreparation, {
			answers: { ...answers, notes: "Hemmelig for andre" },
			contactName: KARI.name,
			contactEmail: KARI.email,
			signature: "Navet",
			productId: await getProductId(t, "regularEvent"),
			eventId,
			revision: 0,
		});
		expect(await loadInitial()).toMatchObject({
			contactEmail: KARI.email,
			answers: { notes: "Hemmelig for andre" },
		});
		await replaceHost(t, eventId);
		expect(await loadInitial()).toMatchObject({
			contactName: "",
			contactEmail: "",
			answers: { notes: "" },
		});
	});

	it("does not get the contact of the applicant", async () => {
		const { t, companyId, admin, eventId, loadInitial } = await setupHost();
		const applicationId = await insertApplication(t, await insertSemester(t), {
			eventId,
			companyId,
			contact: KARI,
			status: "confirmed",
		});
		const newHost = await replaceHost(t, eventId);
		await admin.mutation(api.semesterPlanning.applications.mutations.updateDetails, {
			applicationId,
			details: { contact: { ...KARI, phone: "41111111" } },
		});
		expect(await admin.query(contacts.list, { companyId: newHost })).toEqual([]);
		expect((await loadInitial()).contactEmail).toBe("");
	});
});

describe("save and remove", () => {
	it("adds, edits and empties a field", async () => {
		const { companyId, admin, list } = await createContactFixture();
		await admin.mutation(contacts.save, { companyId, ...KARI, email: " KARI@example.test" });
		expect(await list()).toEqual([KARI]);
		const [saved] = await admin.query(contacts.list, { companyId });
		await admin.mutation(contacts.save, {
			companyId,
			contactId: saved?._id,
			...KARI,
			phone: "",
		});
		expect(await list()).toEqual([{ name: KARI.name, email: KARI.email }]);
	});

	it.each([
		[{ name: " " }, "Skriv navnet til kontaktpersonen."],
		[{ email: "kari" }, "Skriv en gyldig e-postadresse."],
		[{ phone: "123" }, "Skriv et gyldig telefonnummer."],
		[{ email: "", phone: "" }, "Fyll ut e-post eller telefon."],
		[{}, "E-postadressen tilhører en annen kontaktperson."],
	])("refuses %o", async (input, message) => {
		const { companyId, admin } = await createContactFixture();
		await admin.mutation(contacts.save, { companyId, ...KARI });
		expect(
			await getRefusalMessage(admin.mutation(contacts.save, { companyId, ...KARI, ...input })),
		).toBe(message);
	});

	it("refuses a contact of another company", async () => {
		const { t, companyId, admin } = await createContactFixture();
		const secondCompanyId = await t.run(async (ctx) => {
			const company = await ctx.db.get(companyId);
			if (!company) throw new Error("Expected the company.");
			const { _id, _creationTime, ...fields } = company;
			return await ctx.db.insert("companies", { ...fields, orgNumber: 987654321 });
		});
		await admin.mutation(contacts.save, { companyId: secondCompanyId, ...KARI });
		const [foreign] = await admin.query(contacts.list, { companyId: secondCompanyId });
		expect(
			await getRefusalMessage(
				admin.mutation(contacts.save, { companyId, contactId: foreign?._id, ...KARI }),
			),
		).toBe("Fant ikke kontaktpersonen.");
	});

	it("lets internals read and only admins change", async () => {
		const { t, companyId, admin, internal, student } = await createContactFixture();
		await admin.mutation(contacts.save, { companyId, ...KARI });
		const [saved] = await internal.query(contacts.list, { companyId });
		if (!saved) throw new Error("Expected the contact.");

		await expect(student.query(contacts.list, { companyId })).rejects.toThrow();
		await expect(t.query(contacts.list, { companyId })).rejects.toThrow();
		await expect(internal.mutation(contacts.save, { companyId, ...KARI })).rejects.toThrow();
		await expect(internal.mutation(contacts.remove, { contactId: saved._id })).rejects.toThrow();
	});

	it("brings a deleted contact back, alone or with its company", async () => {
		const { companyId, admin, internal, list } = await createContactFixture();
		const { undo } = api.deletions.mutations;
		await admin.mutation(contacts.save, { companyId, ...KARI });
		const [saved] = await admin.query(contacts.list, { companyId });
		if (!saved) throw new Error("Expected the contact.");

		const removal = await admin.mutation(contacts.remove, { contactId: saved._id });
		expect(await list()).toEqual([]);
		await expect(internal.mutation(undo, { deletionId: removal.deletionId })).rejects.toThrow();
		await admin.mutation(undo, { deletionId: removal.deletionId });
		expect(await list()).toEqual([KARI]);

		const later = await admin.mutation(contacts.remove, { contactId: saved._id });
		const company = await admin.mutation(api.companies.mutations.remove, { id: companyId });
		expect(await getRefusalMessage(admin.mutation(undo, { deletionId: later.deletionId }))).toBe(
			"Bedriften til kontaktpersonen er slettet. Gjenopprett den først.",
		);
		await admin.mutation(undo, { deletionId: company.deletionId });
		expect(await list()).toEqual([]);
		await admin.mutation(undo, { deletionId: later.deletionId });
		expect(await list()).toEqual([KARI]);
	});
});

describe("access of an editor", () => {
	it("is limited to reading", async () => {
		const { companyId, editor } = await setupAdminAndEditor();
		expect(await editor.query(contacts.list, { companyId })).toEqual([]);
		await expect(editor.mutation(contacts.save, { companyId, ...KARI })).rejects.toThrow();
	});
});
