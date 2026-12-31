import {
	type ApplicationState,
	type CompanyStats,
	collectOutboundTargets,
	listInsightSemesters,
} from "@workspace/shared/insight";
import { describe, expect, it } from "vitest";

const parseTimestamp = Date.parse;
const semesters = listInsightSemesters(parseTimestamp("2026-12-10"));

function buildCompanyStats(
	name: string,
	overrides: Partial<Omit<CompanyStats, "company">> & {
		status?: ApplicationState;
		mainSponsor?: boolean;
	} = {},
): CompanyStats {
	const { status = "none", mainSponsor = false, ...rest } = overrides;
	return {
		company: {
			companyId: name,
			name,
			mainSponsor,
			status,
			sales: [],
			feedback: [],
		},
		companyEvents: [],
		events: 2,
		demand: 0.5,
		attendance: 0.9,
		revenueOre: 0,
		listings: 0,
		archivedListings: 0,
		ratings: [0, 0, 0, 0, 0],
		yes: 0,
		answers: 0,
		lastEvent: parseTimestamp("2026-10-01"),
		semesters: 1,
		...rest,
	};
}

describe("outbound targets", () => {
	it("ranks companies without an application by how many signals point at them, lapsed ones included", () => {
		const targets = collectOutboundTargets(
			[
				buildCompanyStats("Lapsed", {
					demand: 1.2,
					lastEvent: parseTimestamp("2025-10-01"),
					yes: 6,
					answers: 10,
				}),
				buildCompanyStats("Wanted", { demand: 0.85 }),
				buildCompanyStats("Listings", { events: 0, demand: null, listings: 3, lastEvent: null }),
				buildCompanyStats("Archive only", {
					events: 0,
					demand: null,
					listings: 3,
					archivedListings: 3,
					lastEvent: null,
				}),
				buildCompanyStats("Quiet", { demand: 0.4, lastEvent: parseTimestamp("2025-10-01") }),
			],
			semesters,
		);
		expect(targets.map((target) => [target.stats.company.name, target.reasons])).toEqual([
			["Lapsed", ["Fullt med venteliste", "60 % vil jobbe der", "Ikke hatt arrangement siden H25"]],
			["Wanted", ["Høy etterspørsel"]],
			["Quiet", ["Ikke hatt arrangement siden H25"]],
			["Listings", ["Kjøper annonser, aldri hatt arrangement"]],
		]);
	});

	it("leaves out companies without an event in the last six semesters, unless they buy listings", () => {
		const targets = collectOutboundTargets(
			[
				buildCompanyStats("Recent", { demand: null, lastEvent: parseTimestamp("2024-03-01") }),
				buildCompanyStats("Archived", { demand: null, lastEvent: parseTimestamp("2023-10-01") }),
				buildCompanyStats("Customer", {
					demand: null,
					lastEvent: parseTimestamp("2016-10-01"),
					listings: 1,
				}),
				buildCompanyStats("Archive customer", {
					demand: null,
					lastEvent: parseTimestamp("2016-10-01"),
					listings: 4,
					archivedListings: 4,
				}),
			],
			semesters,
		);
		expect(targets.map(({ stats }) => stats.company.name)).toEqual(["Recent", "Customer"]);
	});

	it("leaves out companies that applied, confirmed, declined or are the main sponsor", () => {
		const targets = collectOutboundTargets(
			[
				buildCompanyStats("Applied", { demand: 1.3, status: "applied" }),
				buildCompanyStats("Confirmed", { demand: 1.3, status: "confirmed" }),
				buildCompanyStats("Declined", { demand: 1.3, status: "declined" }),
				buildCompanyStats("Sponsor", { demand: 1.3, mainSponsor: true }),
			],
			semesters,
		);
		expect(targets).toEqual([]);
	});
});
