import type { InsightEvent, SemesterScope } from "@workspace/shared/insight";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DemandTab } from "./demand-tab";
import { FilterSelect } from "./filter-select";
import { InsightContext, type InsightContextValue } from "./insight-context";

vi.mock("next/navigation", () => ({}));
vi.mock("./filter-select", { spy: true });

const semesters = [
	{ semester: "høst", year: 2025 },
	{ semester: "vår", year: 2026 },
] as const;

const event: InsightEvent = {
	id: "event",
	start: Date.UTC(2025, 9, 14, 15),
	limit: 40,
	registered: 38,
	waitlist: 9,
	pending: 0,
	showedUp: 30,
	fullyRecorded: true,
	product: "Bedriftspresentasjon",
	companyId: "company",
	companyName: "Solvik AS",
	companyFirstStart: Date.UTC(2025, 9, 14, 15),
	food: null,
	lead: [],
	gotSeat: [],
	reminder: null,
	late: 0,
	noShows: 0,
	lateUnregistrations: 0,
	filledAt: null,
	opensAt: Date.UTC(2025, 9, 1, 10),
	offers: [],
};

function render(
	scope: SemesterScope,
	{
		events = [event],
		search = {},
	}: { events?: InsightEvent[]; search?: Record<string, string | null> } = {},
) {
	const context: InsightContextValue = {
		now: Date.UTC(2026, 1, 10),
		minute: Date.UTC(2026, 1, 10),
		semesters,
		open: semesters[1],
		running: true,
		scope,
		season: "all",
		params: {
			get: (key) => search[key] ?? null,
			update: (changes) => Object.assign(search, changes),
			buildHref: () => "/insight",
		},
	};
	return renderToStaticMarkup(
		<InsightContext.Provider value={context}>
			<DemandTab events={events} />
		</InsightContext.Provider>,
	);
}

const SELECTED_COLUMN = /class="fill-foreground text-xs font-medium">([VH]\d{2})/g;
const listSelectedColumns = (html: string) =>
	[...html.matchAll(SELECTED_COLUMN)].map(([, code]) => code);

describe("DemandTab", () => {
	it("highlights the chosen semester in every trend, and none for all semesters", () => {
		expect(new Set(listSelectedColumns(render(semesters[0])))).toEqual(new Set(["H25"]));
		expect(listSelectedColumns(render("all"))).toEqual([]);
	});

	it("counts the demand axis in people per 10 seats", () => {
		const html = render("all");
		for (const tick of ["9", "11", "13"]) expect(html).toContain(`>${tick}</text>`);
		expect(html).toContain("12 per 10 plasser");
	});

	it("splits demand by weekday, and the time until full when chosen", () => {
		const opensAt = Date.UTC(2026, 9, 1, 10);
		const filled = {
			...event,
			start: Date.UTC(2026, 9, 14, 15),
			opensAt,
			filledAt: opensAt + 5 * 60 * 60 * 1000,
		};
		const countWednesdays = (html: string) => html.split(">Onsdag</div>").length - 1;
		expect(countWednesdays(render("all", { events: [filled] }))).toBe(1);
		const weekdayHtml = render("all", { events: [filled], search: { fillBy: "ukedag" } });
		expect(countWednesdays(weekdayHtml)).toBe(2);
		expect(weekdayHtml).toContain("5 timer");
	});

	it.each([
		["Fordel ledige plasser og venteliste", "uke"],
		["Fordel tiden til det blir fullt", "ukedag"],
	])("keeps the choice in the filter %s", (label, value) => {
		const search = {};
		const findFilter = () =>
			vi
				.mocked(FilterSelect)
				.mock.calls.map(([props]) => props)
				.findLast((props) => props.label === label);
		render("all", { search });
		expect(findFilter()?.value).toBe("produkt");
		findFilter()?.onChange(value);
		render("all", { search });
		expect(findFilter()?.value).toBe(value);
	});
});
