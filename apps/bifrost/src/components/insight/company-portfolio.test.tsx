import type { CompanyStats, InsightEvent } from "@workspace/shared/insight";
import { describe, expect, it } from "vitest";
import { isSalesUnknown } from "./company-portfolio";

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
		own: [],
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

describe("isSalesUnknown", () => {
	it.each([
		{ name: "archived events", stats: { own: [archivedEvent] }, isUnknown: true },
		{
			name: "archived listings",
			stats: { listings: 2, archivedListings: 2 },
			isUnknown: true,
		},
		{ name: "a registered event", stats: { own: [registeredEvent] }, isUnknown: false },
		{
			name: "a registered listing beside archived ones",
			stats: { own: [archivedEvent], listings: 3, archivedListings: 2 },
			isUnknown: false,
		},
		{ name: "revenue", stats: { own: [archivedEvent], revenueOre: 100 }, isUnknown: false },
	])("is $isUnknown with $name", ({ stats, isUnknown }) => {
		expect(isSalesUnknown(buildStats(stats))).toBe(isUnknown);
	});
});
