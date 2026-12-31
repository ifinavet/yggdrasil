import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CompanyOffers, FirstProductReturns, TopCompanies } from "./company-purchases";
import { buildTrendColumns, InsightContext, type InsightContextValue } from "./insight-context";

vi.mock("next/navigation", () => ({}));

const semesters = [
	{ semester: "høst", year: 2025 },
	{ semester: "vår", year: 2026 },
] as const;
const columns = buildTrendColumns(semesters, false);

function render(children: React.ReactNode, scope: InsightContextValue["scope"] = "all") {
	const now = Date.UTC(2026, 6, 10);
	const params = { get: () => null, update: vi.fn(), buildHref: () => "/insight" };
	return renderToStaticMarkup(
		<InsightContext.Provider
			value={{
				now,
				minute: now,
				semesters,
				open: semesters[1],
				isRunning: false,
				scope,
				season: "all",
				params,
			}}
		>
			{children}
		</InsightContext.Provider>,
	);
}

type Offers = ComponentProps<typeof CompanyOffers>["plan"][number]["offers"];
const NO_OFFERS: Offers = {
	accepted: 0,
	newDate: 0,
	declined: 0,
	pending: 0,
	medianAnswerMs: null,
};
const buildPlanRows = (offers: Partial<Offers>) => [
	{ code: "V26", applications: 5, dates: 5, offers: { ...NO_OFFERS, ...offers } },
];

type Company = ComponentProps<typeof TopCompanies>["companies"][number];
const createCompany = (overrides: Partial<Company>): Company => ({
	companyId: "company" as Company["companyId"],
	name: "Solvik AS",
	mainSponsor: false,
	status: "none",
	reach: [],
	sales: [],
	feedback: [],
	firstPurchase: null,
	...overrides,
});

describe("company purchases", () => {
	it("hides the offer panels until an offer has been sent", () => {
		expect(render(<CompanyOffers plan={buildPlanRows({})} columns={columns} />)).toBe("");
	});

	it("shows the answers and how long half of the companies took", () => {
		const html = render(
			<CompanyOffers
				plan={buildPlanRows({ accepted: 3, declined: 1, medianAnswerMs: 4 * 24 * 60 * 60 * 1000 })}
				columns={columns}
			/>,
		);
		expect(html).toContain("Hva svarer bedriftene på tilbud?");
		expect(html).toContain("Hvor lenge venter vi på svar fra bedriftene?");
		expect(html).toContain("4 dager");
	});

	it("shows how many companies came back per first purchase in the chosen semester", () => {
		const createFirstPurchase = (code: string, returned: boolean) =>
			createCompany({ firstPurchase: { code, product: "Stillingsannonse", returned } });
		const companies = [
			createFirstPurchase("H25", true),
			createFirstPurchase("H25", false),
			createFirstPurchase("V26", true),
		];
		expect(render(<FirstProductReturns companies={companies} />)).toContain("2 av 3");
		expect(render(<FirstProductReturns companies={companies} />, semesters[0])).toContain("1 av 2");
	});

	it("shows the share from the five largest companies, and nothing without revenue", () => {
		const paying = [1, 1, 1, 1, 1, 5].map((ore) =>
			createCompany({ sales: [{ code: "V26", ore, listings: 0 }] }),
		);
		expect(render(<TopCompanies companies={paying} columns={columns} />)).toContain("90 %");
		expect(render(<TopCompanies companies={[createCompany({})]} columns={columns} />)).toBe("");
	});
});
