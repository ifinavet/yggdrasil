import { JOB_LISTING_ORDER_DEFAULTS } from "@workspace/shared/job-listing-orders";
import { describe, expect, it } from "vitest";
import { companyCopy } from "./copy";
import { createEmptyOrderForm, type OrderFormValues } from "./form-values";
import {
	buildSubmissionAttempt,
	findOrderFormErrors,
	formatFieldPath,
	type OrderContext,
	toOrderForm,
} from "./submit";

const today = "2026-09-25";
const settings = JOB_LISTING_ORDER_DEFAULTS;
const registeredCompany = { name: "Acme", description: "<p>Om Acme</p>" };
const context: OrderContext = { productId: "product-1", registeredCompany };
const typedValues = { address: "Gate 1", email: "faktura@acme.no", reference: "Ola" };
const billing = { addressId: "", ...typedValues };

const listing = {
	title: "Utvikler",
	teaser: "Bli med på laget",
	description: "<p>Kode</p>",
	applicationUrl: "https://acme.no/jobb",
	deadline: "2026-10-01",
	type: settings.jobTypes[0] ?? "",
};

function createValidValues(overrides: Partial<OrderFormValues> = {}): OrderFormValues {
	const values = createEmptyOrderForm();
	return {
		...values,
		company: { ...values.company, companyId: "company-1" },
		companyCorrect: "yes",
		listings: [listing],
		contact: { name: "Kari", email: "kari@acme.no", phone: "" },
		billing,
		confirmAmount: true,
		...overrides,
	};
}

describe("toOrderForm", () => {
	it("sends only what an existing company confirmed as correct", () => {
		expect(toOrderForm(createValidValues(), context)).toEqual({
			company: { kind: "existing", companyId: "company-1" },
			productId: "product-1",
			startup: false,
			listings: [listing],
			contact: { name: "Kari", email: "kari@acme.no" },
			billing: typedValues,
			ehfInvoice: false,
			confirmAmount: true,
		});
	});

	it("keeps the phone and a trimmed note when given", () => {
		const form = toOrderForm(
			createValidValues({
				contact: { name: "Kari", email: "kari@acme.no", phone: "+47 12345678" },
				note: "  Hei  ",
			}),
			context,
		);
		expect(form.contact.phone).toBe("+47 12345678");
		expect(form.note).toBe("Hei");
	});

	it("sends only fields that differ from the company on file when the answer is no", () => {
		const form = toOrderForm(
			createValidValues({
				companyCorrect: "no",
				companyChanges: { displayName: " Acme ", description: "<p>Ny tekst</p>", logo: "" },
			}),
			context,
		);
		expect(form.companyChanges).toEqual({ description: "<p>Ny tekst</p>" });
	});

	it("drops an empty rich text description from the changes", () => {
		const form = toOrderForm(
			createValidValues({
				companyCorrect: "no",
				companyChanges: { displayName: "Acme AS", description: "<p></p>", logo: "storage-1" },
			}),
			context,
		);
		expect(form.companyChanges).toEqual({ displayName: "Acme AS", logo: "storage-1" });
	});

	it("ignores change fields when the answer is yes", () => {
		const form = toOrderForm(
			createValidValues({ companyChanges: { displayName: "Annet", description: "", logo: "" } }),
			context,
		);
		expect(form).not.toHaveProperty("companyChanges");
	});

	it("maps a new company from the registry", () => {
		const form = toOrderForm(
			createValidValues({
				company: {
					kind: "new",
					companyId: "",
					orgNumber: "923609016",
					registryName: "ACME AS",
					displayName: "Acme",
					description: "<p>Om</p>",
					logo: "storage-2",
				},
				companyChanges: { displayName: "Ignorert", description: "", logo: "" },
				companyCorrect: "no",
			}),
			context,
		);
		expect(form.company).toEqual({
			kind: "new",
			orgNumber: "923609016",
			displayName: "Acme",
			description: "<p>Om</p>",
			logo: "storage-2",
		});
		expect(form).not.toHaveProperty("companyChanges");
	});

	it("sends the picked billing address in place of the typed one", () => {
		const values = createValidValues({
			billing: { ...billing, addressId: "saved" },
			ehfInvoice: true,
		});
		expect(toOrderForm(values, context)).toMatchObject({
			billing: { addressId: "saved", reference: "Ola" },
			ehfInvoice: true,
		});
		expect(toOrderForm(values, context).billing).not.toHaveProperty("address");
	});
});

describe("formatFieldPath", () => {
	it("formats array indexes the way TanStack Form names fields", () => {
		expect(formatFieldPath(["listings", 2, "title"])).toBe("listings[2].title");
		expect(formatFieldPath(["company", "companyId"])).toBe("company.companyId");
		expect(formatFieldPath(["confirmAmount"])).toBe("confirmAmount");
	});
});

describe("findOrderFormErrors", () => {
	it("accepts a complete order", () => {
		expect(findOrderFormErrors(createValidValues(), context, settings, today)).toEqual({});
	});

	it("asks for a yes or no on an existing company", () => {
		const errors = findOrderFormErrors(
			createValidValues({ companyCorrect: "" }),
			context,
			settings,
			today,
		);
		expect(errors.companyCorrect).toBe(companyCopy.answerRequired);
	});

	it("asks for a company before anything else about it", () => {
		const values = createValidValues({ companyCorrect: "" });
		const errors = findOrderFormErrors(
			{ ...values, company: { ...values.company, companyId: "" } },
			context,
			settings,
			today,
		);
		expect(errors["company.companyId"]).toBe("Velg bedriften.");
		expect(errors).not.toHaveProperty("companyCorrect");
	});

	it("keys listing errors by field name", () => {
		const errors = findOrderFormErrors(
			createValidValues({ listings: [listing, { ...listing, deadline: "2026-09-24", title: "" }] }),
			context,
			settings,
			today,
		);
		expect(errors["listings[1].deadline"]).toBe("Søknadsfristen har passert.");
		expect(errors["listings[1].title"]).toBe(
			`Tittelen kan ha høyst ${settings.titleMaxLength} tegn.`,
		);
		expect(errors).not.toHaveProperty("listings[0].title");
	});

	it("requires a typed or picked billing address, and a reference", () => {
		const collectBillingErrors = (overrides: Partial<OrderFormValues["billing"]>) =>
			findOrderFormErrors(
				createValidValues({ billing: { ...createEmptyOrderForm().billing, ...overrides } }),
				context,
				settings,
				today,
			);
		expect(collectBillingErrors({})).toEqual({
			"billing.address": "Skriv fakturaadressen.",
			"billing.email": "Skriv en gyldig fakturaepost.",
			"billing.reference": "Skriv en referanseperson.",
		});
		expect(collectBillingErrors({ addressId: "saved", reference: "Ola" })).toEqual({});
	});

	it("rejects a no answer without any change", () => {
		const errors = findOrderFormErrors(
			createValidValues({
				companyCorrect: "no",
				companyChanges: { displayName: "Acme", description: "<p>Om Acme</p>", logo: "" },
			}),
			context,
			settings,
			today,
		);
		expect(errors.companyChanges).toBe("Endre minst ett felt, eller svar ja.");
	});

	it("requires the amount to be confirmed", () => {
		const errors = findOrderFormErrors(
			createValidValues({ confirmAmount: false }),
			context,
			settings,
			today,
		);
		expect(errors.confirmAmount).toBe("Bekreft bestillingen og beløpet.");
	});
});

describe("submission retries", () => {
	it("reuses the id for an identical retry and changes it after editing the payload", () => {
		const form = toOrderForm(createValidValues(), context);
		const first = buildSubmissionAttempt(form);
		expect(buildSubmissionAttempt({ ...form }, first)).toEqual(first);
		expect(buildSubmissionAttempt({ ...form, note: "Corrected" }, first).submissionId).not.toBe(
			first.submissionId,
		);
	});
});
