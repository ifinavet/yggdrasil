import { listInsightSemesters } from "@workspace/shared/insight";
import { getLatestSemester, isSemesterRunning } from "@workspace/shared/time";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { INSIGHT_NEUTRAL_COLOR, PRODUCT_COLORS } from "@/components/common/chart-colors";
import { InsightContext, type InsightContextValue } from "./insight-context";
import { buildRevenueTrend, RevenueTab } from "./revenue-tab";

vi.mock("next/navigation", () => ({}));

type RevenueData = ComponentProps<typeof RevenueTab>["data"];

const createBudget = (overrides: Partial<RevenueData["budget"]>): RevenueData["budget"] => ({
	target: { semester: "vår", year: 2027 },
	applicationDeadline: undefined,
	applications: 0,
	waiting: 0,
	undecidedCompanies: 0,
	bookedOre: 0,
	confirmedEvents: 0,
	confirmedListings: 0,
	confirmedOre: 0,
	offers: 0,
	offerLowOre: 0,
	offerHighOre: 0,
	competingDates: [],
	...overrides,
});

function render(
	now: number,
	next: Partial<RevenueData["budget"]>,
	archivedRows: RevenueData["rows"] = [],
	archivedListings: RevenueData["archivedListings"] = [
		{ code: "H22", listingType: "Fulltid", quantity: 1 },
		{ code: "H22", listingType: "Annet", quantity: 1 },
	],
) {
	const context: InsightContextValue = {
		now,
		minute: now,
		semesters: listInsightSemesters(now),
		open: getLatestSemester(now),
		isRunning: isSemesterRunning(now),
		scope: "all",
		season: "all",
		params: { get: () => null, update: vi.fn(), buildHref: () => "/insight" },
	};
	const data: RevenueData = {
		rows: [
			...archivedRows,
			{
				soldAt: Date.UTC(2026, 9, 6),
				code: "H26",
				product: "Bedriftspresentasjon",
				ore: 3_000_000,
				quantity: 1,
				kind: "event",
				listingType: null,
				isArchived: false,
			},
			...["Sommerjobb", "Fulltid", "Fulltid"].map((listingType) => ({
				soldAt: Date.UTC(2026, 9, 6),
				code: "H26",
				product: "Stillingsannonse",
				ore: 200_000,
				quantity: 1,
				kind: "listing" as const,
				listingType,
				isArchived: false,
			})),
		],
		archivedListings,
		budget: createBudget(next),
		openBudget: createBudget({ target: { semester: "høst", year: 2026 } }),
		declines: { semesters: [], complete: true },
		invoiced: { code: "H26", sentOre: 0, sent: 0, pendingOre: 0, pending: 0 },
		productNames: ["Annonsepakke", "Bedriftspresentasjon", "Stillingsannonse"],
	};
	return renderToStaticMarkup(
		<InsightContext.Provider value={context}>
			<RevenueTab data={data} />
		</InsightContext.Provider>,
	);
}

const AFTER_AUTUMN = Date.UTC(2026, 11, 26, 12);

describe("RevenueTab", () => {
	it("says so far only while the semester runs", () => {
		expect(render(Date.UTC(2026, 11, 10, 12), {})).toContain("H26 hittil");
		expect(render(AFTER_AUTUMN, {})).not.toContain("hittil");
	});

	it("adds the next semester once a company has applied", () => {
		expect(render(AFTER_AUTUMN, {})).not.toContain("V27");
		expect(render(AFTER_AUTUMN, { applications: 1, waiting: 1 })).toContain(">V27</text>");
	});

	it("splits sold listings by type and revenue by product", () => {
		const html = render(AFTER_AUTUMN, {});
		expect(html).toMatch(/Fulltid<\/div>.*?>3<\/div>/);
		expect(html).toMatch(/Annet<\/div>.*?>1<\/div>/);
		expect(html).toMatch(/Sommerjobb<\/div>.*?>1<\/div>/);
		expect(html).toMatch(/Bedriftspresentasjon<\/div>.*?>30\s000\skr<\/div>/);
		expect(html).toMatch(/Stillingsannonse<\/div>.*?>6\s000\skr<\/div>/);
	});

	it("keeps a product's color when another product is unsold", () => {
		const html = render(AFTER_AUTUMN, {});
		const chart = html.slice(0, html.indexOf("Inntekt per produkt"));
		expect(chart).not.toContain("Annonsepakke");
		expect(chart).toContain(`fill="${PRODUCT_COLORS[1]}"`);
		expect(chart).toContain(`fill="${PRODUCT_COLORS[2]}"`);
	});

	it("shows kroner on every chart amount", () => {
		const labels = [...render(AFTER_AUTUMN, {}).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(
			([, label]) => (label ?? "").replace(/\s/g, " "),
		);
		expect(labels).toContain("36 000 kr");
		expect(labels).toContain("0 kr");
		expect(labels.filter((label) => /\d 000$/.test(label))).toEqual([]);
	});

	it("shows confirmed revenue and unanswered offers for the next semester", () => {
		const html = render(AFTER_AUTUMN, {
			applications: 2,
			confirmedEvents: 1,
			bookedOre: 4_500_000,
			confirmedOre: 4_500_000,
			offers: 1,
			offerLowOre: 2_500_000,
			offerHighOre: 2_500_000,
		});
		const column = html.slice(0, html.indexOf('aria-label="Våren 2027"')).split("<g>").at(-1) ?? "";
		const heights = [...column.matchAll(/<rect[^>]*height="([\d.]+)"[^>]*>/g)]
			.filter(([rect]) => rect.includes(`="${INSIGHT_NEUTRAL_COLOR}"`))
			.map(([rect, height]) => ({ height: Number(height), dashed: rect.includes("dasharray") }));
		expect(heights.map((bar) => bar.dashed)).toEqual([false, true]);
		expect(heights[0]?.height).toBeGreaterThan(heights[1]?.height ?? 0);
		expect(html).not.toMatch(/>45\s000\skr<\/text>/);
		expect(html).toContain("Bekreftet, ikke holdt ennå");
		expect(html).toContain("Tilbud uten svar");
	});

	it.each([
		{ name: "no imported data", hasPrices: false, hasListings: false, notes: [0, 0] },
		{ name: "imported listings", hasPrices: false, hasListings: true, notes: [1, 0] },
		{ name: "imported event prices", hasPrices: true, hasListings: false, notes: [0, 1] },
		{ name: "both", hasPrices: true, hasListings: true, notes: [1, 1] },
	])("explains $name once", ({ hasPrices, hasListings, notes }) => {
		const archivedRow = {
			soldAt: Date.UTC(2016, 8, 15),
			code: "H16",
			product: "Bedriftspresentasjon",
			ore: 1_700_000,
			quantity: 1,
			kind: "event" as const,
			listingType: null,
			isArchived: true,
		};
		const html = render(
			AFTER_AUTUMN,
			{},
			hasPrices ? [archivedRow] : [],
			hasListings ? undefined : [],
		);
		expect(
			[
				"Eldre annonser er importert fra Google Drive. Kildene var tvetydige, så prisene mangler og statistikken blir litt feil.",
				"Inntektene fra eldre arrangementer er for det meste regnet av listeprisen den gangen, ikke av fakturaene.",
			].map((text) => html.split(text).length - 1),
		).toEqual(notes);
	});

	it.each([
		["archived", true, "Fra arkivet, for det meste listepriser"],
		["registered", false, null],
	])("states the basis of %s revenue", (_, isArchived, basis) => {
		const row = {
			soldAt: Date.UTC(2016, 8, 15),
			code: "H16",
			product: "Bedriftspresentasjon",
			ore: 1_700_000,
			quantity: 1,
			kind: "event" as const,
			listingType: null,
			isArchived,
		};
		const column = { code: "H16", name: "Høsten 2016", season: "høst" as const, open: false };
		expect(buildRevenueTrend([row], [column], null, [], []).trend.basisLabels).toEqual([basis]);
	});
});
