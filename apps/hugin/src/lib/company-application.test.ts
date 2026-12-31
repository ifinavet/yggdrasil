import { applicationFormSchema } from "@workspace/shared/semester/application";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type ApplicationDraft,
	applicationDraftSchema,
	countAnsweredQuestions,
	createEmptyDraft,
	findDraftErrors,
	findInvalidQuestion,
	parseStudentCount,
	REQUIRED_QUESTIONS,
	selectDraftSemesterId,
	toSubmission,
} from "./company-application";
import {
	calculateCalendarMonths,
	formatBillingLines,
	formatDateList,
	formatProductDescription,
} from "./company-application-format";
import { loadDraft, loadDraftSemesterId, saveDraft } from "./company-application-storage";
import type { CompanyReview } from "./company-changes";

function completeDraft(overrides: Partial<ApplicationDraft> = {}): ApplicationDraft {
	return {
		...createEmptyDraft(),
		company: { orgNumber: "924773189", name: "FJORDKODE AS", organizationForm: "AS" },
		newCompany: { displayName: "Fjordkode", description: "<p>Betaling</p>", logo: "storage-1" },
		contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no", phone: "+47 412 34 567" },
		productId: "product-1",
		students: "25–40",
		description: "Presentasjon og kodeoppgave.",
		availableDates: ["2027-01-28", "2027-02-02"],
		venue: "campus",
		foodAndDrinks: true,
		foodPurchasedBy: "company",
		wantsToUseEscape: "unsure",
		billing: {
			addressId: "",
			address: " Storgata 1, 0155 Oslo ",
			email: " faktura@fjordkode.no ",
			reference: " PO-2027-014 ",
			ehfInvoice: true,
		},
		consent: true,
		...overrides,
	};
}

const registeredProfile = { displayName: "Fjordkode", description: "<p>Betaling</p>" };
const registeredCompany = {
	name: registeredProfile.displayName,
	description: registeredProfile.description,
};

function createRegisteredDraft(review: Partial<CompanyReview>): ApplicationDraft {
	return completeDraft({
		company: { orgNumber: "924773189", name: "Fjordkode", companyId: "company-1" },
		...review,
	});
}

describe("company application draft", () => {
	it("reports every required question as unanswered on an empty draft", () => {
		const errors = findDraftErrors(createEmptyDraft());
		expect(countAnsweredQuestions(errors)).toBe(0);
		for (const key of REQUIRED_QUESTIONS) expect(errors[key]).toBeTruthy();
		expect(errors.additionalInfo).toBeUndefined();
		expect(findInvalidQuestion(errors)).toBe("company");
	});

	it("accepts a complete draft and trims optional text to what the backend takes", () => {
		expect(findDraftErrors(completeDraft())).toEqual({});
		const form = applicationFormSchema.parse(toSubmission(completeDraft()));
		expect(form.orgNumber).toBe("924773189");
		expect(form.minStudents).toBe(25);
		expect(form.billing).toEqual({
			address: "Storgata 1, 0155 Oslo",
			email: "faktura@fjordkode.no",
			reference: "PO-2027-014",
			ehfInvoice: true,
		});
		expect(countAnsweredQuestions({})).toBe(REQUIRED_QUESTIONS.length);
	});

	it("needs a company picked from the registry", () => {
		const errors = findDraftErrors(completeDraft({ company: null }));
		expect(errors.company).toBe("Velg bedriften.");
		expect(findInvalidQuestion(errors)).toBe("company");
	});

	it.each([
		["displayName", " ", "Skriv bedriftens navn."],
		["description", "<p></p>", "Skriv en beskrivelse av bedriften."],
		["logo", "", "Last opp en logo."],
	])("needs %s for a new company", (part, value, message) => {
		const { newCompany } = completeDraft();
		const errors = findDraftErrors(completeDraft({ newCompany: { ...newCompany, [part]: value } }));
		expect(errors).toEqual({ [`newCompany.${part}`]: message });
		expect(findInvalidQuestion(errors)).toBe("company");
		expect(countAnsweredQuestions(errors)).toBe(REQUIRED_QUESTIONS.length - 1);
	});

	it("sends no company profile for a registered company", () => {
		const draft = completeDraft({
			company: { orgNumber: "924773189", name: "Fjordkode", companyId: "company-1" },
			newCompany: createEmptyDraft().newCompany,
		});
		expect(findDraftErrors(draft)).toEqual({});
		expect(applicationFormSchema.parse(toSubmission(draft)).newCompany).toBeUndefined();
	});

	it.each([
		["no answer", { companyCorrect: "" }, { companyCorrect: "Svar ja eller nei." }],
		[
			"a no without changes",
			{ companyCorrect: "no", companyChanges: { ...registeredProfile, logo: "" } },
			{ companyChanges: "Endre minst ett felt, eller svar ja." },
		],
		["a yes", { companyCorrect: "yes" }, {}],
	] as const)("checks a registered company with %s", (_case, review, expected) => {
		const draft = createRegisteredDraft(review);
		const errors = findDraftErrors(draft, undefined, registeredCompany);
		expect(errors).toEqual(expected);
		expect(countAnsweredQuestions(errors)).toBe(
			REQUIRED_QUESTIONS.length - (Object.keys(expected).length > 0 ? 1 : 0),
		);
	});

	it("sends only the fields a registered company changed", () => {
		const draft = createRegisteredDraft({
			companyCorrect: "no",
			companyChanges: { ...registeredProfile, displayName: "Fjordkode Norge", logo: "" },
		});
		expect(toSubmission(draft, registeredCompany).companyChanges).toEqual({
			displayName: "Fjordkode Norge",
		});
		expect(
			toSubmission({ ...draft, companyCorrect: "yes" }, registeredCompany).companyChanges,
		).toBeUndefined();
	});

	it("reads a stored draft saved before the company profile existed", () => {
		const { newCompany: _, ...stored } = completeDraft();
		expect(applicationDraftSchema.parse(stored).newCompany).toEqual(createEmptyDraft().newCompany);
	});

	it("shows the student cap straight away, even while other answers are missing", () => {
		const products = [{ _id: "product-1", name: "Ordinær bedriftspresentasjon", maxStudents: 40 }];
		const draft = { ...createEmptyDraft(), productId: "product-1", students: "30-60" };
		expect(findDraftErrors(draft, products).students).toBe(
			"Ordinær bedriftspresentasjon har plass til 40.",
		);
		expect(findDraftErrors({ ...draft, students: "30-40" }, products).students).toBeUndefined();
		expect(findDraftErrors(draft, [{ _id: "product-2", name: "Stor" }]).students).toBeUndefined();
	});

	it.each([
		["30", { min: 30, max: 30 }],
		["20–40", { min: 20, max: 40 }],
		[" 20 - 40 ", { min: 20, max: 40 }],
		["ca 30", null],
		["", null],
	])("reads «%s» as a student count", (text, expected) => {
		expect(parseStudentCount(text)).toEqual(expected);
	});

	it("asks for a number when the student count cannot be read", () => {
		const errors = findDraftErrors(completeDraft({ students: "mange" }));
		expect(errors.students).toBe("Skriv et antall, for eksempel 30 eller 20–40.");
	});

	it("rejects a minimum above the maximum", () => {
		const errors = findDraftErrors(completeDraft({ students: "40–20" }));
		expect(errors.students).toMatch(/Minste antall/);
	});

	it("leaves food purchasing for later when there is no food", () => {
		const draft = completeDraft({ foodAndDrinks: false, foodPurchasedBy: "" });
		expect(toSubmission(draft).foodPurchasedBy).toBe("undecided");
		expect(findDraftErrors(draft)).toEqual({});
	});

	it("counts a missing food purchaser against the food question", () => {
		const errors = findDraftErrors(completeDraft({ foodAndDrinks: true, foodPurchasedBy: "" }));
		expect(errors.foodPurchasedBy).toBeTruthy();
		expect(findInvalidQuestion(errors)).toBe("foodAndDrinks");
		expect(countAnsweredQuestions(errors)).toBe(REQUIRED_QUESTIONS.length - 1);
	});

	it("requires consent and at least one date", () => {
		const errors = findDraftErrors(completeDraft({ consent: false, availableDates: [] }));
		expect(errors.consent).toBeTruthy();
		expect(errors.availableDates).toBe("Velg minst én dato.");
	});
});

describe("company application billing", () => {
	const billing = {
		addressId: "",
		address: "Storgata 1, 0155 Oslo",
		email: "faktura@fjordkode.no",
		reference: "PO-2027-014",
		ehfInvoice: false,
	};

	it.each([
		["address", "Skriv fakturaadressen."],
		["email", "Skriv en gyldig fakturaepost."],
		["reference", "Skriv en referanseperson."],
	])("needs the %s", (field, message) => {
		const draft = completeDraft({ billing: { ...billing, [field]: " " } });
		expect(findDraftErrors(draft).billing).toBe(message);
	});

	it("sends the chosen address instead of the typed one", () => {
		const draft = completeDraft({ billing: { ...billing, addressId: "saved" } });
		expect(findDraftErrors(draft)).toEqual({});
		expect(applicationFormSchema.parse(toSubmission(draft)).billing).toEqual({
			addressId: "saved",
			reference: "PO-2027-014",
			ehfInvoice: false,
		});
	});

	it("needs a reference with a chosen address", () => {
		const draft = completeDraft({ billing: { ...createEmptyDraft().billing, addressId: "saved" } });
		expect(findDraftErrors(draft).billing).toBe("Skriv en referanseperson.");
	});

	it("keeps EHF off for a stored draft saved before the checkbox existed", () => {
		const draft = applicationDraftSchema.parse({ billing: { email: "a@b.no", details: "" } });
		expect(draft.billing.ehfInvoice).toBe(false);
	});

	it("reports an invalid invoice email under the billing question", () => {
		const errors = findDraftErrors(completeDraft({ billing: { ...billing, email: "faktura" } }));
		expect(errors.billing).toBe("Skriv en gyldig fakturaepost.");
	});

	it("shows each billing field as its own receipt line", () => {
		expect(formatBillingLines({ ...billing, ehfInvoice: true })).toEqual([
			billing.address,
			billing.email,
			billing.reference,
			"Faktura som EHF",
		]);
		expect(formatBillingLines({})).toEqual([]);
	});
});

describe("company application saved draft", () => {
	const store = new Map<string, string>();

	function stubStorage() {
		store.clear();
		vi.stubGlobal("window", {
			localStorage: {
				getItem: (key: string) => store.get(key) ?? null,
				setItem: (key: string, value: string) => store.set(key, value),
				removeItem: (key: string) => store.delete(key),
			},
		});
	}

	afterEach(() => vi.unstubAllGlobals());

	it("restores a saved draft for its own semester as it was", () => {
		stubStorage();
		const values = completeDraft();
		saveDraft({ semesterId: "semester-1", submissionId: "submission-1", values });

		expect(loadDraftSemesterId()).toBe("semester-1");
		expect(loadDraft("semester-1")).toEqual({
			semesterId: "semester-1",
			submissionId: "submission-1",
			values,
		});
	});

	it("carries a draft over to another semester without its dates, under a new submission id", () => {
		stubStorage();
		const values = completeDraft();
		saveDraft({ semesterId: "semester-1", submissionId: "submission-1", values });

		const carriedDraft = loadDraft("semester-2");

		expect(carriedDraft?.semesterId).toBe("semester-2");
		expect(carriedDraft?.submissionId).not.toBe("submission-1");
		expect(carriedDraft?.values).toEqual({ ...values, availableDates: [] });
	});

	it("keeps one draft per semester, so switching back brings the first one back untouched", () => {
		stubStorage();
		const spring = { semesterId: "spring", submissionId: "s-1", values: completeDraft() };
		saveDraft(spring);
		const autumn = loadDraft("autumn");
		if (!autumn) throw new Error("Expected a carried-over draft.");
		saveDraft({ ...autumn, values: { ...autumn.values, description: "Noe annet" } });

		expect(loadDraftSemesterId()).toBe("autumn");
		expect(loadDraft("spring")).toEqual(spring);
		expect(loadDraft("autumn")?.values.description).toBe("Noe annet");
	});

	it("reads a draft saved before drafts were kept per semester, then moves it", () => {
		stubStorage();
		const values = completeDraft();
		store.set(
			"hugin.company-application.draft.v1",
			JSON.stringify({ semesterId: "semester-1", submissionId: "submission-1", values }),
		);

		expect(loadDraftSemesterId()).toBe("semester-1");
		const draft = loadDraft("semester-1");
		expect(draft).toEqual({ semesterId: "semester-1", submissionId: "submission-1", values });
		if (!draft) throw new Error("Expected the draft.");
		saveDraft(draft);
		expect(store.has("hugin.company-application.draft.v1")).toBe(false);
		expect(loadDraft("semester-1")).toEqual(draft);
	});

	it("keeps the old draft when the new one cannot be written", () => {
		stubStorage();
		const legacy = JSON.stringify({
			semesterId: "semester-1",
			submissionId: "submission-1",
			values: completeDraft(),
		});
		store.set("hugin.company-application.draft.v1", legacy);
		const full = window.localStorage;
		vi.stubGlobal("window", {
			localStorage: {
				...full,
				setItem: () => {
					throw new DOMException("Full", "QuotaExceededError");
				},
			},
		});

		const draft = loadDraft("semester-1");
		if (!draft) throw new Error("Expected the draft.");
		saveDraft(draft);

		expect(store.get("hugin.company-application.draft.v1")).toBe(legacy);
	});

	it("has no draft to restore when nothing is saved", () => {
		stubStorage();
		expect(loadDraftSemesterId()).toBeNull();
		expect(loadDraft("semester-1")).toBeNull();
	});

	it("falls back to unanswered for anything unreadable, and drops unknown keys", () => {
		stubStorage();
		store.set(
			"hugin.company-application.drafts.v2",
			JSON.stringify({
				lastSemesterId: "semester-1",
				drafts: {
					"semester-1": {
						semesterId: "semester-1",
						submissionId: "submission-1",
						values: {
							description: "Presentasjon",
							availableDates: "2027-01-28",
							company: { name: "Uten org.nr." },
							contact: { name: "Ingrid", email: 42 },
							minStudents: "20",
						},
					},
				},
			}),
		);

		const draft = loadDraft("semester-1");
		expect(draft?.values).toEqual({
			...createEmptyDraft(),
			description: "Presentasjon",
			contact: { name: "Ingrid", email: "", phone: "" },
		});
		expect(draft?.values).not.toHaveProperty("minStudents");
	});

	it("ignores a draft that is not an object", () => {
		stubStorage();
		store.set("hugin.company-application.draft.v1", "[1, 2]");
		expect(loadDraft("semester-1")).toBeNull();
	});
});

describe("company application dates", () => {
	it("spans the calendar from the first to the last open month", () => {
		const months = calculateCalendarMonths(["2027-04-06", "2027-01-21", "2027-02-02"]);
		expect(months?.first).toEqual(new Date(2027, 0, 1));
		expect(months?.count).toBe(4);
		expect(calculateCalendarMonths([])).toBeNull();
	});

	it("lists chosen dates compactly, naming each month once", () => {
		expect(formatDateList(["2027-02-04", "2027-01-28", "2027-02-02", "2027-02-09"])).toBe(
			"28. jan, 2., 4. og 9. feb",
		);
		expect(formatDateList(["2027-01-28"])).toBe("28. jan");
	});
});

describe("company application prices", () => {
	it("describes a product with its price in kroner", () => {
		expect(
			formatProductDescription({ maxStudents: 40, unitPriceOre: 3_000_000 }).replace(/\s/g, " "),
		).toBe("Inntil 40 studenter · 30 000 kr eks. mva.");
	});

	it("asks again when the chosen product is no longer offered", () => {
		const draft = { ...createEmptyDraft(), productId: "product-1" };
		const products = [{ _id: "product-2", name: "Stor" }];
		expect(findDraftErrors(draft, products).productId).toBe(
			"Velg hva slags arrangement dere ønsker.",
		);
		expect(
			findDraftErrors(draft, [{ _id: "product-1", name: "Ordinær" }]).productId,
		).toBeUndefined();
		expect(findDraftErrors(draft).productId).toBeUndefined();
		expect(findDraftErrors(draft, []).productId).toBe("Velg hva slags arrangement dere ønsker.");
	});

	it("leaves the price out when the event type has no priced product", () => {
		expect(formatProductDescription({ maxStudents: 40 })).toBe("Inntil 40 studenter");
		expect(formatProductDescription({})).toBe("Over 40 studenter");
	});
});

describe("selectDraftSemesterId", () => {
	const oldSemester = { _id: "old", applicationDeadline: "2026-04-01" };
	const current = { _id: "new", applicationDeadline: "2026-12-01" };

	it("opens the draft's semester while its deadline has not passed", () => {
		expect(selectDraftSemesterId([oldSemester, current], "new", "2026-11-01")).toBe("new");
		expect(selectDraftSemesterId([oldSemester, current], "old", "2026-04-01")).toBe("old");
	});

	it("does not reopen an old semester whose deadline has passed, or one that is closed", () => {
		expect(selectDraftSemesterId([oldSemester, current], "old", "2026-11-01")).toBeNull();
		expect(selectDraftSemesterId([current], "gone", "2026-11-01")).toBeNull();
		expect(selectDraftSemesterId([current], null, "2026-11-01")).toBeNull();
	});
});
