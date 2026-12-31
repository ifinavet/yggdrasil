import { HUGIN_URL } from "@workspace/shared/constants";
import { LOGO_MESSAGES } from "@workspace/shared/logo";
import { formatNokFromOre } from "@workspace/shared/products";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { getOsloDay } from "@workspace/shared/time";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectEmails, extractToken, mockEmailSending } from "../../../test/confirmationEmails";
import {
	asUser,
	BILLING_ADDRESS,
	DAY_IN_MS,
	getProductId,
	getRefusalMessage,
	grantRole,
	insertSemester,
	insertUser,
	listActivity,
	requireValue,
	setup,
	type TestBackend,
	uploadLogo,
} from "../../../test/fixtures";
import { listAll } from "../../../test/mail";
import {
	buildBrregUnit,
	type RegistryStubs,
	stubRegistries,
	VALID_ORG_NUMBER,
} from "../../../test/registryFetch";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const submit = api.semesterPlanning.applications.submit.submit;
const resend = api.semesterPlanning.applications.submit.resendConfirmation;
const confirmation = api.semesterPlanning.applications.confirmation;

type Form = Parameters<TestBackend["action"]>[1] extends infer _ ? Record<string, unknown> : never;

type ProductKey = Parameters<typeof getProductId>[1];

function buildValidForm(overrides: Record<string, unknown> = {}) {
	return {
		orgNumber: VALID_ORG_NUMBER,
		contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no", phone: "+47 412 34 567" },
		product: "regularEvent",
		minStudents: 25,
		maxStudents: 40,
		description: "Presentasjon og kodeoppgave i grupper.",
		availableDates: ["2027-02-09", "2027-02-16"],
		datePreferences: "Helst før 15. feb",
		venue: "campus" as const,
		wantsToUseEscape: "unsure" as const,
		foodAndDrinks: true,
		foodPurchasedBy: "company" as const,
		billing: { ...BILLING_ADDRESS, reference: "PO-2027-014", ehfInvoice: false },
		targetDegrees: ["Bachelor" as const],
		targetStudyPrograms: [],
		consent: true,
		...overrides,
	};
}

async function buildNewCompany(t: TestBackend, overrides: Record<string, unknown> = {}) {
	return {
		displayName: "Fjordkode",
		description: "<p>Vi bygger betaling.</p>",
		logo: await uploadLogo(t),
		...overrides,
	};
}

let submissionCounter = 0;
function createSubmissionId() {
	submissionCounter += 1;
	return `submission-${submissionCounter}-abcdef`;
}

async function insertOpenSemester(t: TestBackend): Promise<Id<"semesters">> {
	const semesterId = await insertSemester(t, { status: "open" });
	await t.run(async (ctx) => {
		await ctx.db.insert("semesterDates", {
			semesterId,
			date: "2027-01-19",
			closedLabel: "Kickoff",
		});
		await ctx.db.insert("semesterDates", { semesterId, date: "2027-02-09" });
		await ctx.db.insert("semesterDates", { semesterId, date: "2027-02-16" });
	});
	return semesterId;
}

async function loadApplications(t: TestBackend) {
	return t.run((ctx) => ctx.db.query("companyApplications").collect());
}

async function findSemesterId(t: TestBackend): Promise<Id<"semesters">> {
	const semester = await t.run(
		async (ctx) =>
			(await ctx.db
				.query("semesters")
				.withIndex("by_status", (q) => q.eq("status", "open"))
				.first()) ?? (await ctx.db.query("semesters").first()),
	);
	if (!semester) throw new Error("Expected a semester.");
	return semester._id;
}

async function submitForm(
	t: TestBackend,
	{
		semesterId,
		form = buildValidForm(),
		stubs = {},
		submissionId = createSubmissionId(),
		website,
		confirm = true,
	}: {
		semesterId?: Id<"semesters">;
		form?: Form;
		stubs?: RegistryStubs;
		submissionId?: string;
		website?: string;
		confirm?: boolean;
	} = {},
) {
	stubRegistries(stubs);
	const spy = mockEmailSending();
	const { product, ...answers }: Form = { newCompany: await buildNewCompany(t), ...form };
	const result = await t.action(submit, {
		semesterId: semesterId ?? (await findSemesterId(t)),
		// biome-ignore lint/suspicious/noExplicitAny: the refusal cases deliberately send invalid forms.
		form: { ...answers, productId: await getProductId(t, product as ProductKey) } as any,
		submissionId,
		...(website !== undefined ? { website } : {}),
	});
	const emails = collectEmails(spy);
	spy.mockRestore();
	const token = emails.length ? extractToken(emails[0]?.html) : undefined;
	if (confirm && token) await t.mutation(confirmation.confirm, { token });
	return { result, emails, token, submissionId };
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("submit", () => {
	it("alerts once when the validated company application is received", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);
		await t.run((ctx) =>
			ctx.db.insert("products", {
				name: "Ordinær bedriftspresentasjon",
				shortDescription: "",
				longDescription: "",
				category: "event",
				unitPriceOre: 3_000_000,
				vatRate: 25,
				sortOrder: 0,
				active: true,
			}),
		);
		const submissionId = "bedpres-once-abcdef";
		await submitForm(t, { submissionId });
		await submitForm(t, { submissionId });

		const [application] = await loadApplications(t);
		const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		const alerts = scheduled.filter(({ name }) => name.includes("notifications:sendMessage"));
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.args[0]).toMatchObject({
			channel: SYSTEM_ALERTS_CHANNEL,
			text: expect.stringContaining("*Type:* Ordinær bedriftspresentasjon\n"),
		});
		expect(alerts[0]?.args[0].text).toContain("FJORDKODE AS");
		expect(alerts[0]?.args[0].text).toContain("Ordinær bedriftspresentasjon med FJORDKODE AS");
		expect(alerts[0]?.args[0].text).toContain("Presentasjon og kodeoppgave i grupper.");
		expect(alerts[0]?.args[0].text).toContain(`${formatNokFromOre(3_000_000)} eks. mva`);
		expect(alerts[0]?.args[0].text).toContain(`/semesterplan/soknad/${application?._id}`);
	});

	it("links the application to the company registered with its organisation number", async () => {
		const { t, companyId } = await setup();
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		await insertOpenSemester(t);
		await submitForm(t);
		expect((await loadApplications(t))[0]?.companyId).toBe(companyId);
	});

	it("saves the application with the brreg snapshot, billing and consent version", async () => {
		const { t } = await setup();
		const semesterId = await insertOpenSemester(t);

		expect((await submitForm(t)).result).toBeNull();

		const [application] = await loadApplications(t);
		expect(application).toMatchObject({
			semesterId,
			status: "applied",
			orgNumber: VALID_ORG_NUMBER,
			formVersion: 1,
			wantsToUseEscape: "unsure",
			foodPurchasedBy: "company",
			registry: {
				name: "FJORDKODE AS",
				organizationForm: { code: "AS", description: "Aksjeselskap" },
				businessAddress: {
					addressLines: ["Storgata 12"],
					postalCode: "0155",
					city: "OSLO",
					countryCode: "NO",
				},
				industry: { code: "62.100", description: "Programmeringstjenester" },
				website: "www.fjordkode.no",
				employeeCount: 48,
			},
			billing: {
				addressId: expect.any(String),
				reference: "PO-2027-014",
				ehfInvoice: false,
			},
			consent: { version: "2026-10" },
		});
		expect(application?.assignedDate).toBeUndefined();
	});

	it("keeps the product price and the time it was submitted on the application", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.parse("2026-11-20T10:00:00Z"));
		const { t } = await setup();
		await insertOpenSemester(t);
		const { token = "" } = await submitForm(t, { confirm: false });
		const productId = await getProductId(t, "regularEvent");
		const product = await t.run((ctx) => ctx.db.get(productId));

		vi.setSystemTime(Date.parse("2026-11-21T08:00:00Z"));
		await t.run((ctx) => ctx.db.patch(productId, { unitPriceOre: 2 }));
		await t.mutation(confirmation.confirm, { token });
		await t.run((ctx) => ctx.db.patch(productId, { unitPriceOre: 1 }));

		const [application] = await loadApplications(t);
		expect(application?.productPriceOre).toBe(product?.unitPriceOre);
		expect(application?.submittedAt).toBeLessThan(Date.parse("2026-11-20T11:00:00Z"));
		expect(application?.consent.consentedAt).toBeGreaterThanOrEqual(
			Date.parse("2026-11-21T08:00:00Z"),
		);
	});

	it.each([
		{ source: "recorded", price: 250000 },
		{ source: "free", price: 0 },
		{ source: "missing", price: undefined },
		{ source: "earlier change", price: undefined },
		{ source: "later change", price: undefined },
	])("submission price: $source", async ({ source, price }) => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.parse("2026-11-20T09:00:00Z"));
		const { t } = await setup();
		await insertOpenSemester(t);
		const productId = await getProductId(t, "regularEvent");
		await t.run(async (ctx) => {
			const changes = await ctx.db
				.query("productChanges")
				.withIndex("by_productId", (q) => q.eq("productId", productId))
				.collect();
			for (const row of changes) await ctx.db.delete(row._id);
		});
		const changePrice = () =>
			t.run((ctx) =>
				ctx.db.insert("productChanges", {
					productId,
					action: "updated",
					changes: [{ field: "unitPriceOre", before: "120000", after: "999999" }],
				}),
			);
		if (source === "earlier change") await changePrice();
		vi.setSystemTime(Date.parse("2026-11-20T10:00:00Z"));
		const { token = "" } = await submitForm(t, { confirm: false });
		vi.setSystemTime(Date.parse("2026-11-20T11:00:00Z"));
		if (source === "later change") await changePrice();
		await t.run(async (ctx) => {
			const pending = await ctx.db.query("pendingCompanyApplications").unique();
			if (!pending) throw new Error("Missing pending application");
			await ctx.db.patch(pending._id, { productPriceOre: price });
			await ctx.db.patch(productId, { unitPriceOre: 999999 });
		});
		await t.mutation(confirmation.confirm, { token });
		const rows = await loadApplications(t);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.productPriceOre).toBe(price);
		const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		const alert = jobs.find(({ name }) => name.includes("notifications:sendMessage"));
		expect(alert?.args[0].text).toContain(
			price === undefined ? "Ikke beregnet" : formatNokFromOre(price),
		);
	});

	it("records «received» in the history, from the company", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);
		await submitForm(t);

		const [application] = await loadApplications(t);
		const history = await listActivity(t, application?._id as Id<"companyApplications">);
		expect(history.map((row) => [row.type, row.actor])).toEqual([["submitted", "company"]]);
	});

	it("refuses an application after a hard deadline, and accepts one after a soft deadline", async () => {
		const { t } = await setup();
		const semesterId = await insertOpenSemester(t);
		await t.run((ctx) =>
			ctx.db.patch(semesterId, { applicationDeadline: "2020-01-01", hardDeadline: true }),
		);
		expect(await getRefusalMessage(submitForm(t))).toBe("Søknadsfristen har gått ut.");

		await t.run((ctx) => ctx.db.patch(semesterId, { hardDeadline: false }));
		await submitForm(t);
		expect(await loadApplications(t)).toHaveLength(1);
	});

	it("accepts an application on the day of a hard deadline", async () => {
		const { t } = await setup();
		const semesterId = await insertOpenSemester(t);
		await t.run((ctx) =>
			ctx.db.patch(semesterId, {
				applicationDeadline: getOsloDay(Date.now()),
				hardDeadline: true,
			}),
		);

		await submitForm(t);
		expect(await loadApplications(t)).toHaveLength(1);
	});

	it("keeps a typed billing address off the company until it is approved", async () => {
		const { t, companyId } = await setup();
		await insertOpenSemester(t);
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		await submitForm(t, { form: buildValidForm({ billing: BILLING_ADDRESS }) });

		const billing = (await loadApplications(t))[0]?.billing;
		expect(billing).toEqual({ addressId: expect.any(String), ehfInvoice: false });
		expect(await t.run((ctx) => ctx.db.query("billingAddresses").collect())).toEqual([
			{ _id: billing?.addressId, _creationTime: expect.any(Number), ...BILLING_ADDRESS },
		]);
		expect(
			await t.query(api.companies.billingAddresses.listMaskedAddresses, { companyId }),
		).toEqual([]);
	});

	it("links a saved billing address and hides its email in the receipt", async () => {
		const { t, companyId } = await setup();
		await insertOpenSemester(t);
		const address = "Storgata 1, 0155 Oslo";
		const addressId = await t.run((ctx) =>
			ctx.db.insert("billingAddresses", { companyId, address, email: "faktura@fjordkode.no" }),
		);
		const form = buildValidForm({
			billing: { addressId, address: "Annen 1", email: "annen@example.test", reference: "Kari" },
		});
		expect(await getRefusalMessage(submitForm(t, { form }))).toBe(
			"Fakturaadressen finnes ikke lenger. Velg en annen.",
		);

		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		const { token = "" } = await submitForm(t, { form });
		expect((await loadApplications(t))[0]?.billing).toEqual({
			addressId,
			reference: "Kari",
			ehfInvoice: false,
		});
		expect(await t.query(confirmation.link, { token })).toMatchObject({
			receipt: { billing: { address, email: "f•••@fjordkode.no", reference: "Kari" } },
		});
	});

	it.each([
		[{ ehfInvoice: false }, "Skriv fakturaadressen."],
		[{ email: BILLING_ADDRESS.email }, "Skriv fakturaadressen."],
		[{ address: BILLING_ADDRESS.address }, "Skriv en gyldig fakturaepost."],
	])("refuses billing with only %o", async (billing, message) => {
		const { t } = await setup();
		await insertOpenSemester(t);
		expect(await getRefusalMessage(submitForm(t, { form: buildValidForm({ billing }) }))).toBe(
			message,
		);
	});

	it("saves one application when the same submission arrives twice", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);

		await submitForm(t, { submissionId: "same-submission-1" });
		await submitForm(t, { submissionId: "same-submission-1" });

		expect(await loadApplications(t)).toHaveLength(1);
	});

	it("allows a second application from the same company with a new submission", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);

		await submitForm(t);
		await submitForm(t, { form: buildValidForm({ product: "academicEvent", maxStudents: 30 }) });

		expect(await loadApplications(t)).toHaveLength(2);
	});

	it("answers a filled-in honeypot like a success, without saving or calling brreg", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);
		const calls = stubRegistries();
		const { product: _, ...honeypotForm } = buildValidForm();

		expect(
			await t.action(submit, {
				semesterId: await findSemesterId(t),
				form: { ...honeypotForm, productId: await getProductId(t, "regularEvent") },
				submissionId: createSubmissionId(),
				website: "http://spam",
			}),
		).toBeNull();

		expect(await loadApplications(t)).toHaveLength(0);
		expect(calls).toEqual([]);
	});

	it.each([
		[
			"an invalid organization number",
			{ form: buildValidForm({ orgNumber: "982463719" }) },
			"Organisasjonsnummeret er ugyldig.",
		],
		[
			"an unknown company",
			{ stubs: { unitStatus: 404, unit: {} } },
			"Fant ikke bedriften i Enhetsregisteret.",
		],
		[
			"a deleted company",
			{ stubs: { unitStatus: 410, unit: { slettedato: "2024-01-01" } } },
			"Bedriften er slettet fra Enhetsregisteret og kan ikke søke.",
		],
		[
			"a bankrupt company",
			{ stubs: { unit: buildBrregUnit({ konkurs: true }) } },
			"Bedriften er konkurs og kan ikke søke.",
		],
		[
			"a company in liquidation",
			{ stubs: { unit: buildBrregUnit({ underTvangsavviklingEllerTvangsopplosning: true }) } },
			"Bedriften er under avvikling og kan ikke søke.",
		],
		[
			"brreg being down",
			{ stubs: { isBrregDown: true } },
			"Vi får ikke kontakt med Brønnøysundregistrene akkurat nå. Prøv igjen om litt.",
		],
		[
			"missing consent",
			{ form: buildValidForm({ consent: false }) },
			"Kryss av her, så vi kan ta vare på søknaden deres.",
		],
		[
			"too many students for the type",
			{ form: buildValidForm({ maxStudents: 60 }) },
			"Ordinær bedriftspresentasjon har plass til 40.",
		],
		[
			"min above max",
			{ form: buildValidForm({ minStudents: 45, maxStudents: 40 }) },
			"Minste antall kan ikke være større enn høyeste antall.",
		],
		["no dates", { form: buildValidForm({ availableDates: [] }) }, "Velg minst én dato."],
		[
			"a closed date",
			{ form: buildValidForm({ availableDates: ["2027-01-19"] }) },
			"Én eller flere av datoene er ikke åpne lenger. Last inn siden på nytt.",
		],
		[
			"a date outside the semester",
			{ form: buildValidForm({ availableDates: ["2027-08-17"] }) },
			"Én eller flere av datoene er ikke åpne lenger. Last inn siden på nytt.",
		],
		[
			"an invalid email",
			{
				form: buildValidForm({
					contact: { name: "Ingrid", email: "ingrid", phone: "+4741234567" },
				}),
			},
			"Skriv en gyldig e-postadresse til kontaktpersonen.",
		],
		[
			"a bad submission id",
			{ submissionId: "x" },
			"Skjemaet har blitt oppdatert siden dere åpnet det. Last inn siden på nytt, så er dere i gang igjen. Svarene deres er lagret.",
		],
	] as const)("refuses %s", async (_case, options, expected) => {
		const { t } = await setup();
		await insertOpenSemester(t);

		const message = await getRefusalMessage(
			submitForm(t, options as Parameters<typeof submitForm>[1]),
		);

		expect(message).toBe(expected);
		expect(await loadApplications(t)).toHaveLength(0);
	});

	it("refuses a semester that is not open", async () => {
		const { t } = await setup();
		const draft = await insertSemester(t, { status: "draft" });
		expect(await getRefusalMessage(submitForm(t, { semesterId: draft }))).toBe(
			"Søknadene er stengt.",
		);

		await t.run((ctx) => ctx.db.patch(draft, { status: "closed" }));
		expect(await getRefusalMessage(submitForm(t, { semesterId: draft }))).toBe(
			"Søknadene er stengt.",
		);
	});

	it("saves into the chosen semester when two are open", async () => {
		const { t } = await setup();
		const spring = await insertOpenSemester(t);
		const autumn = await insertSemester(t, {
			year: 2026,
			term: "autumn",
			applicationDeadline: "2026-06-01",
			status: "open",
		});
		await t.run((ctx) =>
			ctx.db.insert("semesterDates", { semesterId: autumn, date: "2026-09-29" }),
		);

		await submitForm(t, {
			semesterId: autumn,
			form: buildValidForm({ availableDates: ["2026-09-29"] }),
		});
		await submitForm(t, { semesterId: spring });

		expect((await loadApplications(t)).map((application) => application.semesterId).sort()).toEqual(
			[autumn, spring].sort(),
		);
	});

	it("refuses dates that belong to another open semester", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);
		const autumn = await insertSemester(t, {
			year: 2026,
			term: "autumn",
			applicationDeadline: "2026-06-01",
			status: "open",
		});
		await t.run((ctx) =>
			ctx.db.insert("semesterDates", { semesterId: autumn, date: "2026-09-29" }),
		);

		expect(await getRefusalMessage(submitForm(t, { semesterId: autumn }))).toBe(
			"Én eller flere av datoene er ikke åpne lenger. Last inn siden på nytt.",
		);
		expect(await loadApplications(t)).toHaveLength(0);
	});

	it("rate limits one company after five applications in an hour", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);

		for (let i = 0; i < 5; i += 1) await submitForm(t);
		const message = await getRefusalMessage(submitForm(t));

		expect(message).toBe(
			"Det har kommet mange søknader på kort tid. Vent litt, og prøv igjen om en stund.",
		);
		expect(await loadApplications(t)).toHaveLength(5);
	});
});

describe("new company", () => {
	const findStoredLogo = (t: TestBackend, logo: Id<"_storage">) =>
		t.run((ctx) => ctx.db.system.get("_storage", logo));

	it("keeps the sanitized profile on the application and registers no company", async () => {
		const { t, companyId } = await setup();
		await insertOpenSemester(t);
		const profile = await buildNewCompany(t, {
			displayName: " Fjordkode ",
			description: "<p>Betaling</p><script>alert(1)</script>",
		});

		await submitForm(t, { form: buildValidForm({ newCompany: profile }) });

		const [application] = await loadApplications(t);
		expect(application?.companyId).toBeUndefined();
		expect(application?.newCompany).toEqual({
			displayName: "Fjordkode",
			description: "<p>Betaling</p>",
			logo: profile.logo,
		});
		expect(await t.run((ctx) => ctx.db.query("companies").collect())).toMatchObject([
			{ _id: companyId },
		]);
	});

	it("drops the profile and logo when the company is already registered", async () => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		await insertOpenSemester(t);
		const profile = await buildNewCompany(t);
		await submitForm(t, { form: buildValidForm({ newCompany: profile }) });
		const [application] = await loadApplications(t);
		expect([application?.companyId, application?.newCompany]).toEqual([companyId, undefined]);

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await findStoredLogo(t, profile.logo)).toBeNull();
	});

	it("links a company registered between submission and confirmation", async () => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		await insertOpenSemester(t);
		const profile = await buildNewCompany(t);
		const { token = "" } = await submitForm(t, {
			form: buildValidForm({ newCompany: profile }),
			confirm: false,
		});
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		await t.mutation(confirmation.confirm, { token });

		const [application] = await loadApplications(t);
		expect([application?.companyId, application?.newCompany]).toEqual([companyId, undefined]);

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await findStoredLogo(t, profile.logo)).toBeNull();
	});

	it.each([
		["no profile", undefined, /^Bedriften mangler visningsnavn, beskrivelse eller logo\./],
		["blank name", { displayName: " " }, "Skriv bedriftens navn."],
		["empty description", { description: "<p> </p>" }, "Skriv en beskrivelse av bedriften."],
	])("refuses %s", async (_case, overrides, message) => {
		const { t } = await setup();
		await insertOpenSemester(t);
		const profile = overrides && (await buildNewCompany(t, overrides));
		const refusal = await getRefusalMessage(
			submitForm(t, { form: buildValidForm({ newCompany: profile }) }),
		);
		expect(refusal).toMatch(message);
		expect(await loadApplications(t)).toHaveLength(0);
	});

	it("refuses a file that is not an allowed logo", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);
		const profile = await buildNewCompany(t, { logo: await uploadLogo(t, "image/gif") });
		expect(
			await getRefusalMessage(submitForm(t, { form: buildValidForm({ newCompany: profile }) })),
		).toBe(LOGO_MESSAGES.wrongType);
	});

	it.each([
		{ confirm: false, kept: false },
		{ confirm: true, kept: true },
	])("logo after the link expires, confirmed: $confirm", async ({ confirm, kept }) => {
		vi.useFakeTimers();
		const { t } = await setup();
		await insertOpenSemester(t);
		const profile = await buildNewCompany(t);
		await submitForm(t, { form: buildValidForm({ newCompany: profile }), confirm });

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect((await findStoredLogo(t, profile.logo)) !== null).toBe(kept);
	});

	it("deletes a logo replaced on resubmission and keeps a reused one", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);
		const submissionId = "replaced-logo-abcdef";
		const first = await buildNewCompany(t);
		const second = await buildNewCompany(t);
		for (const profile of [first, first, second]) {
			await submitForm(t, {
				submissionId,
				form: buildValidForm({ newCompany: profile }),
				confirm: false,
			});
		}
		expect(await findStoredLogo(t, first.logo)).toBeNull();
		expect(await findStoredLogo(t, second.logo)).not.toBeNull();
	});
});

describe("company changes", () => {
	const decideUpdate = api.jobListingOrders.admin.decideUpdate;

	async function setupRegisteredCompany(t: TestBackend, companyId: Id<"companies">) {
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		await insertOpenSemester(t);
	}

	const updateRequests = (t: TestBackend) =>
		t.run((ctx) => ctx.db.query("companyUpdateRequests").collect());

	const findStoredLogo = (t: TestBackend, logo: Id<"_storage">) =>
		t.run((ctx) => ctx.db.system.get("_storage", logo));

	it("waits for the emailed link, then asks Navet to review the sanitized changes", async () => {
		const { t, companyId } = await setup();
		await setupRegisteredCompany(t, companyId);
		const { token = "" } = await submitForm(t, {
			form: buildValidForm({
				companyChanges: {
					displayName: " Fjordkode Norge ",
					description: "<p>Ny</p><script>alert(1)</script>",
				},
			}),
			confirm: false,
		});
		expect(await updateRequests(t)).toEqual([]);

		await t.mutation(confirmation.confirm, { token });
		await t.mutation(confirmation.confirm, { token });

		const [application] = await loadApplications(t);
		expect(await updateRequests(t)).toMatchObject([
			{
				companyId,
				applicationId: application?._id,
				status: "pending",
				changes: { displayName: "Fjordkode Norge", description: "<p>Ny</p>" },
				previous: { displayName: "Testbedrift", description: "" },
			},
		]);
		expect(await t.run((ctx) => ctx.db.get(companyId))).toMatchObject({ name: "Testbedrift" });
	});

	it.each([
		{ approve: true, name: "Fjordkode Norge", status: "approved" },
		{ approve: false, name: "Testbedrift", status: "rejected" },
	])("decision on the application, approved: $approve", async ({ approve, name, status }) => {
		const { t, companyId } = await setup();
		await setupRegisteredCompany(t, companyId);
		await submitForm(t, {
			form: buildValidForm({ companyChanges: { displayName: "Fjordkode Norge" } }),
		});
		const [application] = await loadApplications(t);
		const [planner, student] = await Promise.all(
			["planner@example.test", "student@example.test"].map((email) => insertUser(t, email)),
		);
		await grantRole(t, requireValue(planner)._id, "super-admin");
		const plannerClient = asUser(t, requireValue(planner));
		const loadDetails = () =>
			plannerClient.query(api.semesterPlanning.applications.queries.get, {
				applicationId: requireValue(application)._id,
			});
		const requestId = requireValue((await loadDetails()).companyUpdate)._id;

		for (const caller of [t, asUser(t, requireValue(student))]) {
			await expect(caller.mutation(decideUpdate, { requestId, approve })).rejects.toThrow();
		}

		await plannerClient.mutation(decideUpdate, { requestId, approve });

		expect((await loadDetails()).companyUpdate).toMatchObject({ status });
		expect(await t.run((ctx) => ctx.db.get(companyId))).toMatchObject({ name });
	});

	it("opens no request without changes or for an unregistered company", async () => {
		const { t, companyId } = await setup();
		await insertOpenSemester(t);
		await submitForm(t, { form: buildValidForm({ companyChanges: { displayName: "Annet" } }) });
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		await submitForm(t);
		expect(await loadApplications(t)).toHaveLength(2);
		expect(await updateRequests(t)).toEqual([]);
	});

	it.each([
		["no field", {}, "Endre minst ett felt, eller svar ja."],
		["empty description", { description: "<p> </p>" }, "Skriv en beskrivelse av bedriften."],
		["long name", { displayName: "A".repeat(101) }, "Skriv bedriftens navn."],
	])("refuses %s", async (_case, companyChanges, message) => {
		const { t, companyId } = await setup();
		await setupRegisteredCompany(t, companyId);
		expect(
			await getRefusalMessage(submitForm(t, { form: buildValidForm({ companyChanges }) })),
		).toBe(message);
	});

	it.each([
		{ confirm: false, kept: false },
		{ confirm: true, kept: true },
	])("logo after the link expires, confirmed: $confirm", async ({ confirm, kept }) => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		await setupRegisteredCompany(t, companyId);
		const logo = await uploadLogo(t);
		await submitForm(t, { form: buildValidForm({ companyChanges: { logo } }), confirm });

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect((await findStoredLogo(t, logo)) !== null).toBe(kept);
	});
});

describe("confirmation by email", () => {
	async function loadPendingApplications(t: TestBackend) {
		return t.run((ctx) => ctx.db.query("pendingCompanyApplications").collect());
	}

	it("emails the contact person a link, and Navet sees nothing before it is confirmed", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);

		const { emails, token } = await submitForm(t, { confirm: false });

		expect(emails).toHaveLength(1);
		expect(emails[0]).toMatchObject({
			to: "ingrid@fjordkode.no",
			subject: "Bekreft søknaden deres om bedriftsarrangement",
		});
		expect(emails[0]?.html).toContain(`${HUGIN_URL}/bestill-bedpres/bekreft#token=`);
		expect(emails[0]?.html).toContain("FJORDKODE AS");
		expect(await loadApplications(t)).toHaveLength(0);
		expect(await loadPendingApplications(t)).toHaveLength(1);
		const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		expect(scheduled.some(({ name }) => name.includes("notifications:sendMessage"))).toBe(false);
		expect(await t.query(confirmation.link, { token: token ?? "" })).toEqual({ state: "pending" });
	});

	it("uses the semester's own subject and text, with the company's name filled in", async () => {
		const { t } = await setup();
		const semesterId = await insertOpenSemester(t);
		await t.run((ctx) =>
			ctx.db.patch(semesterId, {
				confirmEmailSubject: "Bekreft for {bedrift}",
				confirmEmailText: "Hei {bedrift}!\n\nVi gleder oss.\nHilsen Kari",
			}),
		);

		const { emails } = await submitForm(t, { confirm: false });

		expect(emails[0]?.subject).toBe("Bekreft for FJORDKODE AS");
		expect(emails[0]?.html).toContain("Hei FJORDKODE AS!");
		expect(emails[0]?.html).toContain("Vi gleder oss.");
		expect(emails[0]?.html).toContain("Hilsen Kari");
		expect(emails[0]?.html).not.toContain("Så hyggelig at");
		expect(emails[0]?.html).toContain(`${HUGIN_URL}/bestill-bedpres/bekreft#token=`);

		const { submissionId } = await submitForm(t, { confirm: false });
		const spy = mockEmailSending();
		await t.action(resend, { submissionId });
		expect(collectEmails(spy)[0]?.subject).toBe("Bekreft for FJORDKODE AS");
	});

	it("receives the application once and shows the same receipt when the link is opened again", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.parse("2026-12-01T10:00:00Z"));
		const { t } = await setup();
		await insertOpenSemester(t);
		const { token = "" } = await submitForm(t, { confirm: false });

		const first = await t.mutation(confirmation.confirm, { token });
		const repeatResult = await t.mutation(confirmation.confirm, { token });

		expect(first).toEqual({
			state: "confirmed",
			receipt: {
				company: { name: "FJORDKODE AS", orgNumber: VALID_ORG_NUMBER },
				productId: await getProductId(t, "regularEvent"),
				minStudents: 25,
				maxStudents: 40,
				availableDates: ["2027-02-09", "2027-02-16"],
				venue: "campus",
				wantsToUseEscape: "unsure",
				billing: { ...BILLING_ADDRESS, reference: "PO-2027-014" },
				applicationDeadline: "2026-12-04",
				late: false,
			},
		});
		expect(repeatResult).toEqual(first);
		expect(await t.query(confirmation.link, { token })).toEqual(first);
		expect(await loadApplications(t)).toHaveLength(1);
	});

	it("sends a new link on request, and none once the application is received", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);
		const { token: firstToken = "", submissionId } = await submitForm(t, { confirm: false });

		const spy = mockEmailSending();
		await t.action(resend, { submissionId });
		const [email] = collectEmails(spy);
		const secondToken = extractToken(email?.html);
		expect(secondToken).not.toBe(firstToken);
		await t.mutation(internal.semesterPlanning.applications.confirmation.sendConfirmation, {
			token: secondToken,
			subject: "Emne",
			html: "Tekst",
		});
		expect(await listAll(t, "emails")).toHaveLength(2);

		await t.mutation(confirmation.confirm, { token: secondToken });
		expect(await t.query(confirmation.link, { token: firstToken })).toMatchObject({
			state: "confirmed",
		});

		spy.mockClear();
		await t.action(resend, { submissionId });
		expect(collectEmails(spy)).toHaveLength(0);
		spy.mockRestore();
		const { emails: resubmitted } = await submitForm(t, { submissionId });
		expect(resubmitted).toHaveLength(0);
		expect(await loadApplications(t)).toHaveLength(1);
	});

	it("sends a retry with a corrected email to the new address, and drops the old link", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);
		const submissionId = "corrected-email-abcdef";
		const typo = { name: "Ingrid Solberg", email: "ingird@fjordkode.no", phone: "+47 412 34 567" };
		const { token: oldToken = "" } = await submitForm(t, {
			submissionId,
			form: buildValidForm({ contact: typo }),
			confirm: false,
		});

		const { emails, token: newToken = "" } = await submitForm(t, { submissionId, confirm: false });

		expect(emails.map((email) => email.to)).toEqual(["ingrid@fjordkode.no"]);
		expect(await t.query(confirmation.link, { token: oldToken })).toEqual({ state: "invalid" });
		expect((await listAll(t, "emails")).map(({ to }) => to)).toEqual([["ingrid@fjordkode.no"]]);
		await t.mutation(confirmation.confirm, { token: newToken });
		expect((await loadApplications(t)).map((application) => application.contact.email)).toEqual([
			"ingrid@fjordkode.no",
		]);
	});

	it("answers expired after a day and deletes the unconfirmed application", async () => {
		vi.useFakeTimers();
		const { t } = await setup();
		await insertOpenSemester(t);
		const { token = "" } = await submitForm(t, { confirm: false });

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		expect(await t.mutation(confirmation.confirm, { token })).toEqual({ state: "expired" });

		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await loadPendingApplications(t)).toHaveLength(0);
		expect(await t.run((ctx) => ctx.db.query("companyApplicationConfirmations").collect())).toEqual(
			[],
		);
		expect(await loadApplications(t)).toHaveLength(0);
	});

	it("counts the unconfirmed application on its semester before it is deleted", async () => {
		vi.useFakeTimers();
		const { t } = await setup();
		const semesterId = await insertOpenSemester(t);
		await submitForm(t, { confirm: false });
		await submitForm(t, { confirm: false });

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		const semester = await t.run((ctx) => ctx.db.get(semesterId));
		expect(semester?.unconfirmedApplicationCount).toBe(2);
		expect(await loadPendingApplications(t)).toHaveLength(0);
	});

	it("keeps a received application when its links expire", async () => {
		vi.useFakeTimers();
		const { t } = await setup();
		await insertOpenSemester(t);
		await submitForm(t);

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await loadPendingApplications(t)).toHaveLength(0);
		expect(await loadApplications(t)).toHaveLength(1);
		const semester = await t.run((ctx) => ctx.db.query("semesters").first());
		expect(semester?.unconfirmedApplicationCount).toBeUndefined();
	});

	it.each([
		["confirmed", true, 1],
		["unconfirmed", false, 0],
	])("email log after the link expires: %s", async (_name, confirm, count) => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		await insertOpenSemester(t);
		const { token = "" } = await submitForm(t, { confirm });
		const [email] = await listAll(t, "emails");
		expect(email).toMatchObject({
			to: ["ingrid@fjordkode.no"],
			audience: "internals",
			status: "queued",
			text: expect.stringContaining("(personlig lenke)"),
		});
		expect(email?.text).not.toContain(token);
		expect(await listAll(t, "emailRecipients")).toMatchObject([{ companyId }]);

		vi.advanceTimersByTime(DAY_IN_MS + 1);
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await listAll(t, "emails")).toHaveLength(count);
		expect(await listAll(t, "emailRecipients")).toHaveLength(count);
	});

	it("keeps the email to a new company from other internals", async () => {
		const { t } = await setup();
		await insertOpenSemester(t);
		await submitForm(t);
		expect(await listAll(t, "emails")).toMatchObject([{ audience: "sender" }]);
	});

	it("sends nothing for an unknown token", async () => {
		const { t } = await setup();
		const spy = mockEmailSending();
		await t.mutation(internal.semesterPlanning.applications.confirmation.sendConfirmation, {
			token: "x".repeat(43),
			subject: "Emne",
			html: "Tekst",
		});
		expect(spy).not.toHaveBeenCalled();
		expect(await listAll(t, "emails")).toEqual([]);
	});

	it("counts the day it was sent against a hard deadline", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.parse("2026-12-04T20:00:00Z"));
		const { t } = await setup();
		const semesterId = await insertOpenSemester(t);
		await t.run((ctx) => ctx.db.patch(semesterId, { hardDeadline: true }));
		const { token = "" } = await submitForm(t, { confirm: false });

		vi.setSystemTime(Date.parse("2026-12-05T08:00:00Z"));
		expect(await t.mutation(confirmation.confirm, { token })).toMatchObject({
			state: "confirmed",
		});
		expect(await loadApplications(t)).toHaveLength(1);
	});

	it("refuses to confirm once the semester is closed or a date is no longer open", async () => {
		const { t } = await setup();
		const semesterId = await insertOpenSemester(t);
		const { token: closedToken = "" } = await submitForm(t, { confirm: false });
		const { token: dateToken = "" } = await submitForm(t, { confirm: false });

		await t.run(async (ctx) => {
			const date = await ctx.db
				.query("semesterDates")
				.withIndex("by_semesterId_and_date", (q) =>
					q.eq("semesterId", semesterId).eq("date", "2027-02-16"),
				)
				.unique();
			if (date) await ctx.db.patch(date._id, { closedLabel: "Eksamen" });
		});
		expect(await t.mutation(confirmation.confirm, { token: dateToken })).toEqual({
			state: "refused",
			message: "Én eller flere av datoene er ikke åpne lenger. Last inn siden på nytt.",
		});

		await t.run((ctx) => ctx.db.patch(semesterId, { status: "closed" }));
		expect(await t.mutation(confirmation.confirm, { token: closedToken })).toEqual({
			state: "refused",
			message: "Søknadene er stengt.",
		});
		expect(await loadApplications(t)).toHaveLength(0);
	});

	it.each([
		["a malformed token", "not-a-token"],
		["an unknown token", "a".repeat(43)],
	])("answers invalid to %s", async (_case, token) => {
		const { t } = await setup();
		expect(await t.query(confirmation.link, { token })).toEqual({ state: "invalid" });
		expect(await t.mutation(confirmation.confirm, { token })).toEqual({ state: "invalid" });
	});
});
