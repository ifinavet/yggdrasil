import { buildSemesterKey } from "@workspace/shared/products";
import { describe, expect, it } from "vitest";
import {
	groupPendingInvoices,
	type InvoiceSummary,
	isInvoiceSendable,
	listInvoiceSemesters,
	parseInvoiceView,
	selectInvoiceSemester,
	sumInvoices,
	sumInvoicesByProduct,
} from "./invoice-labels";

function buildInvoice(companyName: string, overrides: object = {}) {
	return { companyName, serviceAt: 10, status: "pending", ...overrides } as InvoiceSummary;
}

const listNames = (invoices: InvoiceSummary[]) => invoices.map((invoice) => invoice.companyName);

describe("groupPending", () => {
	it("puts delivered and incomplete invoices up for work and the rest under upcoming", () => {
		const groups = groupPendingInvoices(
			[
				buildInvoice("earlier"),
				buildInvoice("today", { serviceAt: 20 }),
				buildInvoice("future", { serviceAt: 21 }),
				buildInvoice("blocked", { issue: "Mangler pris" }),
				buildInvoice("future blocked", { serviceAt: 21, issue: "Mangler pris" }),
			],
			20,
		);
		expect(listNames(groups.ready)).toEqual(["earlier", "today", "blocked", "future blocked"]);
		expect(listNames(groups.upcoming)).toEqual(["future"]);
	});
});

describe("isInvoiceSendable", () => {
	it.each([
		["delivered", {}, true],
		["delivered this second", { serviceAt: 20 }, true],
		["upcoming", { serviceAt: 21 }, false],
		["incomplete", { issue: "Mangler pris" }, false],
		["sent", { status: "sent" }, false],
		["cancelled", { status: "cancelled" }, false],
	])("%s", (_case, overrides, expected) => {
		expect(isInvoiceSendable(buildInvoice("a", overrides), 20)).toBe(expected);
	});
});

describe("invoice totals", () => {
	const bedpres = { name: "Bedpres" };
	const invoices = [
		buildInvoice("a", { product: bedpres, amountOre: 100 }),
		buildInvoice("b", { product: { name: "Annonse" }, amountOre: 300 }),
		buildInvoice("c", { product: bedpres, amountOre: 50 }),
		buildInvoice("d", { product: bedpres }),
		buildInvoice("e", { product: null, amountOre: 7 }),
	];

	it("skips invoices without an amount", () => {
		expect(sumInvoices(invoices)).toBe(457);
		expect(sumInvoices([])).toBe(0);
	});

	it("groups by product with the largest first", () => {
		expect(sumInvoicesByProduct(invoices)).toEqual([
			{ name: "Annonse", ore: 300 },
			{ name: "Bedpres", ore: 150 },
			{ name: null, ore: 7 },
		]);
	});
});

describe("parseInvoiceView", () => {
	it.each([
		[null, "ready"],
		["", "ready"],
		["unknown", "ready"],
		["upcoming", "upcoming"],
		["sent", "sent"],
		["cancelled", "ready"],
	])("%s", (value, expected) => {
		expect(parseInvoiceView(value)).toBe(expected);
	});
});

describe("invoice semesters", () => {
	const december = Date.UTC(2026, 11, 30, 12);
	const newYear = Date.UTC(2027, 0, 2, 12);
	const nextAutumn = Date.UTC(2027, 9, 1, 12);
	const listKeys = (now: number) => listInvoiceSemesters(now).map(buildSemesterKey);

	it.each([
		["the first semester", december, ["2026-1"]],
		["right after New Year", newYear, ["2027-0", "2026-1"]],
		["a year later", nextAutumn, ["2027-1", "2027-0", "2026-1"]],
	])("lists %s", (_case, now, expected) => {
		expect(listKeys(now)).toEqual(expected);
	});

	it.each([
		["2027-0", newYear, "2027-0"],
		[null, newYear, "2026-1"],
		["2019-0", nextAutumn, "2027-1"],
		["junk", december, "2026-1"],
	])("selects %s", (key, now, expected) => {
		expect(buildSemesterKey(selectInvoiceSemester(key, listInvoiceSemesters(now), now))).toBe(
			expected,
		);
	});
});
