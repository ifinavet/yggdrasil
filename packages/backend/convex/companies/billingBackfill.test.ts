import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	asUser,
	BILLING_ADDRESS,
	getProductId,
	grantRole,
	insertApplication,
	insertEvent,
	insertSemester,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";

const COMPANY = { address: "Storgata 1, 0155 Oslo", email: "faktura@fjordkode.no" };
const ORDER = { address: "Bryggen 2, 5003 Bergen", email: "bergen@fjordkode.no" };
const DETAILS = "Merk PO-1";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function fixture() {
	const { t, companyId } = await setup();
	const productId = await getProductId(t, "jobListing");
	const semesterId = await insertSemester(t);
	const eventId = await insertEvent(t, companyId);
	const insertOrder = (fields: Partial<Doc<"jobListingOrders">>) =>
		t.run((ctx) =>
			ctx.db.insert("jobListingOrders", {
				reference: "1",
				submissionId: "1",
				status: "published",
				companyId,
				productId,
				productName: "Annonse",
				startup: false,
				quantity: 1,
				priceOre: 100,
				contact: { name: "Kari", email: COMPANY.email },
				...fields,
			}),
		);
	const orders = {
		own: await insertOrder({ billing: { ...ORDER, reference: "Ola" } }),
		fromCompany: await insertOrder({}),
		rejected: await insertOrder({
			status: "rejected",
			billing: { address: "Avslått 1", email: "nei@example.test", reference: "Per" },
			companyChanges: { displayName: "Ny", billing: { ...ORDER, reference: "Ola" } },
		}),
	};
	const legacy = { email: COMPANY.email, details: DETAILS, ehfInvoice: true };
	const applications = {
		withEvent: await insertApplication(t, semesterId, { eventId, billing: legacy }),
		without: await insertApplication(t, semesterId, { billing: legacy }),
		deleted: await insertApplication(t, semesterId, { billing: legacy, deletedAt: 1 }),
		empty: await insertApplication(t, semesterId, { billing: {} }),
		blank: await insertApplication(t, semesterId, {
			billing: { address: " ", email: "", details: "", reference: "PO-1" },
		}),
		linked: await insertApplication(t, semesterId),
	};
	const requestId = await t.run(async (ctx) => {
		await ctx.db.patch(companyId, { billing: { ...COMPANY, reference: "Kari" } });
		return await ctx.db.insert("companyUpdateRequests", {
			companyId,
			orderId: orders.own,
			changes: { displayName: "Ny", billing: { ...ORDER, reference: "Ola" } },
			previous: { displayName: "Gammel", billing: { ...COMPANY, reference: "Kari" } },
			status: "approved",
		});
	});
	const pendingId = await t.run(async (ctx) => {
		const application = await ctx.db.get(applications.empty);
		if (!application) throw new Error("Expected the application.");
		const { orgNumber, contact, description, availableDates, venue, wantsToUseEscape } =
			application;
		return await ctx.db.insert("pendingCompanyApplications", {
			semesterId,
			submissionId: "waiting",
			registry: application.registry,
			submittedAt: 1,
			form: {
				orgNumber,
				contact,
				description,
				availableDates,
				venue,
				wantsToUseEscape,
				productId: application.productId,
				minStudents: 1,
				maxStudents: 2,
				foodAndDrinks: false,
				foodPurchasedBy: "undecided",
				targetDegrees: [],
				targetStudyPrograms: [],
				consent: true,
				billing: legacy,
			},
		});
	});
	return { t, companyId, orders, applications, requestId, pendingId };
}

it("moves every stored address to the list once", async () => {
	const { t, companyId, orders, applications, requestId, pendingId } = await fixture();
	const admin = await insertUser(t, "admin@example.test");
	await grantRole(t, admin._id, "super-admin");

	const state = () =>
		t.run(async (ctx) => {
			const show = async ({ billing }: Pick<Doc<"companyApplications">, "billing">) => {
				const { addressId, ...rest } = billing;
				const saved = addressId ? await ctx.db.get(addressId) : null;
				return {
					...rest,
					...(saved && {
						saved: [saved.address, saved.email, saved.companyId === companyId],
					}),
				};
			};
			const shown = async (id: (typeof orders)["own"] | (typeof applications)["empty"]) => {
				const row = await ctx.db.get(id);
				return row?.billing ? await show({ billing: row.billing }) : null;
			};
			const request = await ctx.db.get(requestId);
			return {
				company: (await ctx.db.get(companyId))?.billing,
				list: (
					await ctx.db
						.query("billingAddresses")
						.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
						.collect()
				).map(({ address }) => address),
				count: (await ctx.db.query("billingAddresses").collect()).length,
				own: await shown(orders.own),
				fromCompany: await shown(orders.fromCompany),
				rejected: await shown(orders.rejected),
				rejectedChanges: (await ctx.db.get(orders.rejected))?.companyChanges,
				withEvent: await shown(applications.withEvent),
				without: await shown(applications.without),
				deleted: await shown(applications.deleted),
				empty: await shown(applications.empty),
				blank: await shown(applications.blank),
				linked: await shown(applications.linked),
				pending: (await ctx.db.get(pendingId))?.form.billing,
				request: [request?.changes, request?.previous],
			};
		});

	const typed = [DETAILS, COMPANY.email];
	for (let run = 0; run < 2; run++) {
		await asUser(t, admin).mutation(api.companies.billingBackfill.runAll, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);
		expect(await state()).toEqual({
			company: undefined,
			list: [ORDER.address, COMPANY.address, DETAILS],
			count: 7,
			own: { reference: "Ola", saved: [ORDER.address, ORDER.email, true] },
			fromCompany: { reference: "Kari", saved: [COMPANY.address, COMPANY.email, true] },
			rejected: { reference: "Per", saved: ["Avslått 1", "nei@example.test", false] },
			rejectedChanges: { displayName: "Ny" },
			withEvent: { ehfInvoice: true, saved: [...typed, true] },
			without: { ehfInvoice: true, saved: [...typed, false] },
			deleted: { ehfInvoice: true, saved: [...typed, false] },
			empty: {},
			blank: { reference: "PO-1" },
			linked: {
				reference: "PO-2027-014",
				saved: [BILLING_ADDRESS.address, BILLING_ADDRESS.email, false],
			},
			pending: { address: DETAILS, email: COMPANY.email, ehfInvoice: true },
			request: [{ displayName: "Ny" }, { displayName: "Gammel" }],
		});
	}
});

it("clears old text that a finished move left behind", async () => {
	const { t, orders, applications } = await fixture();
	const admin = await insertUser(t, "admin@example.test");
	await grantRole(t, admin._id, "super-admin");
	const run = async (job: "runAll" | "moveAgain") => {
		await asUser(t, admin).mutation(api.companies.billingBackfill[job], {});
		await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);
	};
	const billing = () =>
		t.run(async (ctx) => [
			(await ctx.db.get(orders.own))?.billing,
			(await ctx.db.get(applications.deleted))?.billing,
		]);
	await run("runAll");
	const moved = await billing();
	const leftovers = [
		{ ...moved[0], address: "", email: "" },
		{ ...moved[1], details: DETAILS },
	];
	await t.run(async (ctx) => {
		await ctx.db.patch(orders.own, { billing: leftovers[0] });
		await ctx.db.patch(applications.deleted, { billing: leftovers[1] });
	});

	await run("runAll");
	expect(await billing()).toEqual(leftovers);
	await run("moveAgain");
	expect(await billing()).toEqual(moved);
});

it.each(["runAll", "moveAgain"] as const)("refuses %s to all but super-admins", async (job) => {
	const { t } = await setup();
	const user = await insertUser(t, "admin@example.test");
	await grantRole(t, user._id, "admin");
	for (const client of [t, asUser(t, user)]) {
		await expect(client.mutation(api.companies.billingBackfill[job], {})).rejects.toThrow();
	}
});
