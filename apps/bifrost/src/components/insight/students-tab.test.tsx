import type { ReachGroup, SemesterScope } from "@workspace/shared/insight";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { InsightContext, type InsightContextValue } from "./insight-context";
import { StudentsTab } from "./students-tab";

vi.mock("next/navigation", () => ({}));

const semesters = [
	{ semester: "vår", year: 2026 },
	{ semester: "høst", year: 2026 },
] as const;

function group(program: string, attended: number, population: number): ReachGroup {
	return {
		cohort: "Bachelor 1. år",
		program,
		registered: attended + 2,
		population,
		withPrikk: 0,
		attended,
		missed: 2,
	};
}

const data: ComponentProps<typeof StudentsTab>["data"] = {
	participation: [],
	lastYear: null,
	prikker: { semesters: [], earlier: null },
	satisfactionByProduct: [],
	reach: [
		group("Data science", 20, 40),
		group("Informatikk: språkteknologi", 6, 60),
		group("Digitalisering i helsesektoren", 0, 9),
	],
	feedback: [],
	feedbackLastYear: null,
};

function render(scope: SemesterScope, kull: string | null = null) {
	const context: InsightContextValue = {
		now: Date.UTC(2026, 10, 10),
		minute: Date.UTC(2026, 10, 10),
		semesters,
		open: semesters[1],
		running: true,
		scope,
		season: "all",
		params: {
			get: (key) => (key === "kull" ? kull : null),
			update: vi.fn(),
			hrefWith: () => "/insight",
		},
	};
	return renderToStaticMarkup(
		<InsightContext.Provider value={context}>
			<StudentsTab data={data} />
		</InsightContext.Provider>,
	);
}

describe("StudentsTab", () => {
	it.each<SemesterScope>(["all", semesters[0], semesters[1]])(
		"always shows which programs are reached this semester, for scope %o",
		(scope) => {
			const html = render(scope);
			expect(html).toContain("Hvilke studieprogram har vi nådd høsten 2026?");
			expect(html).toContain("6 av 60");
		},
	);

	it.each(["Bachelor 1. år", "Et kull som ikke finnes lenger"])(
		"keeps the programs and the cohort filter when the chosen cohort is %s",
		(kull) => {
			const html = render("all", kull);
			expect(html).toContain("6 av 60");
			expect(html).toContain('aria-label="Kull"');
		},
	);

	it("lists the least reached program first and small programs last", () => {
		const html = render("all");
		const position = (label: string) => html.indexOf(`<div>${label}</div>`);
		expect(position("Språkteknologi")).toBeGreaterThan(-1);
		expect(position("Språkteknologi")).toBeLessThan(position("Data science"));
		expect(position("Data science")).toBeLessThan(position("Digitalisering i helsesektoren"));
	});
});
