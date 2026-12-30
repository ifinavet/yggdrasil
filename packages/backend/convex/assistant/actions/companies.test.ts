import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import { runLive, setup } from "../../../test/fixtures";

const company = "Testbedrift";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupAdmin() {
	const { t, companyId } = await setup();
	const admin = await setupMember(t, { role: "admin" });
	return {
		t,
		companyId,
		admin,
		getCompany: () => runLive(t, (ctx) => ctx.db.get(companyId)),
		listContacts: () => runLive(t, (ctx) => ctx.db.query("companyContacts").collect()),
		listAddresses: () => runLive(t, (ctx) => ctx.db.query("billingAddresses").collect()),
	};
}

describe("companies", () => {
	it("are changed, deleted and restored with their logo and number", async () => {
		const { admin, getCompany } = await setupAdmin();
		const originalCompany = await getCompany();
		await admin.runAction("companies.update", { company, name: "Nytt Navn AS" });
		expect(await getCompany()).toEqual({ ...originalCompany, name: "Nytt Navn AS" });

		const { proposalId } = await admin.runAction("companies.remove", { company: "Nytt Navn" });
		expect(await getCompany()).toBeNull();
		await admin.undo(proposalId);
		expect(await getCompany()).toMatchObject({ name: "Nytt Navn AS" });
	});

	it.each([
		["companies.update", { company, name: "X" }],
		["companies.remove", { company }],
		["companies.setMainSponsor", { company }],
		["companies.addContact", { company, name: "Ada", email: "ada@example.test" }],
		["products.setActive", { product: "Bedriftspresentasjon", isActive: false }],
	])("refuse %s from others than admins", async (action, input) => {
		const { t, getCompany } = await setupAdmin();
		const originalCompany = await getCompany();
		for (const member of [
			await setupMember(t, { firstName: "Ola" }),
			await setupMember(t, { role: "editor", firstName: "Eva" }),
			await setupMember(t, { position: "Leder", firstName: "Lea" }),
		])
			expect(await member.getProblem(action, input)).toContain("ikke tilgang");
		expect(await getCompany()).toEqual(originalCompany);
	});
});

describe("contacts and billing addresses", () => {
	it("are added, changed and removed with undo", async () => {
		const { admin, listContacts } = await setupAdmin();
		await admin.runAction("companies.addContact", {
			company,
			name: "Ada Eksempel",
			email: "ADA@example.test",
		});
		await admin.runAction("companies.updateContact", {
			company,
			contact: "Ada",
			phone: "41234567",
		});
		expect(await listContacts()).toMatchObject([
			{ name: "Ada Eksempel", email: "ada@example.test", phone: expect.stringContaining("4") },
		]);
		const { proposalId } = await admin.runAction("companies.removeContact", {
			company,
			contact: "Ada",
		});
		expect(await listContacts()).toEqual([]);
		await admin.undo(proposalId);
		expect(await listContacts()).toHaveLength(1);
	});

	it("need an email or a phone number", async () => {
		const { admin, listContacts } = await setupAdmin();
		expect(await admin.getProblem("companies.addContact", { company, name: "Ada" })).not.toBeNull();
		expect(await listContacts()).toEqual([]);
	});

	it("change one billing address at a time", async () => {
		const { admin, listAddresses } = await setupAdmin();
		await admin.runAction("companies.addBillingAddress", {
			company,
			address: "Testveien 1, 0373 Oslo",
			email: "faktura@example.test",
		});
		await admin.runAction("companies.updateBillingAddress", {
			company,
			currentAddress: "Testveien 1",
			email: "ny@example.test",
		});
		expect(await listAddresses()).toMatchObject([
			{ address: "Testveien 1, 0373 Oslo", email: "ny@example.test" },
		]);
		const { proposalId } = await admin.runAction("companies.removeBillingAddress", {
			company,
			address: "Testveien 1",
		});
		expect(await listAddresses()).toEqual([]);
		await admin.undo(proposalId);
		expect(await listAddresses()).toHaveLength(1);
	});
});

describe("products", () => {
	it("are created, priced and archived, never deleted", async () => {
		const { t, admin } = await setupAdmin();
		const findSavedProduct = () =>
			runLive(t, async (ctx) =>
				(await ctx.db.query("products").collect()).find(({ name }) => name.startsWith("Kurskveld")),
			);
		await admin.runAction("products.create", {
			name: "Kurskveld",
			category: "event",
			price: 20_000,
			startupPrice: 10_000,
		});
		expect(await findSavedProduct()).toMatchObject({ unitPriceOre: 2_000_000, active: true });
		const { card } = await admin.runAction("products.update", {
			product: "Kurskveld",
			price: 25_000,
		});
		expect(card?.changes).toHaveLength(1);
		expect(await findSavedProduct()).toMatchObject({ unitPriceOre: 2_500_000, vatRate: 25 });
		await admin.runAction("products.setActive", { product: "Kurskveld", isActive: false });
		expect(await findSavedProduct()).toMatchObject({ active: false });
	});
});
