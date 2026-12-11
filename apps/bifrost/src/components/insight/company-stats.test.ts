import { describe, expect, it } from "vitest";
import { type CompanyStats, collectOutboundTargets } from "./company-stats";

const at = Date.parse;
const codeOf = (timestamp: number) => (timestamp < at("2026-01-01") ? "H25" : "H26");

function entry(
	name: string,
	overrides: Partial<Omit<CompanyStats, "company">> & {
		status?: CompanyStats["company"]["status"];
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
			reach: [],
			sales: [],
			feedback: [],
		} as unknown as CompanyStats["company"],
		own: [],
		events: 2,
		demand: 0.5,
		attendance: 0.9,
		revenueOre: 0,
		listings: 0,
		ratings: [0, 0, 0, 0, 0],
		yes: 0,
		answers: 0,
		lastEvent: at("2026-10-01"),
		semesters: 1,
		...rest,
	};
}

describe("outbound targets", () => {
	it("ranks companies without an application by how many signals point at them, lapsed ones included", () => {
		const targets = collectOutboundTargets(
			[
				entry("Lapsed", { demand: 1.2, lastEvent: at("2025-10-01"), yes: 6, answers: 10 }),
				entry("Wanted", { demand: 0.85 }),
				entry("Listings", { events: 0, demand: null, listings: 3, lastEvent: null }),
				entry("Quiet", { demand: 0.4, lastEvent: at("2025-10-01") }),
			],
			new Set(["H26"]),
			codeOf,
		);
		expect(targets.map((target) => [target.stats.company.name, target.reasons])).toEqual([
			["Lapsed", ["Fullt med venteliste", "60 % vil jobbe der", "Ikke hatt arrangement siden H25"]],
			["Wanted", ["Høy etterspørsel"]],
			["Quiet", ["Ikke hatt arrangement siden H25"]],
			["Listings", ["Kjøper annonser, aldri hatt arrangement"]],
		]);
	});

	it("leaves out companies that applied, confirmed, declined or are the main sponsor", () => {
		const targets = collectOutboundTargets(
			[
				entry("Applied", { demand: 1.3, status: "applied" }),
				entry("Confirmed", { demand: 1.3, status: "confirmed" }),
				entry("Declined", { demand: 1.3, status: "declined" }),
				entry("Sponsor", { demand: 1.3, mainSponsor: true }),
			],
			new Set(["H26"]),
			codeOf,
		);
		expect(targets).toEqual([]);
	});
});
