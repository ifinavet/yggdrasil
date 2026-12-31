import type { CompanyStats, InsightEvent } from "@workspace/shared/insight";
import { describe, expect, it, vi } from "vitest";
import { appendListingCount, isRevenueUnknown } from "./company-portfolio";

vi.mock("next/navigation", () => ({}));

function buildStats(overrides: Partial<CompanyStats>): CompanyStats {
	return {
		company: {
			companyId: "fjordkode",
			name: "Fjordkode",
			mainSponsor: false,
			status: "none",
			sales: [],
			feedback: [],
		},
		companyEvents: [],
		events: 0,
		demand: null,
		attendance: null,
		revenueOre: 0,
		listings: 0,
		archivedListings: 0,
		ratings: [0, 0, 0, 0, 0],
		yes: 0,
		answers: 0,
		lastEvent: null,
		semesters: 0,
		...overrides,
	};
}

const archivedEvent = { isArchived: true } as InsightEvent;
const registeredEvent = { isArchived: false } as InsightEvent;

describe("isRevenueUnknown", () => {
	it.each([
		{ name: "archived events", stats: { companyEvents: [archivedEvent] }, isUnknown: true },
		{
			name: "archived listings",
			stats: { listings: 2, archivedListings: 2 },
			isUnknown: true,
		},
		{ name: "a registered event", stats: { companyEvents: [registeredEvent] }, isUnknown: false },
		{
			name: "a registered listing beside archived ones",
			stats: { companyEvents: [archivedEvent], listings: 3, archivedListings: 2 },
			isUnknown: false,
		},
		{
			name: "an archived event with a product",
			stats: {
				companyEvents: [{ isArchived: true, product: "Bedriftspresentasjon" } as InsightEvent],
			},
			isUnknown: false,
		},
		{
			name: "revenue",
			stats: { companyEvents: [archivedEvent], revenueOre: 100 },
			isUnknown: false,
		},
	])("is $isUnknown with $name", ({ stats, isUnknown }) => {
		expect(isRevenueUnknown(buildStats(stats))).toBe(isUnknown);
	});
});

describe("appendListingCount", () => {
	it.each([
		["only archived events", [archivedEvent], 0, "17 000 kr"],
		["archived events and a listing", [archivedEvent], 2, "17 000 kr, 2 annonser"],
		["archived and current events", [archivedEvent, registeredEvent], 0, "17 000 kr, 0 annonser"],
		["no events", [], 0, "17 000 kr, 0 annonser"],
	])("%s", (_, events, listings, expected) => {
		expect(appendListingCount("17 000 kr", { companyEvents: events, listings })).toBe(expected);
	});
});
