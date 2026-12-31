import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import { getProductId, runLive, setup } from "../../../test/fixtures";
import type { ActionCtx } from "../../functions";
import { scheduleInvoice } from "../../invoicing/schedule";
import { formatData, type LookupResult } from "../lookups/define";
import { invoices } from "../lookups/invoices";

const company = "Testbedrift";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupInvoice(serviceAt = Date.now() - DAY_MS) {
	const { t, companyId } = await setup();
	const admin = await setupMember(t, { role: "admin" });
	const productId = await getProductId(t, "regularEvent");
	const insertInvoice = (reference: string, date: number) =>
		t.run(async (ctx) => {
			const orderId = await ctx.db.insert("jobListingOrders", {
				reference,
				submissionId: reference,
				status: "published",
				companyId,
				productId,
				productName: "Stillingsannonse",
				startup: false,
				quantity: 1,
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
			});
			await scheduleInvoice(ctx, { kind: "jobListingOrder", orderId }, date);
		});
	await insertInvoice("2026-1", serviceAt);
	const listStatuses = async () =>
		(await runLive(t, (ctx) => ctx.db.query("invoices").collect())).map(({ status }) => status);
	return { t, admin, insertInvoice, listStatuses };
}

const findInvoices = (
	{ caller }: Awaited<ReturnType<typeof setupMember>>,
	input: object = {},
	isChannel = false,
) => invoices.find({ runQuery: caller.query } as unknown as ActionCtx, input, isChannel);

describe("invoices", () => {
	it("are marked as sent, reopened and cancelled, with the amount on the card", async () => {
		const { admin, listStatuses } = await setupInvoice();
		const { card } = await admin.runAction("invoices.markSent", { company });
		expect(card?.changes).toEqual(
			expect.arrayContaining([
				{ label: "Bedrift", to: company },
				expect.objectContaining({
					label: "Beløp uten mva",
					to: expect.stringMatching(/5\s500/),
				}),
			]),
		);
		expect(await listStatuses()).toEqual(["sent"]);
		await admin.runAction("invoices.markUnsent", { company });
		expect(await listStatuses()).toEqual(["pending"]);
		await admin.runAction("invoices.cancel", { company });
		expect(await listStatuses()).toEqual(["cancelled"]);
		await admin.runAction("invoices.markSent", { company });
		expect(await listStatuses()).toEqual(["sent"]);
		expect(await admin.getProblem("invoices.cancel", { company })).toContain("Fant ingen");
	});

	it("are not marked as sent before the delivery", async () => {
		const { admin, listStatuses } = await setupInvoice(Date.now() + DAY_MS);
		expect(await admin.getProblem("invoices.markSent", { company })).not.toBeNull();
		expect(await listStatuses()).toEqual(["pending"]);
	});

	it("are told apart by the date of the delivery", async () => {
		const { admin, insertInvoice, listStatuses } = await setupInvoice();
		await insertInvoice("2026-2", Date.now() - 10 * DAY_MS);
		expect(await admin.getProblem("invoices.markSent", { company })).toContain("Flere passer");
		await admin.runAction("invoices.markSent", { company, serviceDate: "2026-12-19" });
		expect(await listStatuses()).toEqual(["pending", "sent"]);
	});

	it("are told apart by their id when they have the same date", async () => {
		const { t, admin, insertInvoice, listStatuses } = await setupInvoice();
		await insertInvoice("2026-2", Date.now() - DAY_MS);
		const target = { company, serviceDate: "2026-12-28" };
		const invoiceId = await runLive(
			t,
			async (ctx) => (await ctx.db.query("invoices").collect())[1]?._id ?? "",
		);
		expect(await admin.getProblem("invoices.markSent", target)).toContain(invoiceId);
		await admin.runAction("invoices.markSent", { ...target, invoiceId });
		expect(await listStatuses()).toEqual(["pending", "sent"]);
		for (const change of [{ invoiceId: "x" }, { invoiceId, company: "Fjordkode" }])
			expect(await admin.getProblem("invoices.markUnsent", { ...target, ...change })).toContain(
				"Fant ingen",
			);
	});

	it("are found behind hundreds of newer ones, by date and in the lookup", async () => {
		const { t, admin, listStatuses } = await setupInvoice(Date.now() - 100 * DAY_MS);
		await admin.runAction("invoices.markSent", { company });
		await runLive(t, async (ctx) => {
			const invoice = await ctx.db.query("invoices").first();
			const order = invoice?.source.kind === "jobListingOrder" ? invoice.source.orderId : null;
			const source = order && (await ctx.db.get(order));
			if (!invoice || !source) throw new Error("No invoice");
			const { _id, _creationTime, companyId: _companyId, ...fields } = source;
			const orderId = await ctx.db.insert("jobListingOrders", { ...fields, reference: "annen" });
			for (let index = 0; index < 500; index++)
				await ctx.db.insert("invoices", {
					source: { kind: "jobListingOrder", orderId },
					sourceKey: `annen-${index}`,
					serviceAt: Date.now() - DAY_MS,
					status: "sent",
				});
		});
		expect(await findInvoices(admin, { status: "sent", company })).toHaveLength(1);
		await admin.runAction("invoices.markUnsent", { company, serviceDate: "2026-09-20" });
		expect((await listStatuses())[0]).toBe("pending");
	});

	it("are closed to everyone but administrators", async () => {
		const { t, listStatuses } = await setupInvoice();
		for (const member of [
			await setupMember(t, { firstName: "Ola" }),
			await setupMember(t, { role: "editor", firstName: "Eva" }),
		]) {
			for (const action of ["markSent", "markUnsent", "cancel"])
				expect(await member.getProblem(`invoices.${action}`, { company })).toContain(
					"ikke tilgang",
				);
			expect(await findInvoices(member, { company })).toContain("Bare administratorer");
		}
		expect(await listStatuses()).toEqual(["pending"]);
	});
});

describe("looking up invoices", () => {
	it("gives the list, and the billing details of one company", async () => {
		const { admin } = await setupInvoice();
		const list = (await findInvoices(admin)) as LookupResult;
		expect(formatData(list.data)).toContain('"hasMore":false');
		expect(formatData(list.data)).toMatch(/"amountOre":"5\s500/);
		const [invoice] = (await findInvoices(admin, { company })) as LookupResult[];
		expect(formatData(invoice?.data)).toContain("Fakturaveien 1");
		expect(formatData(invoice?.data)).toContain("PO-42");
		expect(invoice?.path).toMatch(/^\/finance\?invoice=/);
		expect(await findInvoices(admin, { status: "sent" })).toEqual([]);
	});

	it("shows nothing in a channel", async () => {
		const { admin } = await setupInvoice();
		const answer = await findInvoices(admin, { company }, true);
		expect(answer).toContain("direktemelding");
		expect(answer).not.toContain(company);
	});
});
