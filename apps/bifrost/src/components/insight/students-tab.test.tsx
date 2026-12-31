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
	admissions: [],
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

function render(scope: SemesterScope, kull: string | null = null, shown = data) {
	const context: InsightContextValue = {
		now: Date.UTC(2026, 10, 10),
		minute: Date.UTC(2026, 10, 10),
		semesters,
		open: semesters[1],
		isRunning: true,
		scope,
		season: "all",
		params: {
			get: (key) => (key === "kull" ? kull : null),
			update: vi.fn(),
			buildHref: () => "/insight",
		},
	};
	return renderToStaticMarkup(
		<InsightContext.Provider value={context}>
			<StudentsTab data={shown} />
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
		const findLabelPosition = (label: string) => html.indexOf(`<div>${label}</div>`);
		expect(findLabelPosition("Språkteknologi")).toBeGreaterThan(-1);
		expect(findLabelPosition("Språkteknologi")).toBeLessThan(findLabelPosition("Data science"));
		expect(findLabelPosition("Data science")).toBeLessThan(
			findLabelPosition("Digitalisering i helsesektoren"),
		);
	});

	it("leaves out applications to Navet until an admission period has closed", () => {
		expect(render("all")).not.toContain("søker seg til Navet?");
	});

	it("adds up applications to Navet and follows the chosen semester", () => {
		const period = {
			applications: 20,
			accepted: 5,
			cohorts: [
				{ label: "Bachelor 1. år", count: 15 },
				{ label: "Andre", count: 5 },
			],
			programs: [{ label: "Informatikk: språkteknologi", count: 20 }],
			groups: [{ label: "Web", count: 20 }],
		};
		const admissions = [
			{ ...period, code: "H26" },
			{ ...period, code: "H26", cohorts: [{ label: "Master 1. år", count: 20 }] },
			{ ...period, code: "V26", groups: [{ label: "Bedrift", count: 20 }] },
		];
		const all = render("all", null, { ...data, admissions });
		expect(all).toContain("Hvor mange søker seg til Navet?");
		expect(all).toContain("Hvilke kull søker seg til Navet?");
		const programs = all.slice(all.indexOf("Hvilke studieprogram søker seg til Navet?"));
		expect(programs).toContain(">Språkteknologi</div>");
		expect(all).toContain(">Bedrift</div>");
		const autumn = render(semesters[1], null, { ...data, admissions });
		const cohorts = autumn.slice(autumn.indexOf("Hvilke kull søker seg til Navet?"));
		expect(cohorts).toMatch(
			/Master 1\. år<.*?>50\s%<.*Bachelor 1\. år<.*?>38\s%<.*Andre<.*?>13\s%</,
		);
		expect(autumn).not.toContain(">Bedrift</div>");
	});
});
