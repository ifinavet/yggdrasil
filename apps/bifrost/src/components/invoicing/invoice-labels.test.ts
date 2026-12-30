import { describe, expect, it } from "vitest";
import { groupPending, type InvoiceSummary } from "./invoice-labels";

function buildInvoice(companyName: string, serviceAt: number, issue?: string) {
	return { companyName, serviceAt, status: "pending", issue } as InvoiceSummary;
}

describe("groupPending", () => {
	it("keeps delivered items in the work queue and future events separate", () => {
		const groups = groupPending(
			[
				buildInvoice("earlier", 10),
				buildInvoice("today", 20),
				buildInvoice("future", 21),
				buildInvoice("blocked", 10, "Mangler pris"),
			],
			20,
		);
		expect(groups.ready.map((entry) => entry.companyName)).toEqual(["earlier", "today"]);
		expect(groups.upcoming.map((entry) => entry.companyName)).toEqual(["future"]);
		expect(groups.blocked.map((entry) => entry.companyName)).toEqual(["blocked"]);
	});
});
