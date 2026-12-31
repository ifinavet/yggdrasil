import type { SemesterDeclines, SemesterScope } from "@workspace/shared/insight";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildDeclineBreakdown } from "./decline-reasons";

const spring: SemesterDeclines = {
	code: "V27",
	reasons: { date: 1, price: 2, no_capacity: 0, other: 0 },
	withoutReason: 1,
	beforeReasons: 0,
};
const autumn: SemesterDeclines = {
	code: "H26",
	reasons: { date: 0, price: 0, no_capacity: 0, other: 0 },
	withoutReason: 3,
	beforeReasons: 3,
};

function render(scope: SemesterScope, complete = true) {
	const { title, body, table } = buildDeclineBreakdown(
		{ semesters: [autumn, spring], complete: complete },
		scope,
	);
	return {
		title,
		body: renderToStaticMarkup(body),
		table: renderToStaticMarkup(table),
		dots: renderToStaticMarkup(body).split("size-3 rounded-full").length - 1,
	};
}

describe("declineBreakdown", () => {
	it("draws one dot per company in the chosen semester and keeps missing reasons apart", () => {
		const { title, body, dots } = render({ semester: "vår", year: 2027 });
		expect(title).toContain("våren 2027");
		expect(dots).toBe(4);
		expect(body).toContain("Prisen er for høy");
		expect(body).toContain("Ingen grunn registrert");
		expect(body).not.toContain("19.12.2026");
	});

	it("shows no reason rows for a semester where none were recorded", () => {
		const { body, table } = render({ semester: "høst", year: 2026 });
		for (const html of [body, table]) {
			expect(html).toContain("Ingen grunn registrert");
			expect(html).not.toContain("Prisen er for høy");
		}
		expect(body).toContain("19.12.2026");
	});

	it("adds every semester together and lists each in the table", () => {
		const { body, table, dots } = render("all");
		expect(dots).toBe(7);
		expect(body).toContain("19.12.2026");
		expect(table).toContain("Våren 2027");
		expect(table).toContain("Høsten 2026");
	});

	it("says that nothing is recorded for an empty semester", () => {
		const { body, table, dots } = render({ semester: "høst", year: 2025 });
		expect(dots).toBe(0);
		expect(body).toContain("Vi har ikke registrert at noen takket nei.");
		expect(table).toBe("");
	});

	it.each(["all", { semester: "høst", year: 2025 }] as const)(
		"warns that older declines may be missing only when the history is incomplete",
		(scope) => {
			const warning = "eldre semestre kan mangle noen";
			expect(render(scope, false).body).toContain(warning);
			expect(render(scope).body).not.toContain(warning);
		},
	);
});
