import { describe, expect, it } from "vitest";
import { type CompanyReview, findCompanyChangeErrors } from "./company-changes";

const registeredCompany = { name: "Acme", description: "<p>Om Acme</p>" };

describe("findCompanyChangeErrors", () => {
	const createChangeReview = (companyChanges: CompanyReview["companyChanges"]): CompanyReview => ({
		companyCorrect: "no",
		companyChanges,
	});

	it("accepts a changed display name", () => {
		const values = createChangeReview({
			displayName: "Acme AS",
			description: "<p>Om Acme</p>",
			logo: "",
		});
		expect(findCompanyChangeErrors(values, registeredCompany)).toEqual({});
	});

	it("accepts a new logo alone", () => {
		const values = createChangeReview({
			displayName: "Acme",
			description: "<p>Om Acme</p>",
			logo: "storage-1",
		});
		expect(findCompanyChangeErrors(values, registeredCompany)).toEqual({});
	});

	it("rejects changes identical to what is on file", () => {
		const values = createChangeReview({
			displayName: " Acme ",
			description: "<p>Om Acme</p>",
			logo: "",
		});
		expect(findCompanyChangeErrors(values, registeredCompany)).toEqual({
			companyChanges: "Endre minst ett felt, eller svar ja.",
		});
	});

	it("reports a too long display name on its field", () => {
		const values = createChangeReview({ displayName: "A".repeat(101), description: "", logo: "" });
		expect(findCompanyChangeErrors(values, registeredCompany)).toHaveProperty([
			"companyChanges.displayName",
		]);
	});
});
