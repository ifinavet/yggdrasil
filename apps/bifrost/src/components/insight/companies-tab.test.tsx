import {
	type CompanySales,
	type InsightEvent,
	listInsightSemesters,
} from "@workspace/shared/insight";
import { getLatestSemester, isSemesterRunning } from "@workspace/shared/time";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CompaniesTab } from "./companies-tab";
import { InsightContext } from "./insight-context";

vi.mock("next/navigation", () => ({}));

type CompaniesData = ComponentProps<typeof CompaniesTab>["data"];

const NOW = Date.UTC(2026, 9, 26, 12);

const createEvent = (overrides: Partial<InsightEvent>): InsightEvent => ({
	id: "event",
	start: Date.UTC(2016, 8, 15),
	limit: 0,
	registered: 0,
	waitlist: 0,
	pending: 0,
	showedUp: 0,
	fullyRecorded: false,
	turnoutKnown: false,
	isArchived: true,
	product: null,
	companyId: "company",
	companyName: "Solvik AS",
	companyFirstStart: Date.UTC(2016, 8, 15),
	food: null,
	lead: [],
	gotSeat: [],
	reminder: null,
	late: 0,
	noShows: 0,
	lateUnregistrations: 0,
	filledAt: null,
	opensAt: 0,
	offers: [],
	...overrides,
});

function render(sales: CompanySales, event: InsightEvent) {
	const data: CompaniesData = {
		plan: [],
		target: { semester: "vår", year: 2027 },
		programs: [],
		companies: [
			{
				companyId: "company" as CompaniesData["companies"][number]["companyId"],
				name: "Solvik AS",
				mainSponsor: false,
				status: "none",
				reach: [],
				sales: [sales],
				firstPurchase: null,
				feedback: [],
			},
		],
	};
	return renderToStaticMarkup(
		<InsightContext.Provider
			value={{
				now: NOW,
				minute: NOW,
				semesters: listInsightSemesters(NOW),
				open: getLatestSemester(NOW),
				isRunning: isSemesterRunning(NOW),
				scope: "all",
				season: "all",
				params: { get: () => null, update: vi.fn(), buildHref: () => "/insight" },
			}}
		>
			<CompaniesTab events={[event]} data={data} />
		</InsightContext.Provider>,
	);
}

describe("CompaniesTab", () => {
	it.each([
		{ name: "own listings", archivedListings: undefined, product: null, notes: [0, 0] },
		{ name: "imported listings", archivedListings: 2, product: null, notes: [1, 0] },
		{
			name: "imported event prices",
			archivedListings: undefined,
			product: "Bedriftspresentasjon",
			notes: [0, 1],
		},
		{
			name: "imported listings and event prices",
			archivedListings: 2,
			product: "Bedriftspresentasjon",
			notes: [1, 1],
		},
	])("explains $name once", ({ archivedListings, product, notes }) => {
		const html = render(
			{ code: "H16", ore: 1_700_000, listings: 2, archivedListings },
			createEvent({ product }),
		);
		expect(
			["Eldre annonser er importert fra Google Drive", "regnet av listeprisen den gangen"].map(
				(text) => html.split(text).length - 1,
			),
		).toEqual(notes);
	});
});
