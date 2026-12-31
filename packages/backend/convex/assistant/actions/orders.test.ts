import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import { runLive, setup } from "../../../test/fixtures";

const order = "JOB-2026-07";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupOrder({ hasCompanyUpdate = false } = {}) {
	const { t, companyId } = await setup();
	const intern = await setupMember(t);
	const { orderId, itemId } = await t.run(async (ctx) => {
		const productId = await ctx.db.insert("products", {
			name: "Stillingsannonse",
			shortDescription: "",
			longDescription: "",
			category: "job_listing",
			vatRate: 25,
			sortOrder: 0,
			active: true,
		});
		const orderId = await ctx.db.insert("jobListingOrders", {
			reference: order,
			submissionId: "assistant-order",
			status: "confirmed",
			companyId,
			productId,
			productName: "Stillingsannonse",
			startup: false,
			quantity: 1,
			priceOre: 500_000,
			contact: { name: "Ada Eksempel", email: "ada@example.test" },
			confirmedAt: Date.now(),
		});
		const itemId = await ctx.db.insert("jobListingOrderItems", {
			orderId,
			position: 0,
			title: "Utvikler",
			teaser: "Bli med",
			description: "<p>Vi søker en utvikler.</p>",
			applicationUrl: "https://example.test/jobb",
			deadline: "2027-02-01",
			type: "Fulltid",
		});
		if (hasCompanyUpdate)
			await ctx.db.insert("companyUpdateRequests", {
				companyId,
				orderId,
				changes: { displayName: "Nytt Navn AS" },
				previous: { displayName: "Testbedrift" },
				status: "pending",
			});
		return { orderId, itemId };
	});
	return {
		t,
		intern,
		itemId,
		getOrder: () => t.run((ctx) => ctx.db.get(orderId)),
		getItem: () => t.run((ctx) => ctx.db.get(itemId)),
		getCompany: () => t.run((ctx) => ctx.db.get(companyId)),
		listListings: () => runLive(t, (ctx) => ctx.db.query("jobListings").collect()),
	};
}

describe("orders from companies", () => {
	it("are published with the price and recipient on the card", async () => {
		const { intern, getOrder, listListings } = await setupOrder();
		const { card } = await intern.runAction("orders.approve", { order: "testbedrift" });
		expect(card?.title).toBe("Publiser annonsene fra Testbedrift (JOB-2026-07) og send dem e-post");
		expect(card?.changes).toMatchObject([
			{
				label: "Annonse 1",
				to: "Utvikler\nAnsettelsesform: Fulltid\nSøknadsfrist: mandag 1. februar 2027\nSøknadslenke: https://example.test/jobb\n\nBli med\n\nVi søker en utvikler.",
			},
			{ label: "Pris", to: expect.stringMatching(/^5\s000/) },
			{ label: "E-post til", to: "ada@example.test" },
			{ label: "Faktura", to: "Legges i listen over fakturaer som skal sendes" },
		]);
		expect(await getOrder()).toMatchObject({ status: "published", decidedBy: intern._id });
		expect(await listListings()).toMatchObject([{ title: "Utvikler", published: true }]);
		expect(await intern.getProblem("orders.approve", { order })).toContain("Ingen bestillinger");
	});

	it("are shown again when a listing changed after the card was made", async () => {
		const { t, intern, itemId, getOrder } = await setupOrder();
		const id = await intern.createProposal("orders.approve", { order });
		await t.run((ctx) => ctx.db.patch(itemId, { description: "<p>Ny tekst</p>" }));
		await intern.confirm(id);
		expect(await getOrder()).toMatchObject({ status: "confirmed" });
		const proposal = await intern.get(id);
		expect(proposal).toMatchObject({ status: "open", isOutdated: true });
		expect(proposal?.card.changes[0]?.to).toContain("Ny tekst");
		await intern.confirm(id);
		expect(await getOrder()).toMatchObject({ status: "published" });
	});

	it("are rejected with a reason", async () => {
		const { intern, getOrder, listListings } = await setupOrder();
		expect(await intern.getProblem("orders.reject", { order, reason: " " })).not.toBeNull();
		await intern.runAction("orders.reject", { order, reason: "Ikke relevant for informatikk" });
		expect(await getOrder()).toMatchObject({
			status: "rejected",
			rejectionReason: "Ikke relevant for informatikk",
		});
		expect(await listListings()).toEqual([]);
	});

	it("say that the new company details are rejected too", async () => {
		const { t, intern } = await setupOrder({ hasCompanyUpdate: true });
		const { card } = await intern.runAction("orders.reject", { order, reason: "Ikke relevant" });
		expect(card?.changes).toContainEqual({
			label: "Endret bedriftsinformasjon",
			to: "Avvises også",
		});
		expect(await t.run((ctx) => ctx.db.query("companyUpdateRequests").first())).toMatchObject({
			status: "rejected",
		});
	});

	it("are found by the exact name before a longer one", async () => {
		const { t, intern, getOrder } = await setupOrder();
		await t.run(async (ctx) => {
			const [order] = await ctx.db.query("jobListingOrders").collect();
			const [company] = await ctx.db.query("companies").collect();
			if (!order || !company) return;
			const { _id, _creationTime, ...companyFields } = company;
			const companyId = await ctx.db.insert("companies", {
				...companyFields,
				name: "Testbedrift Nord",
				orgNumber: 924773189,
			});
			const { _id: orderId, _creationTime: createdAt, ...orderFields } = order;
			await ctx.db.insert("jobListingOrders", {
				...orderFields,
				companyId,
				reference: "JOB-2026-08",
				submissionId: "other-order",
			});
		});
		await intern.runAction("orders.reject", { order: "testbedrift", reason: "Ikke relevant" });
		expect(await getOrder()).toMatchObject({ status: "rejected" });
	});

	it("are corrected one field at a time", async () => {
		const { intern, getItem } = await setupOrder();
		const originalItem = await getItem();
		await intern.runAction("orders.updateListing", {
			order,
			listing: "Utvikler",
			deadline: "2027-03-01",
		});
		expect(await getItem()).toEqual({ ...originalItem, deadline: "2027-03-01" });
	});

	it.each([
		[true, "Nytt Navn AS"],
		[false, "Testbedrift"],
	])("settle the company's own change first, approved %s", async (isApproved, name) => {
		const { intern, getCompany } = await setupOrder({ hasCompanyUpdate: true });
		expect(await intern.getProblem("orders.approve", { order })).toContain("først");
		const { card } = await intern.runAction("orders.decideCompanyUpdate", { order, isApproved });
		expect(card?.changes).toEqual([
			isApproved
				? { label: "Navn", from: "Testbedrift", to: "Nytt Navn AS" }
				: { label: "Navn som avvises", to: "Nytt Navn AS" },
		]);
		expect(await getCompany()).toMatchObject({ name });
		expect(await intern.getProblem("orders.approve", { order })).toBeNull();
	});
});
