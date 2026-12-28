import { describe, expect, it } from "vitest";
import { type CompanyReview, companyChangeErrors } from "./company-changes";

const companyOnFile = { name: "Acme", description: "<p>Om Acme</p>" };

describe("companyChangeErrors", () => {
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
		expect(companyChangeErrors(values, companyOnFile)).toEqual({});
	});

	it("accepts a new logo alone", () => {
		const values = createChangeReview({
			displayName: "Acme",
			description: "<p>Om Acme</p>",
			logo: "storage-1",
		});
		expect(companyChangeErrors(values, companyOnFile)).toEqual({});
	});

	it("rejects changes identical to what is on file", () => {
		const values = createChangeReview({
			displayName: " Acme ",
			description: "<p>Om Acme</p>",
			logo: "",
		});
		expect(companyChangeErrors(values, companyOnFile)).toEqual({
			companyChanges: "Endre minst ett felt, eller svar ja.",
		});
	});

	it("reports a too long display name on its field", () => {
		const values = createChangeReview({ displayName: "A".repeat(101), description: "", logo: "" });
		expect(companyChangeErrors(values, companyOnFile)).toHaveProperty([
			"companyChanges.displayName",
		]);
	});
});
