import { describe, expect, it } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertApplication,
	insertSemester,
	insertUser,
	runLive,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { resolveInvoice } from "../invoicing/details";
import { findInvoice } from "../invoicing/schedule";

const { billingAddresses } = api.companies;
const { applications } = api.semesterPlanning;
const OSLO = { address: "Storgata 1, 0155 Oslo", email: "faktura@fjordkode.no" };
const BERGEN = { address: "Bryggen 2, 5003 Bergen", email: "bergen@fjordkode.no" };
const DATE = "2027-02-09";

async function createBillingFixture() {
	const { t, companyId } = await setup();
	await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: 924773189 }));
	const createClient = async (role: "super-admin" | "admin" | "internal" | null) => {
		const user = await insertUser(t, `${role}@example.test`);
		if (role) await grantRole(t, user._id, role);
		return asUser(t, user);
	};
	const admin = await createClient("super-admin");
	const listRows = () => admin.query(billingAddresses.list, { companyId });
	const list = async () => (await listRows()).map(({ _id, ...address }) => address);
	const add = async (address: typeof OSLO) => {
		await admin.mutation(billingAddresses.save, { companyId, ...address });
		const saved = (await listRows()).find(({ email }) => email === address.email);
		if (!saved) throw new Error("Expected the address.");
		return saved._id;
	};
	const insertSecondCompany = () =>
		t.run(async (ctx) => {
			const company = await ctx.db.get(companyId);
			if (!company) throw new Error("Expected the company.");
			const { _id, _creationTime, ...fields } = company;
			return await ctx.db.insert("companies", { ...fields, orgNumber: 987654321 });
		});
	type Billing = Doc<"companyApplications">["billing"];
	type Typed = Doc<"pendingCompanyApplications">["form"]["billing"];
	const insertBilling = async ({ address, email, ...rest }: Typed): Promise<Billing> => {
		if (!address || !email) return rest;
		const addressId = await t.run((ctx) => ctx.db.insert("billingAddresses", { address, email }));
		return { ...rest, addressId };
	};
	const apply = async (billing: Typed) => {
		const existing = await t.run((ctx) => ctx.db.query("semesters").first());
		const semesterId =
			existing?._id ?? (await insertSemester(t, { defaultEventStartTime: "16:15" }));
		if (!existing) {
			await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: DATE }));
		}
		return await insertApplication(t, semesterId, {
			companyId,
			status: "confirmed",
			assignedDate: DATE,
			billing: await insertBilling(billing),
		});
	};
	const getBilling = (applicationId: Id<"companyApplications">) =>
		t.run(async (ctx) => (await ctx.db.get(applicationId))?.billing);
	const getInvoiceRecipient = (applicationId: Id<"companyApplications">) =>
		runLive(t, async (ctx) => {
			const invoice = await findInvoice(ctx, { kind: "companyApplication", applicationId });
			const resolved = invoice && (await resolveInvoice(ctx, invoice));
			if (resolved?.kind !== "ready") return null;
			const { customer, yourReference } = resolved.details;
			return {
				address: customer.billingDetails,
				email: customer.email,
				reference: yourReference,
			};
		});
	const createEvent = (applicationId: Id<"companyApplications">) =>
		admin.mutation(applications.mutations.createEvent, { applicationId });
	return {
		t,
		companyId,
		createClient,
		admin,
		list,
		add,
		insertSecondCompany,
		apply,
		getBilling,
		getInvoiceRecipient,
		createEvent,
	};
}

describe("billing of an event", () => {
	it("joins the list once, beside the other addresses", async () => {
		const { apply, createEvent, list, add, getBilling, getInvoiceRecipient } =
			await createBillingFixture();
		await add(OSLO);
		const first = await apply({ ...BERGEN, reference: "Kari", ehfInvoice: true });
		expect(await list()).toEqual([OSLO]);
		await createEvent(first);
		expect(await list()).toEqual([OSLO, BERGEN]);
		expect(await getBilling(first)).toEqual({
			addressId: expect.any(String),
			reference: "Kari",
			ehfInvoice: true,
		});
		expect(await getInvoiceRecipient(first)).toEqual({ ...BERGEN, reference: "Kari" });

		const second = await apply({
			address: ` ${BERGEN.address.toUpperCase()} `,
			email: BERGEN.email.toUpperCase(),
			reference: "Ola",
		});
		await createEvent(second);
		expect(await list()).toEqual([OSLO, BERGEN]);
		expect((await getBilling(second))?.addressId).toBe((await getBilling(first))?.addressId);
		expect(await getInvoiceRecipient(second)).toEqual({ ...BERGEN, reference: "Ola" });
	});

	it("follows a corrected address, and keeps a deleted one", async () => {
		const { admin, companyId, add, apply, createEvent, getInvoiceRecipient } =
			await createBillingFixture();
		const addressId = await add(OSLO);
		const applicationId = await apply({ addressId, reference: "Kari" });
		await createEvent(applicationId);
		const corrected = { ...OSLO, address: "Storgata 11, 0155 Oslo" };
		await admin.mutation(billingAddresses.save, { companyId, addressId, ...corrected });
		expect(await getInvoiceRecipient(applicationId)).toEqual({ ...corrected, reference: "Kari" });

		await admin.mutation(billingAddresses.remove, { addressId });
		expect(await getInvoiceRecipient(applicationId)).toEqual({ ...corrected, reference: "Kari" });
		await admin.mutation(applications.mutations.updateDetails, {
			applicationId,
			details: { billing: { addressId, reference: "Ola" } },
		});
		expect(await getInvoiceRecipient(applicationId)).toEqual({ ...corrected, reference: "Ola" });
	});

	it("gets another address without touching the first one", async () => {
		const { admin, add, apply, createEvent, list, getInvoiceRecipient } =
			await createBillingFixture();
		const addressId = await add(OSLO);
		const [first, second] = [await apply({ addressId }), await apply({ addressId })];
		await createEvent(first);
		await createEvent(second);
		await admin.mutation(applications.mutations.updateDetails, {
			applicationId: second,
			details: { billing: { ...BERGEN, reference: "Ola" } },
		});
		expect(await list()).toEqual([OSLO, BERGEN]);
		expect(await getInvoiceRecipient(first)).toEqual({ ...OSLO, reference: undefined });
		expect(await getInvoiceRecipient(second)).toEqual({ ...BERGEN, reference: "Ola" });
	});
});

describe("choosing an address", () => {
	it("refuses a deleted one and one of another company", async () => {
		const { t, admin, add, apply, insertSecondCompany, getBilling } = await createBillingFixture();
		const deleted = await add(OSLO);
		await admin.mutation(billingAddresses.remove, { addressId: deleted });
		const companyId = await insertSecondCompany();
		const foreign = await t.run((ctx) =>
			ctx.db.insert("billingAddresses", { companyId, ...BERGEN }),
		);
		const applicationId = await apply(OSLO);
		const originalBilling = await getBilling(applicationId);
		for (const addressId of [deleted, foreign]) {
			expect(
				await getRefusalMessage(
					admin.mutation(applications.mutations.updateDetails, {
						applicationId,
						details: { billing: { addressId, reference: "Kari" } },
					}),
				),
			).toBe("Fakturaadressen finnes ikke lenger. Velg en annen.");
		}
		expect(await getBilling(applicationId)).toEqual(originalBilling);
	});

	it("shows everyone the addresses with a hidden email name", async () => {
		const { t, companyId, add, insertSecondCompany } = await createBillingFixture();
		await add(OSLO);
		await t.run((ctx) =>
			ctx.db.insert("billingAddresses", { companyId, address: "Merk PO-1", email: "" }),
		);
		expect(await t.query(billingAddresses.listMaskedAddresses, { companyId })).toEqual([
			{ _id: expect.any(String), address: OSLO.address, email: "f•••@fjordkode.no" },
		]);
		expect(
			await t.query(billingAddresses.listMaskedAddresses, {
				companyId: await insertSecondCompany(),
			}),
		).toEqual([]);
	});
});

describe("save and remove", () => {
	it.each([
		[{ address: " " }, "Skriv fakturaadressen."],
		[{ email: "faktura" }, "Skriv en gyldig fakturaepost."],
		[{ email: OSLO.email.toUpperCase() }, "Fakturaadressen er allerede lagt til."],
	])("refuses %o", async (input, message) => {
		const { companyId, admin, add, list } = await createBillingFixture();
		await add(OSLO);
		expect(
			await getRefusalMessage(
				admin.mutation(billingAddresses.save, { companyId, ...OSLO, ...input }),
			),
		).toBe(message);
		expect(await list()).toEqual([OSLO]);
	});

	it("refuses to edit an address through another company", async () => {
		const { admin, add, insertSecondCompany, list } = await createBillingFixture();
		const addressId = await add(OSLO);
		const companyId = await insertSecondCompany();
		expect(
			await getRefusalMessage(
				admin.mutation(billingAddresses.save, { companyId, addressId, ...BERGEN }),
			),
		).toBe("Fant ikke fakturaadressen.");
		expect(await list()).toEqual([OSLO]);
	});

	it("lets internals read and only admins change", async () => {
		const { t, companyId, createClient, add } = await createBillingFixture();
		const addressId = await add(OSLO);
		const [internal, student, admin] = [
			await createClient("internal"),
			await createClient(null),
			await createClient("admin"),
		];
		expect(await internal.query(billingAddresses.list, { companyId })).toHaveLength(1);
		for (const outsider of [student, t]) {
			await expect(outsider.query(billingAddresses.list, { companyId })).rejects.toThrow();
		}
		for (const reader of [internal, student, t]) {
			await expect(
				reader.mutation(billingAddresses.save, { companyId, ...BERGEN }),
			).rejects.toThrow();
			await expect(reader.mutation(billingAddresses.remove, { addressId })).rejects.toThrow();
		}
		await admin.mutation(billingAddresses.remove, { addressId });
		expect(await internal.query(billingAddresses.list, { companyId })).toEqual([]);
	});

	it("comes back alone or with its company", async () => {
		const { companyId, admin, add, list } = await createBillingFixture();
		const { undo } = api.deletions.mutations;
		const addressId = await add(OSLO);
		await add(BERGEN);
		const removal = await admin.mutation(billingAddresses.remove, { addressId });
		const company = await admin.mutation(api.companies.mutations.remove, { id: companyId });
		expect(await list()).toEqual([]);
		expect(await getRefusalMessage(admin.mutation(undo, { deletionId: removal.deletionId }))).toBe(
			"Bedriften til fakturaadressen er slettet. Gjenopprett den først.",
		);
		await admin.mutation(undo, { deletionId: company.deletionId });
		expect(await list()).toEqual([BERGEN]);
		await admin.mutation(undo, { deletionId: removal.deletionId });
		expect(await list()).toEqual([OSLO, BERGEN]);
	});
});
