import { HUGIN_URL } from "@workspace/shared/constants";
import { LOGO_MESSAGES } from "@workspace/shared/logo";
import { formatNokFromOre } from "@workspace/shared/products";
import { getOsloDay } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectEmails, extractToken, mockEmailSending } from "../../test/confirmationEmails";
import {
	asUser,
	BILLING_ADDRESS,
	DAY_IN_MS,
	getRefusalMessage,
	grantRole,
	insertUser,
	setup,
	type TestBackend,
	uploadLogo,
} from "../../test/fixtures";
import { listAll } from "../../test/mail";
import { buildBrregUnit, stubRegistries, VALID_ORG_NUMBER } from "../../test/registryFetch";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const LISTING_PRODUCT = {
	name: "Stillingsannonse",
	shortDescription: "Annonse på ifinavet.no",
	longDescription: "",
	category: "job_listing" as const,
	vatRate: 25,
	volumeTiers: [
		{ quantity: 1, totalPriceOre: 300_000 },
		{ quantity: 2, totalPriceOre: 550_000 },
		{ quantity: 3, totalPriceOre: 750_000 },
	],
	startupPriceOre: 50_000,
	sortOrder: 1,
	active: true,
};

const billing = { ...BILLING_ADDRESS, reference: "Ingrid" };

function calculateFutureDate(days: number) {
	return getOsloDay(Date.now() + days * DAY_IN_MS);
}

function buildListing(title: string) {
	return {
		title,
		teaser: "Bli med og bygg betalingsløsninger.",
		description: "<p>Du jobber med backend.</p><script>alert(1)</script>",
		applicationUrl: "https://fjordkode.no/jobb",
		deadline: calculateFutureDate(30),
		type: "Fulltid",
	};
}

let submissionCounter = 0;
function generateSubmissionId() {
	submissionCounter += 1;
	return `order-${submissionCounter}-abcdef`;
}

async function createOrderFixture() {
	const { t, companyId } = await setup();
	const productId = await t.run((ctx) => ctx.db.insert("products", LISTING_PRODUCT));
	const admin = await insertUser(t, "admin@ifinavet.no");
	await grantRole(t, admin._id, "internal");
	return { t, companyId, productId, adminId: admin._id, adminClient: asUser(t, admin) };
}

type Fixture = Awaited<ReturnType<typeof createOrderFixture>>;

function buildExistingCompanyForm(f: Fixture, overrides: Record<string, unknown> = {}) {
	return {
		company: { kind: "existing" as const, companyId: f.companyId },
		productId: f.productId,
		startup: false,
		listings: [buildListing("Backendutvikler"), buildListing("Frontendutvikler")],
		contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no", phone: "+47 412 34 567" },
		billing,
		ehfInvoice: false,
		confirmAmount: true as const,
		...overrides,
	};
}

async function submitOrder(
	t: TestBackend,
	form: Record<string, unknown>,
	submissionId = generateSubmissionId(),
) {
	const spy = mockEmailSending();
	// biome-ignore lint/suspicious/noExplicitAny: tests send deliberately partial forms.
	await t.action(api.jobListingOrders.submit.submit, { form: form as any, submissionId });
	const emails = collectEmails(spy);
	spy.mockClear();
	return { emails, token: emails.length ? extractToken(emails[0]?.html) : undefined, submissionId };
}

async function loadOrders(t: TestBackend) {
	return t.run((ctx) => ctx.db.query("jobListingOrders").collect());
}

async function loadSingleOrder(t: TestBackend) {
	const [order] = await loadOrders(t);
	if (!order) throw new Error("No order");
	return order;
}

async function listAddresses(t: TestBackend, companyId?: Id<"companies">) {
	const rows = await t.run((ctx) => ctx.db.query("billingAddresses").collect());
	return rows
		.filter((row) => row.companyId === companyId)
		.map(({ address, email }) => ({ address, email }));
}

beforeEach(() => {
	stubRegistries({ unit: buildBrregUnit() });
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("submit", () => {
	it("stores the order unconfirmed and emails a confirmation link", async () => {
		const f = await createOrderFixture();
		const { emails } = await submitOrder(f.t, buildExistingCompanyForm(f));

		const order = await loadSingleOrder(f.t);
		expect(order).toMatchObject({
			status: "awaiting_email",
			quantity: 2,
			priceOre: 550_000,
			productName: "Stillingsannonse",
			billing: { addressId: expect.any(String), reference: billing.reference },
		});
		expect(await listAddresses(f.t)).toEqual([BILLING_ADDRESS]);
		expect(order.reference).toMatch(/^JL-\d{4}-0001$/);
		expect(emails).toHaveLength(1);
		expect(emails[0]?.to).toBe("ingrid@fjordkode.no");
		expect(emails[0]?.html).toContain(`${HUGIN_URL}/bestill-stillingsannonse/bekreft#token=`);
	});

	it("treats an order without an EHF answer as no EHF", async () => {
		const f = await createOrderFixture();
		const { ehfInvoice: _ehfInvoice, ...form } = buildExistingCompanyForm(f);
		await submitOrder(f.t, form);

		expect((await loadSingleOrder(f.t)).ehfInvoice).toBe(false);
	});

	it("stores EHF on the order", async () => {
		const f = await createOrderFixture();
		await submitOrder(f.t, buildExistingCompanyForm(f, { ehfInvoice: true }));
		expect((await loadSingleOrder(f.t)).ehfInvoice).toBe(true);
	});

	it("prices a startup order per listing", async () => {
		const f = await createOrderFixture();
		await submitOrder(f.t, buildExistingCompanyForm(f, { startup: true }));
		expect((await loadSingleOrder(f.t)).priceOre).toBe(100_000);
	});

	it("strips scripts from listing descriptions", async () => {
		const f = await createOrderFixture();
		await submitOrder(f.t, buildExistingCompanyForm(f));
		const items = await f.t.run((ctx) => ctx.db.query("jobListingOrderItems").collect());
		expect(items.map((item) => item.description)).toEqual([
			"<p>Du jobber med backend.</p>",
			"<p>Du jobber med backend.</p>",
		]);
	});

	it("reuses the order when the same submission is sent twice", async () => {
		const f = await createOrderFixture();
		const first = await submitOrder(f.t, buildExistingCompanyForm(f));
		const second = await submitOrder(f.t, buildExistingCompanyForm(f), first.submissionId);

		expect(await loadOrders(f.t)).toHaveLength(1);
		expect(second.token).not.toBe(first.token);
	});

	it("ignores a submission with the honeypot filled in", async () => {
		const f = await createOrderFixture();
		await f.t.action(api.jobListingOrders.submit.submit, {
			form: buildExistingCompanyForm(f),
			submissionId: generateSubmissionId(),
			website: "https://spam.example",
		});
		expect(await loadOrders(f.t)).toHaveLength(0);
	});

	it.each([
		[{ reference: "Ingrid" }, "Skriv fakturaadressen."],
		[{ ...BILLING_ADDRESS, reference: "" }, "Skriv en referanseperson."],
	])("refuses billing with only %o", async (given, message) => {
		const f = await createOrderFixture();
		expect(
			await getRefusalMessage(submitOrder(f.t, buildExistingCompanyForm(f, { billing: given }))),
		).toBe(message);
	});

	it("links a picked address, and refuses one of another company or a new company", async () => {
		const f = await createOrderFixture();
		const { ownId, otherId } = await f.t.run(async (ctx) => {
			const company = await ctx.db.get(f.companyId);
			if (!company) throw new Error("Expected the company.");
			const { _id, _creationTime, ...fields } = company;
			const companyId = await ctx.db.insert("companies", { ...fields, orgNumber: 987654321 });
			return {
				ownId: await ctx.db.insert("billingAddresses", {
					companyId: f.companyId,
					...BILLING_ADDRESS,
				}),
				otherId: await ctx.db.insert("billingAddresses", { companyId, ...BILLING_ADDRESS }),
			};
		});
		const unclaimedId = await f.t.run((ctx) => ctx.db.insert("billingAddresses", BILLING_ADDRESS));
		const newCompany = {
			kind: "new" as const,
			orgNumber: VALID_ORG_NUMBER,
			displayName: "Fjordkode",
			description: "<p>Vi lager programvare.</p>",
			logo: await uploadLogo(f.t),
		};
		const pick = (addressId: string, overrides = {}) =>
			submitOrder(
				f.t,
				buildExistingCompanyForm(f, { billing: { addressId, reference: "Ingrid" }, ...overrides }),
			);
		for (const refused of [
			pick(otherId),
			pick(unclaimedId),
			pick(ownId, { company: newCompany }),
			pick(unclaimedId, { company: newCompany }),
		]) {
			expect(await getRefusalMessage(refused)).toBe(
				"Fakturaadressen finnes ikke lenger. Velg en annen.",
			);
		}
		await pick(ownId);
		expect((await loadSingleOrder(f.t)).billing).toEqual({ addressId: ownId, reference: "Ingrid" });
	});

	it("refuses orders while the form is closed", async () => {
		const f = await createOrderFixture();
		await f.t.run((ctx) =>
			ctx.db.insert("jobListingOrderFormVersions", {
				intro: "Stengt",
				jobTypes: ["Fulltid"],
				titleMaxLength: 40,
				teaserMaxLength: 85,
				open: false,
				createdBy: f.adminId,
			}),
		);
		const message = await getRefusalMessage(submitOrder(f.t, buildExistingCompanyForm(f)));
		expect(message).toBe("Bestillingsskjemaet er stengt.");
	});

	it("refuses a new company that is already registered", async () => {
		const f = await createOrderFixture();
		await f.t.run((ctx) => ctx.db.patch(f.companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		const logo = await uploadLogo(f.t);
		const message = await getRefusalMessage(
			submitOrder(
				f.t,
				buildExistingCompanyForm(f, {
					company: {
						kind: "new",
						orgNumber: VALID_ORG_NUMBER,
						displayName: "Fjordkode",
						description: "<p>Vi lager programvare.</p>",
						logo,
					},
				}),
			),
		);
		expect(message).toBe("Bedriften er allerede registrert. Velg den fra listen.");
	});

	it("refuses a logo type the shared rules do not allow", async () => {
		const f = await createOrderFixture();
		const logo = await uploadLogo(f.t, "image/gif");
		const message = await getRefusalMessage(
			submitOrder(f.t, buildExistingCompanyForm(f, { companyChanges: { logo } })),
		);
		expect(message).toBe(LOGO_MESSAGES.wrongType);
	});
});

describe("confirm", () => {
	it("alerts once in the central channel after email confirmation", async () => {
		const f = await createOrderFixture();
		const { token } = await submitOrder(
			f.t,
			buildExistingCompanyForm(f, { note: "Gjerne kontakt oss først." }),
		);

		await f.t.mutation(api.jobListingOrders.orders.confirm, { token: token ?? "" });
		await f.t.mutation(api.jobListingOrders.orders.confirm, { token: token ?? "" });

		const scheduled = await f.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		const alerts = scheduled.filter(({ name }) => name.includes("notifications:sendMessage"));
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.args[0]).toMatchObject({
			channel: "C0C5L3JPSE7",
			text: expect.stringContaining("*Type:* Stillingsannonse"),
		});
		expect(alerts[0]?.args[0].text).toContain("Testbedrift");
		expect(alerts[0]?.args[0].text).toContain("Backendutvikler, Frontendutvikler");
		expect(alerts[0]?.args[0].text).toContain("Gjerne kontakt oss først.");
		expect(alerts[0]?.args[0].text).toContain(`${formatNokFromOre(550_000)} eks. mva`);
	});

	it("confirms the order, returns a receipt and sends receipt and admin notice", async () => {
		vi.useFakeTimers();
		const f = await createOrderFixture();
		const { token } = await submitOrder(f.t, buildExistingCompanyForm(f));
		const spy = mockEmailSending();

		const result = await f.t.mutation(api.jobListingOrders.orders.confirm, { token: token ?? "" });
		await f.t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(result).toMatchObject({
			state: "confirmed",
			receipt: {
				companyName: "Testbedrift",
				quantity: 2,
				priceOre: 550_000,
				titles: ["Backendutvikler", "Frontendutvikler"],
				updateRequested: false,
			},
		});
		expect((await loadSingleOrder(f.t)).status).toBe("confirmed");
		const recipients = collectEmails(spy).map((email) => email.to);
		expect(recipients).toHaveLength(2);
		expect(new Set(recipients)).toEqual(new Set(["ingrid@fjordkode.no", "annonse@ifinavet.no"]));
	});

	it("shows the same receipt when the link is opened again", async () => {
		const f = await createOrderFixture();
		const { token } = await submitOrder(f.t, buildExistingCompanyForm(f));
		const first = await f.t.mutation(api.jobListingOrders.orders.confirm, { token: token ?? "" });
		const repeatedConfirmation = await f.t.mutation(api.jobListingOrders.orders.confirm, {
			token: token ?? "",
		});
		expect(repeatedConfirmation).toEqual(first);
	});

	it("tells an unused link apart before it is confirmed", async () => {
		const f = await createOrderFixture();
		const { token = "" } = await submitOrder(f.t, buildExistingCompanyForm(f));
		expect(await f.t.query(api.jobListingOrders.orders.link, { token })).toEqual({
			state: "pending",
		});
		expect((await loadSingleOrder(f.t)).status).toBe("awaiting_email");
		expect(await f.t.query(api.jobListingOrders.orders.link, { token: "x".repeat(43) })).toEqual({
			state: "invalid",
		});
	});

	it("answers expired when a used link is opened after a day", async () => {
		vi.useFakeTimers();
		const f = await createOrderFixture();
		const { token = "" } = await submitOrder(f.t, buildExistingCompanyForm(f));
		await f.t.mutation(api.jobListingOrders.orders.confirm, { token });

		const receipt = await f.t.query(api.jobListingOrders.orders.link, { token });
		expect(receipt).toMatchObject({ state: "confirmed", receipt: { quantity: 2 } });

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		expect(await f.t.query(api.jobListingOrders.orders.link, { token })).toEqual({
			state: "expired",
		});
		expect(await f.t.mutation(api.jobListingOrders.orders.confirm, { token })).toEqual({
			state: "expired",
		});
		const late = await getRefusalMessage(
			f.t.mutation(api.jobListingOrders.orders.saveFeedback, { token, feedback: "Fint" }),
		);
		expect(late).toBeTruthy();
		expect((await loadSingleOrder(f.t)).feedback).toBeUndefined();
	});

	it("answers invalid for an unknown token", async () => {
		const f = await createOrderFixture();
		const result = await f.t.mutation(api.jobListingOrders.orders.confirm, {
			token: "x".repeat(43),
		});
		expect(result).toEqual({ state: "invalid" });
	});

	it("answers expired after a day and purges the unconfirmed order", async () => {
		vi.useFakeTimers();
		const f = await createOrderFixture();
		const { token } = await submitOrder(f.t, buildExistingCompanyForm(f));

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		expect(await f.t.mutation(api.jobListingOrders.orders.confirm, { token: token ?? "" })).toEqual(
			{ state: "expired" },
		);

		await f.t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await loadOrders(f.t)).toHaveLength(0);
		const items = await f.t.run((ctx) => ctx.db.query("jobListingOrderItems").collect());
		expect(items).toHaveLength(0);
		expect(await listAddresses(f.t)).toEqual([]);
	});

	it("opens an update request when the company asked for changes", async () => {
		const f = await createOrderFixture();
		const { token } = await submitOrder(
			f.t,
			buildExistingCompanyForm(f, { companyChanges: { displayName: "Testbedrift Norge" } }),
		);
		await f.t.mutation(api.jobListingOrders.orders.confirm, { token: token ?? "" });

		const requests = await f.t.run((ctx) => ctx.db.query("companyUpdateRequests").collect());
		expect(requests).toMatchObject([
			{
				status: "pending",
				changes: { displayName: "Testbedrift Norge" },
				previous: { displayName: "Testbedrift" },
			},
		]);
	});

	it("saves feedback on the receipt only after confirming", async () => {
		const f = await createOrderFixture();
		const { token = "" } = await submitOrder(f.t, buildExistingCompanyForm(f));
		const early = await getRefusalMessage(
			f.t.mutation(api.jobListingOrders.orders.saveFeedback, { token, feedback: "Fint" }),
		);
		expect(early).toBeTruthy();

		await f.t.mutation(api.jobListingOrders.orders.confirm, { token });
		await f.t.mutation(api.jobListingOrders.orders.saveFeedback, { token, feedback: "  Fint  " });
		expect((await loadSingleOrder(f.t)).feedback).toBe("Fint");
	});
});

async function createConfirmedOrder(
	f: Fixture,
	form: Record<string, unknown> = buildExistingCompanyForm(f),
) {
	const { token } = await submitOrder(f.t, form);
	vi.useFakeTimers();
	const spy = mockEmailSending();
	await f.t.mutation(api.jobListingOrders.orders.confirm, { token: token ?? "" });
	await f.t.finishAllScheduledFunctions(vi.runAllTimers);
	spy.mockClear();
	return (await loadSingleOrder(f.t))._id;
}

describe("admin review", () => {
	it("lists confirmed orders for internal members only", async () => {
		const f = await createOrderFixture();
		await createConfirmedOrder(f);

		const pending = await f.adminClient.query(api.jobListingOrders.admin.listPending, {});
		expect(pending).toMatchObject([
			{ companyName: "Testbedrift", quantity: 2, updatePending: false },
		]);
		expect(
			await getRefusalMessage(f.t.query(api.jobListingOrders.admin.listPending, {})),
		).toBeTruthy();
	});

	it("publishes the listings, saves billing on the company and emails the contact", async () => {
		vi.useFakeTimers();
		const f = await createOrderFixture();
		const orderId = await createConfirmedOrder(f);
		const spy = mockEmailSending();

		await f.adminClient.mutation(api.jobListingOrders.admin.approve, { orderId });
		await f.t.finishAllScheduledFunctions(vi.runAllTimers);

		const listings = await f.t.run((ctx) => ctx.db.query("jobListings").collect());
		expect(listings.map((row) => [row.title, row.published, row.company])).toEqual([
			["Backendutvikler", true, f.companyId],
			["Frontendutvikler", true, f.companyId],
		]);
		expect(await listAddresses(f.t, f.companyId)).toEqual([BILLING_ADDRESS]);
		expect((await loadSingleOrder(f.t)).status).toBe("published");
		const [published] = collectEmails(spy);
		expect(published?.html).toContain(`/job-listings/${listings[0]?._id}`);
	});

	it("keeps the order and the billed price on each published listing", async () => {
		const f = await createOrderFixture();
		const orderId = await createConfirmedOrder(f);

		await f.adminClient.mutation(api.jobListingOrders.admin.approve, { orderId });

		const listings = await f.t.run((ctx) => ctx.db.query("jobListings").collect());
		expect(listings.map((row) => [row.orderId, row.orderTotalOre])).toEqual([
			[orderId, 550_000],
			[orderId, 550_000],
		]);
	});

	it("keeps the billed price when the order was a startup order", async () => {
		const f = await createOrderFixture();
		const orderId = await createConfirmedOrder(f, buildExistingCompanyForm(f, { startup: true }));

		await f.adminClient.mutation(api.jobListingOrders.admin.approve, { orderId });

		const listings = await f.t.run((ctx) => ctx.db.query("jobListings").collect());
		expect(listings.map((row) => row.orderTotalOre)).toEqual([100_000, 100_000]);
	});

	it("tags the published listings with the ordered product so they count as sales", async () => {
		const f = await createOrderFixture();
		const orderId = await createConfirmedOrder(f);

		await f.adminClient.mutation(api.jobListingOrders.admin.approve, { orderId });

		const listings = await f.t.run((ctx) => ctx.db.query("jobListings").collect());
		const product = await f.t.run((ctx) => ctx.db.get(f.productId));
		expect(listings.map((row) => row.product)).toEqual([
			{
				productId: f.productId,
				name: product?.name,
				unitPriceOre: product?.unitPriceOre,
				vatRate: product?.vatRate,
			},
			{
				productId: f.productId,
				name: product?.name,
				unitPriceOre: product?.unitPriceOre,
				vatRate: product?.vatRate,
			},
		]);
	});

	it("blocks publishing until the update request is decided, then applies it", async () => {
		const f = await createOrderFixture();
		const orderId = await createConfirmedOrder(
			f,
			buildExistingCompanyForm(f, { companyChanges: { displayName: "Testbedrift Norge" } }),
		);

		const blocked = await getRefusalMessage(
			f.adminClient.mutation(api.jobListingOrders.admin.approve, { orderId }),
		);
		expect(blocked).toContain("endringen");

		const review = await f.adminClient.query(api.jobListingOrders.admin.getOrder, { orderId });
		await f.adminClient.mutation(api.jobListingOrders.admin.decideUpdate, {
			requestId: review?.update?._id as Id<"companyUpdateRequests">,
			approve: true,
		});
		await f.adminClient.mutation(api.jobListingOrders.admin.approve, { orderId });

		const company = await f.t.run((ctx) => ctx.db.get(f.companyId));
		expect(company?.name).toBe("Testbedrift Norge");
	});

	it("creates the company from brreg and the form when a new company is approved", async () => {
		const f = await createOrderFixture();
		const logo = await uploadLogo(f.t);
		const orderId = await createConfirmedOrder(
			f,
			buildExistingCompanyForm(f, {
				company: {
					kind: "new",
					orgNumber: VALID_ORG_NUMBER,
					displayName: "Fjordkode",
					description: "<p>Vi lager programvare.</p>",
					logo,
				},
			}),
		);

		await f.adminClient.mutation(api.jobListingOrders.admin.approve, { orderId });

		const created = await f.t.run((ctx) =>
			ctx.db
				.query("companies")
				.withIndex("by_orgNumber", (q) => q.eq("orgNumber", Number(VALID_ORG_NUMBER)))
				.unique(),
		);
		expect(created).toMatchObject({
			name: "Fjordkode",
			registryName: "FJORDKODE AS",
			description: "<p>Vi lager programvare.</p>",
		});
		expect(await listAddresses(f.t, created?._id)).toEqual([BILLING_ADDRESS]);
	});

	it("rejects with a reason, closes the update request and emails the contact", async () => {
		vi.useFakeTimers();
		const f = await createOrderFixture();
		const orderId = await createConfirmedOrder(
			f,
			buildExistingCompanyForm(f, { companyChanges: { displayName: "Testbedrift Norge" } }),
		);
		const spy = mockEmailSending();

		await f.adminClient.mutation(api.jobListingOrders.admin.reject, {
			orderId,
			reason: "Lenken virker ikke.",
		});
		await f.t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await loadSingleOrder(f.t)).toMatchObject({
			status: "rejected",
			rejectionReason: "Lenken virker ikke.",
		});
		const requests = await f.t.run((ctx) => ctx.db.query("companyUpdateRequests").collect());
		expect(requests.map((request) => request.status)).toEqual(["rejected"]);
		expect(collectEmails(spy)[0]?.html).toContain("Lenken virker ikke.");
	});

	it("lets an admin fix a listing before publishing", async () => {
		const f = await createOrderFixture();
		const orderId = await createConfirmedOrder(f);
		const review = await f.adminClient.query(api.jobListingOrders.admin.getOrder, { orderId });
		const item = review?.items[0];
		if (!item) throw new Error("No item");

		await f.adminClient.mutation(api.jobListingOrders.admin.updateItem, {
			itemId: item._id,
			title: "Backendutvikler i Oslo",
			teaser: item.teaser,
			description: item.description,
			applicationUrl: item.applicationUrl,
			deadline: item.deadline,
			type: item.type,
		});

		const updated = await f.adminClient.query(api.jobListingOrders.admin.getOrder, { orderId });
		expect(updated?.items[0]?.title).toBe("Backendutvikler i Oslo");
	});
});

describe("email log", () => {
	it("logs the emails to the company, without the link and Navet's own notice", async () => {
		const f = await createOrderFixture();
		const { token = "" } = await submitOrder(f.t, buildExistingCompanyForm(f));
		vi.useFakeTimers();
		mockEmailSending();
		await f.t.mutation(api.jobListingOrders.orders.confirm, { token });
		await f.t.finishAllScheduledFunctions(vi.runAllTimers);
		await f.adminClient.mutation(api.jobListingOrders.admin.approve, {
			orderId: (await loadSingleOrder(f.t))._id,
		});
		await f.t.finishAllScheduledFunctions(vi.runAllTimers);

		const { reference } = await loadSingleOrder(f.t);
		const emails = await listAll(f.t, "emails");
		expect(emails.map(({ subject }) => subject)).toEqual([
			`Bekreft bestillingen ${reference}`,
			`Kvittering for bestilling ${reference}`,
			"Stillingsannonsene er publisert",
		]);
		for (const { to, audience, status } of emails)
			expect({ to, audience, status }).toEqual({
				to: ["ingrid@fjordkode.no"],
				audience: "internals",
				status: "queued",
			});
		expect(emails[0]?.text).toContain("(personlig lenke)");
		expect(JSON.stringify(emails)).not.toContain(token);
		const recipients = await listAll(f.t, "emailRecipients");
		expect(recipients.map(({ companyId }) => companyId)).toEqual(Array(3).fill(f.companyId));
	});

	it("removes the email when nobody confirms", async () => {
		vi.useFakeTimers();
		const f = await createOrderFixture();
		await submitOrder(f.t, buildExistingCompanyForm(f));
		expect(await listAll(f.t, "emails")).toHaveLength(1);

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		await f.t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await listAll(f.t, "emails")).toEqual([]);
		expect(await listAll(f.t, "emailRecipients")).toEqual([]);
	});

	it("sends a new link on request, and once per link", async () => {
		const f = await createOrderFixture();
		const { token: firstToken = "", submissionId } = await submitOrder(
			f.t,
			buildExistingCompanyForm(f),
		);
		const spy = mockEmailSending();
		await f.t.action(api.jobListingOrders.submit.resendConfirmation, { submissionId });
		const secondToken = extractToken(collectEmails(spy)[0]?.html);
		expect(secondToken).not.toBe(firstToken);
		expect(await listAll(f.t, "emails")).toHaveLength(2);

		await f.t.mutation(internal.jobListingOrders.orders.sendConfirmation, {
			token: secondToken,
			subject: "Emne",
			html: "Tekst",
		});
		expect(await listAll(f.t, "emails")).toHaveLength(2);
	});

	it("sends one receipt per confirmation and one answer per decision", async () => {
		vi.useFakeTimers();
		const f = await createOrderFixture();
		const orderId = await createConfirmedOrder(f);
		const { emails } = internal.jobListingOrders;
		const countEmails = async () => (await listAll(f.t, "emails")).length;
		expect(await countEmails()).toBe(2);
		await f.t.action(emails.sendReceipt, { orderId });
		expect(await countEmails()).toBe(2);

		const { reject } = api.jobListingOrders.admin;
		await f.adminClient.mutation(reject, { orderId, reason: "Lenken virker ikke." });
		await f.t.finishAllScheduledFunctions(vi.runAllTimers);
		await f.t.action(emails.sendRejectionNotice, { orderId });
		expect(await countEmails()).toBe(3);

		await f.t.run((ctx) => ctx.db.patch(orderId, { status: "confirmed" }));
		vi.advanceTimersByTime(1);
		await f.adminClient.mutation(reject, { orderId, reason: "Fristen er ute." });
		await f.t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await countEmails()).toBe(4);
	});

	it.each([
		["all links expired", DAY_IN_MS + 1, 0],
		["the last link still open", DAY_IN_MS - 500, 22],
	])("cleans up after more than twenty links: %s", async (_name, wait, count) => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const f = await createOrderFixture();
		const { submissionId } = await submitOrder(f.t, buildExistingCompanyForm(f));
		mockEmailSending();
		const { addConfirmationToken, purgeUnconfirmed, sendConfirmation } =
			internal.jobListingOrders.orders;
		for (let index = 0; index < 21; index++) {
			if (index === 20) vi.advanceTimersByTime(1000);
			const token = String(index).padStart(43, "x");
			await f.t.mutation(addConfirmationToken, { submissionId, token });
			await f.t.mutation(sendConfirmation, { token, subject: "Emne", html: "Tekst" });
		}
		const { _id: orderId } = await loadSingleOrder(f.t);

		vi.advanceTimersByTime(wait);
		await f.t.mutation(purgeUnconfirmed, { orderId });
		expect(await listAll(f.t, "emails")).toHaveLength(count);
		expect(await listAll(f.t, "emailRecipients")).toHaveLength(count);
		expect(await loadOrders(f.t)).toHaveLength(count ? 1 : 0);
	});

	it("sends nothing for an unknown token", async () => {
		const { t } = await createOrderFixture();
		const spy = mockEmailSending();
		await t.mutation(internal.jobListingOrders.orders.sendConfirmation, {
			token: "x".repeat(43),
			subject: "Emne",
			html: "Tekst",
		});
		expect(spy).not.toHaveBeenCalled();
		expect(await listAll(t, "emails")).toEqual([]);
	});
});

describe("uploadedLogoUrl", () => {
	const logoUrl = api.jobListingOrders.form.uploadedLogoUrl;

	it("returns a link to a logo, and nothing for other files", async () => {
		const { t } = await setup();
		const [logo, pdf] = [await uploadLogo(t), await uploadLogo(t, "application/pdf")];
		expect(await t.query(logoUrl, { logo })).toMatch(/^https?:/);
		for (const invalidLogo of [pdf, "unknown"])
			expect(await t.query(logoUrl, { logo: invalidLogo })).toBeNull();
	});
});
