import { describe, expect, it } from "vitest";

const sources: Record<string, string> = import.meta.glob(
	["../**/*.ts", "!../**/*.test.ts", "!../_generated/**"],
	{ query: "?raw", import: "default", eager: true },
);

const listUsers = (pattern: RegExp) =>
	Object.entries(sources)
		.filter(([, source]) => pattern.test(source))
		.map(([path]) => path.replace(/^(\.\.\/|\.\/)/, (prefix) => (prefix === "./" ? "mail/" : "")))
		.sort((a, b) => a.localeCompare(b));

describe("mail module", () => {
	it("sends a draft only when the person confirms it", () => {
		expect(listUsers(/\bapproveDraft\b/)).toEqual(["assistant/proposals.ts", "mail/drafts.ts"]);
		expect(listUsers(/\bsendApprovedDraft\b/)).toEqual(["mail/drafts.ts", "mail/send.ts"]);
	});

	it("gives no tool, schedule or other function the confirmation", () => {
		expect(listUsers(/assistant\.proposals(?:\.confirm\b|\[)/)).toEqual([
			"assistant/slack/replies.ts",
		]);
	});

	it("sends company email without a draft only from fixed templates", () => {
		expect(listUsers(/\bsendCompanyEmail\b|\bmail\.company\b/)).toEqual([
			"events/planning/delivery.ts",
			"feedback/reports/messages.ts",
			"jobListingOrders/emails.ts",
			"jobListingOrders/orders.ts",
			"mail/company.ts",
			"semesterPlanning/applications/confirmation.ts",
			"semesterPlanning/interest/mutations.ts",
		]);
	});

	it("knows nothing about the assistant", () => {
		const importers = listUsers(/from "(?:\.\.\/)+assistant\//);
		expect(importers.filter((path) => path.startsWith("mail/"))).toEqual([]);
	});
});
