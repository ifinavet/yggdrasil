import { describe, expect, it } from "vitest";
import {
	asUser,
	BILLING_ADDRESS,
	grantRole,
	insertApplication,
	insertEvent,
	insertSemester,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { cancelInvoice, exemptInvoice, scheduleInvoice } from "./schedule";

async function createInvoicingFixture(serviceAt = Date.now() - 86_400_000) {
	const { t, companyId } = await setup();
	const adminUser = await insertUser(t, "cfo@example.com");
	await grantRole(t, adminUser._id, "admin");
	const admin = asUser(t, adminUser);
	const productId = await t.run((ctx) =>
		ctx.db.insert("products", {
			name: "Stillingsannonse",
			shortDescription: "",
			longDescription: "",
			category: "job_listing",
			vatRate: 25,
			sortOrder: 1,
			active: true,
		}),
	);
	const orderId = await t.run(async (ctx) =>
		ctx.db.insert("jobListingOrders", {
			reference: "2026-42",
			submissionId: "submission-42",
			status: "published",
			companyId,
			productId,
			productName: "Stillingsannonse",
			startup: false,
			quantity: 2,
			priceOre: 550_000,
			contact: { name: "Kari", email: "kari@example.com" },
			billing: {
				addressId: await ctx.db.insert("billingAddresses", {
					companyId,
					address: "Fakturaveien 1",
					email: "faktura@example.com",
				}),
				reference: "PO-42",
			},
			ehfInvoice: true,
			note: "Faktura merkes med prosjekt 7781",
		}),
	);
	await t.run((ctx) => scheduleInvoice(ctx, { kind: "jobListingOrder", orderId }, serviceAt));
	const invoice = await t.run((ctx) => ctx.db.query("invoices").first());
	if (!invoice) throw new Error("Expected invoice");
	return { t, admin, companyId, productId, orderId, invoice, serviceAt };
}

async function list(
	admin: Awaited<ReturnType<typeof createInvoicingFixture>>["admin"],
	status: "pending" | "sent" | "cancelled",
	service?: { start: number; end: number },
) {
	return admin.query(api.invoicing.admin.list, {
		status,
		service,
		paginationOpts: { cursor: null, numItems: 30 },
	});
}

describe("manual invoice queue", () => {
	it("shows copyable billing fields and moves a delivered item to sent with a frozen snapshot", async () => {
		const f = await createInvoicingFixture();
		const pending = await list(f.admin, "pending");
		expect(pending.page).toMatchObject([{ companyName: "Testbedrift", amountOre: 550_000 }]);
		const initialInvoice = await f.admin.query(api.invoicing.admin.get, {
			invoiceId: f.invoice._id,
		});
		expect(initialInvoice?.preview).toMatchObject({
			kind: "ready",
			details: {
				customer: {
					email: "faktura@example.com",
					billingDetails: "Fakturaveien 1",
					ehfInvoice: true,
				},
				yourReference: "PO-42",
				comment: "Faktura merkes med prosjekt 7781",
				line: { unitPrice: 550_000, vatRate: 25 },
			},
		});

		await f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id });
		await f.t.run((ctx) =>
			ctx.db.patch(f.orderId, { priceOre: 750_000, note: "Endret etter sending" }),
		);
		expect(
			(await f.admin.query(api.invoicing.admin.get, { invoiceId: f.invoice._id }))?.preview,
		).toMatchObject({ details: { comment: "Faktura merkes med prosjekt 7781" } });
		expect((await list(f.admin, "pending")).page).toHaveLength(0);
		expect((await list(f.admin, "sent")).page).toMatchObject([{ amountOre: 550_000 }]);
		expect(
			(await f.admin.query(api.invoicing.admin.get, { invoiceId: f.invoice._id }))?.invoice.sentAt,
		).toBeTypeOf("number");

		const firstSentAt = (await f.t.run((ctx) => ctx.db.get(f.invoice._id)))?.everSentAt;
		expect(firstSentAt).toBeTypeOf("number");

		await f.admin.mutation(api.invoicing.admin.markUnsent, { invoiceId: f.invoice._id });
		expect((await list(f.admin, "pending")).page).toMatchObject([{ amountOre: 750_000 }]);
		expect((await f.t.run((ctx) => ctx.db.get(f.invoice._id)))?.everSentAt).toBe(firstSentAt);
		await f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id });
		expect((await f.t.run((ctx) => ctx.db.get(f.invoice._id)))?.everSentAt).toBe(firstSentAt);
	});

	it("lists invoices delivered from the start and before the end of a period", async () => {
		const f = await createInvoicingFixture();
		const { serviceAt } = f;
		const periods = [
			{ start: serviceAt, end: serviceAt + 1, count: 1 },
			{ start: serviceAt + 1, end: serviceAt + 2, count: 0 },
			{ start: serviceAt - 1, end: serviceAt, count: 0 },
		];
		const countByPeriod = (status: "pending" | "sent") =>
			Promise.all(
				periods.map(
					async ({ start, end }) => (await list(f.admin, status, { start, end })).page.length,
				),
			);
		const expected = periods.map(({ count }) => count);

		expect(await countByPeriod("pending")).toEqual(expected);
		expect(await countByPeriod("sent")).toEqual([0, 0, 0]);
		await f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id });
		expect(await countByPeriod("sent")).toEqual(expected);
	});

	it("shows the product and logo until they are removed", async () => {
		const f = await createInvoicingFixture();
		const loadSummary = async () => (await list(f.admin, "pending")).page[0];
		expect(await loadSummary()).toMatchObject({
			product: { _id: f.productId, name: "Stillingsannonse", category: "job_listing" },
			logoUrl: expect.stringMatching(/^https?:/),
		});
		await f.t.run(async (ctx) => {
			await ctx.db.delete(f.productId);
			await ctx.db.patch(f.companyId, { deletedAt: Date.now() });
		});
		expect(await loadSummary()).toMatchObject({ product: null, logoUrl: null });
	});

	it("names the product of an event over the one applied for", async () => {
		const f = await createInvoicingFixture();
		const eventId = await insertEvent(f.t, f.companyId, { eventStart: f.serviceAt });
		const semesterId = await insertSemester(f.t);
		const applicationId = await insertApplication(f.t, semesterId, {
			status: "confirmed",
			eventId,
			productId: f.productId,
		});
		await f.t.run(async (ctx) => {
			await ctx.db.delete(f.invoice._id);
			await scheduleInvoice(ctx, { kind: "companyApplication", applicationId }, f.serviceAt);
		});
		const loadProductName = async () => (await list(f.admin, "pending")).page[0]?.product?.name;
		expect(await loadProductName()).toBe("Stillingsannonse");

		await f.t.run(async (ctx) => {
			const productId = await ctx.db.insert("products", {
				name: "Stor bedpres",
				shortDescription: "",
				longDescription: "",
				category: "event",
				vatRate: 25,
				sortOrder: 2,
				active: true,
			});
			await ctx.db.patch(eventId, { product: { productId, name: "Stor bedpres" } });
		});
		expect(await loadProductName()).toBe("Stor bedpres");
		await f.t.run((ctx) => ctx.db.patch(applicationId, { eventId: undefined }));
		expect(await loadProductName()).toBe("Stillingsannonse");
		await f.t.run((ctx) => ctx.db.delete(applicationId));
		expect((await list(f.admin, "pending")).page[0]).toMatchObject({ product: null });
	});

	it.each(["editor", "internal"] as const)("hides invoices from an %s", async (role) => {
		const f = await createInvoicingFixture();
		const user = await insertUser(f.t, `${role}@example.com`);
		await grantRole(f.t, user._id, role);
		await expect(list(asUser(f.t, user), "pending")).rejects.toThrow();
		await expect(
			asUser(f.t, user).query(api.invoicing.admin.get, { invoiceId: f.invoice._id }),
		).rejects.toThrow();
	});

	it("names the company until it is removed", async () => {
		const f = await createInvoicingFixture();
		const getInvoiceCompany = async () =>
			(await f.admin.query(api.invoicing.admin.get, { invoiceId: f.invoice._id }))?.companyId;
		expect(await getInvoiceCompany()).toBe(f.companyId);

		await f.t.run((ctx) => ctx.db.patch(f.companyId, { deletedAt: Date.now() }));
		expect(await getInvoiceCompany()).toBeUndefined();
		const loadCompanyName = async () => (await list(f.admin, "pending")).page[0]?.companyName;
		expect(await loadCompanyName()).toBe("");

		await f.t.run(async (ctx) => {
			const newCompany = {
				orgNumber: "123456789",
				registryName: "NY BEDRIFT AS",
				displayName: "Ny bedrift",
				description: "",
				logo: await ctx.storage.store(new Blob(["logo"])),
			};
			await ctx.db.patch(f.orderId, { newCompany });
		});
		expect(await loadCompanyName()).toBe("Ny bedrift");
		await f.t.run((ctx) => ctx.db.patch(f.orderId, { companyId: undefined }));
		expect(await loadCompanyName()).toBe("Ny bedrift");
	});

	it("lists every invoice in the company history for admins only", async () => {
		const f = await createInvoicingFixture();
		const semesterId = await insertSemester(f.t);
		const applicationId = await insertApplication(f.t, semesterId, {
			orgNumber: "123456789",
			productId: f.productId,
		});
		await f.t.run((ctx) =>
			scheduleInvoice(ctx, { kind: "companyApplication", applicationId }, f.serviceAt),
		);
		await f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id });
		const listInvoiceHistory = async (viewer: typeof f.admin) =>
			(await viewer.query(api.companies.history.getHistory, { companyId: f.companyId }))
				.filter(({ id }) => id.startsWith("invoice-"))
				.map(({ label, detail, href }) => ({ label, detail, href }));

		expect(await listInvoiceHistory(f.admin)).toEqual([
			{
				label: "Faktura: Stillingsannonse, bestilling 2026-42",
				detail: "Sendt",
				href: `/finance?invoice=${f.invoice._id}`,
			},
			{
				label: "Faktura",
				detail: "Til fakturering",
				href: expect.stringMatching(/^\/finance\?invoice=/),
			},
		]);

		const editor = await insertUser(f.t, "editor@example.com");
		await grantRole(f.t, editor._id, "editor");
		expect(await listInvoiceHistory(asUser(f.t, editor))).toEqual([]);
	});

	it("does not allow marking a future event or an incomplete invoice as sent", async () => {
		const f = await createInvoicingFixture(Date.now() + 86_400_000);
		await expect(
			f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id }),
		).rejects.toThrow();
		await f.t.run((ctx) => ctx.db.patch(f.orderId, { status: "rejected" }));
		await expect(
			f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id }),
		).rejects.toThrow();
	});

	it("keeps one record per sale, updates its date, and never reopens a sent record automatically", async () => {
		const f = await createInvoicingFixture();
		await f.t.run((ctx) =>
			scheduleInvoice(ctx, { kind: "jobListingOrder", orderId: f.orderId }, f.serviceAt + 1_000),
		);
		expect(await f.t.run((ctx) => ctx.db.query("invoices").collect())).toHaveLength(1);
		await f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id });
		await f.t.run((ctx) =>
			scheduleInvoice(ctx, { kind: "jobListingOrder", orderId: f.orderId }, f.serviceAt + 2_000),
		);
		expect((await f.t.run((ctx) => ctx.db.get(f.invoice._id)))?.status).toBe("sent");
	});

	it("includes completed company events and restricts changes to admins", async () => {
		const f = await createInvoicingFixture();
		const eventProductId = await f.t.run((ctx) =>
			ctx.db.insert("products", {
				name: "Bedriftspresentasjon",
				shortDescription: "",
				longDescription: "",
				category: "event",
				unitPriceOre: 3_000_000,
				vatRate: 25,
				sortOrder: 2,
				active: true,
			}),
		);
		const eventId = await insertEvent(f.t, f.companyId, {
			eventStart: Date.now() - 86_400_000,
			product: { productId: eventProductId, name: "Bedriftspresentasjon", unitPriceOre: 3_000_000 },
		});
		const semesterId = await insertSemester(f.t);
		const applicationId = await insertApplication(f.t, semesterId, {
			status: "confirmed",
			eventId,
			productId: eventProductId,
		});
		await f.t.run((ctx) =>
			scheduleInvoice(ctx, { kind: "companyApplication", applicationId }, Date.now() - 86_400_000),
		);
		const eventInvoiceId = (await f.t.run((ctx) => ctx.db.query("invoices").order("desc").first()))
			?._id as Id<"invoices">;
		const detail = await f.admin.query(api.invoicing.admin.get, { invoiceId: eventInvoiceId });
		expect(detail?.companyId).toBe(f.companyId);
		expect(detail?.preview).toMatchObject({
			kind: "ready",
			details: {
				line: { unitPrice: 3_000_000 },
				customer: { billingDetails: BILLING_ADDRESS.address },
				yourReference: "PO-2027-014",
			},
		});

		const editor = await insertUser(f.t, "editor@example.com");
		await grantRole(f.t, editor._id, "editor");
		await expect(
			asUser(f.t, editor).mutation(api.invoicing.admin.markSent, { invoiceId: eventInvoiceId }),
		).rejects.toThrow();
		await f.admin.mutation(api.invoicing.admin.cancel, { invoiceId: eventInvoiceId });
		expect((await list(f.admin, "cancelled")).page).toHaveLength(1);
	});

	it("keeps invalid sources visible for review", async () => {
		const f = await createInvoicingFixture();
		await f.t.run((ctx) => ctx.db.patch(f.companyId, { registryName: "TESTBEDRIFT AS" }));
		const renamed = await f.admin.query(api.invoicing.admin.get, { invoiceId: f.invoice._id });
		expect(renamed?.preview).toMatchObject({
			kind: "ready",
			details: { customer: { name: "TESTBEDRIFT AS", billingDetails: "Fakturaveien 1" } },
		});

		await f.t.run((ctx) => ctx.db.delete(f.productId));
		expect(
			(await f.admin.query(api.invoicing.admin.get, { invoiceId: f.invoice._id }))?.preview,
		).toMatchObject({ kind: "ready", details: { line: { vatRate: 25 } } });
		await f.t.run((ctx) => ctx.db.delete(f.companyId));
		expect(
			(await f.admin.query(api.invoicing.admin.get, { invoiceId: f.invoice._id }))?.preview,
		).toMatchObject({ kind: "fail" });
		expect((await list(f.admin, "pending")).page[0]?.issue).toContain("Fant ikke bedriften");
		await f.t.run((ctx) => ctx.db.delete(f.orderId));
		expect((await list(f.admin, "pending")).page[0]).toMatchObject({
			companyName: "",
			issue: "Grunnlaget er ikke lenger aktivt.",
		});
		await expect(
			f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id }),
		).rejects.toThrow();
	});

	it("resolves event prices from products and reports withdrawn or missing sources", async () => {
		const f = await createInvoicingFixture();
		const productId = await f.t.run((ctx) =>
			ctx.db.insert("products", {
				name: "Ordinær bedriftspresentasjon",
				shortDescription: "",
				longDescription: "",
				category: "event",
				unitPriceOre: 3_000_000,
				vatRate: 25,
				sortOrder: 2,
				active: true,
			}),
		);
		const eventId = await insertEvent(f.t, f.companyId, { eventStart: Date.now() - 86_400_000 });
		const semesterId = await insertSemester(f.t);
		const applicationId = await insertApplication(f.t, semesterId, {
			status: "confirmed",
			eventId,
			productId,
		});
		await f.t.run((ctx) =>
			scheduleInvoice(ctx, { kind: "companyApplication", applicationId }, Date.now() - 86_400_000),
		);
		const invoiceId = (await f.t.run((ctx) => ctx.db.query("invoices").order("desc").first()))
			?._id as Id<"invoices">;
		expect((await f.admin.query(api.invoicing.admin.get, { invoiceId }))?.preview).toMatchObject({
			kind: "ready",
			details: { line: { description: "Ordinær bedriftspresentasjon", unitPrice: 3_000_000 } },
		});

		await f.t.run((ctx) => ctx.db.patch(productId, { active: false }));
		expect((await f.admin.query(api.invoicing.admin.get, { invoiceId }))?.preview).toMatchObject({
			kind: "ready",
		});
		await f.t.run((ctx) =>
			ctx.db.patch(eventId, { product: { productId, name: "Ordinær bedriftspresentasjon" } }),
		);
		await f.t.run((ctx) => ctx.db.patch(productId, { unitPriceOre: undefined }));
		expect((await f.admin.query(api.invoicing.admin.get, { invoiceId }))?.preview).toMatchObject({
			kind: "fail",
			missing: { kind: "price", productId },
		});
		await f.t.run((ctx) => ctx.db.delete(productId));
		expect((await f.admin.query(api.invoicing.admin.get, { invoiceId }))?.preview).toMatchObject({
			kind: "fail",
			missing: { kind: "product", eventId },
		});
		await f.t.run((ctx) => ctx.db.patch(applicationId, { status: "withdrawn" }));
		expect((await f.admin.query(api.invoicing.admin.get, { invoiceId }))?.preview).toMatchObject({
			kind: "cancel",
		});
		await f.t.run((ctx) => ctx.db.delete(applicationId));
		expect((await f.admin.query(api.invoicing.admin.get, { invoiceId }))?.invoice.companyName).toBe(
			"",
		);
	});

	it("registers a cancelled invoice that was already sent, and undoing it restores the cancellation", async () => {
		const f = await createInvoicingFixture();
		const args = { invoiceId: f.invoice._id };
		const loadStoredInvoice = () => f.t.run((ctx) => ctx.db.get(f.invoice._id));
		await f.t.run((ctx) =>
			exemptInvoice(ctx, { kind: "jobListingOrder", orderId: f.orderId }, f.serviceAt),
		);
		await f.admin.mutation(api.invoicing.admin.markSent, args);
		expect(await loadStoredInvoice()).toMatchObject({
			status: "sent",
			sentDetails: { line: { unitPrice: 550_000 } },
		});
		await f.admin.mutation(api.invoicing.admin.markUnsent, args);
		expect(await loadStoredInvoice()).toMatchObject({
			status: "cancelled",
			cancelledForSponsor: true,
		});
		expect((await loadStoredInvoice())?.cancelledBeforeSent).toBeUndefined();

		await f.t.run((ctx) => ctx.db.patch(f.orderId, { status: "rejected" }));
		await expect(f.admin.mutation(api.invoicing.admin.markSent, args)).rejects.toThrow("komplett");
	});

	it("guards status changes and lets a cancelled source be rescheduled", async () => {
		const f = await createInvoicingFixture();
		await expect(
			f.admin.mutation(api.invoicing.admin.markUnsent, { invoiceId: f.invoice._id }),
		).rejects.toThrow();
		await f.t.run((ctx) => cancelInvoice(ctx, { kind: "jobListingOrder", orderId: f.orderId }));
		expect((await f.t.run((ctx) => ctx.db.get(f.invoice._id)))?.status).toBe("cancelled");
		await f.t.run((ctx) => cancelInvoice(ctx, { kind: "jobListingOrder", orderId: f.orderId }));
		await expect(
			f.admin.mutation(api.invoicing.admin.cancel, { invoiceId: f.invoice._id }),
		).rejects.toThrow();
		await f.t.run((ctx) =>
			scheduleInvoice(ctx, { kind: "jobListingOrder", orderId: f.orderId }, f.serviceAt),
		);
		expect((await f.t.run((ctx) => ctx.db.get(f.invoice._id)))?.status).toBe("pending");
		await f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id });
		await expect(
			f.admin.mutation(api.invoicing.admin.markSent, { invoiceId: f.invoice._id }),
		).rejects.toThrow();
		await expect(
			f.admin.mutation(api.invoicing.admin.cancel, { invoiceId: f.invoice._id }),
		).rejects.toThrow();
		await f.t.run((ctx) => cancelInvoice(ctx, { kind: "jobListingOrder", orderId: f.orderId }));
		const sent = await list(f.admin, "sent");
		expect(sent.page).toMatchObject([{ companyName: "Testbedrift" }]);
		await f.t.run((ctx) => ctx.db.delete(f.orderId));
		expect((await list(f.admin, "sent")).page).toMatchObject([{ companyName: "Testbedrift" }]);
		await f.t.run((ctx) => ctx.db.delete(f.invoice._id));
		expect(await f.admin.query(api.invoicing.admin.get, { invoiceId: f.invoice._id })).toBeNull();
	});
});
