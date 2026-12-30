import { ASSISTANT_TITLE } from "@workspace/shared/constants";
import type { GatedFeature } from "@workspace/shared/feature-flags";
import { describe, expect, it } from "vitest";
import { listVisibleSections, type SidebarSection, sidebarNavigation } from "./sidebar-navigation";

function createFlags(overrides: Partial<Record<GatedFeature, boolean>> = {}) {
	return {
		assistant: false,
		food: false,
		...overrides,
	};
}

function listSectionTitles(sections: SidebarSection[]) {
	return sections.map((section) => [section.title, section.items.map((item) => item.title)]);
}

describe("listVisibleSections", () => {
	it("groups every admin page under a named subsection when all features are on", () => {
		const sections = listVisibleSections("admin", createFlags({ food: true }));

		expect(listSectionTitles(sections)).toEqual([
			["Personer", ["Opptak", "Studenter"]],
			["Bedrifter og økonomi", ["Bedrifter", "Produkter", "Fakturaer"]],
			["Planlegging", ["Semesterplan", "Møter", "Mat", "Skjemaer"]],
		]);
	});

	it("hides gated items while keeping the rest of their subsection", () => {
		const sections = listVisibleSections("admin", createFlags());

		expect(listSectionTitles(sections)).toEqual([
			["Personer", ["Opptak", "Studenter"]],
			["Bedrifter og økonomi", ["Bedrifter", "Produkter", "Fakturaer"]],
			["Planlegging", ["Semesterplan", "Møter", "Skjemaer"]],
		]);
	});

	it("shows Mat only when the food flag is on", () => {
		const listItemTitles = (food: boolean) =>
			listVisibleSections("admin", createFlags({ food })).flatMap((section) =>
				section.items.map((item) => item.title),
			);

		expect(listItemTitles(false)).not.toContain("Mat");
		expect(listItemTitles(true)).toContain("Mat");
	});

	it("shows the assistant only when the assistant flag is on", () => {
		const listItemTitles = (assistant: boolean) =>
			listVisibleSections("main", createFlags({ assistant })).flatMap((section) =>
				section.items.map((item) => item.title),
			);

		expect(listItemTitles(false)).not.toContain(ASSISTANT_TITLE);
		expect(listItemTitles(true)).toContain(ASSISTANT_TITLE);
	});

	it("shows Innsikt and Organisasjon to everyone", () => {
		const titles = listVisibleSections("main", createFlags()).flatMap((section) =>
			section.items.map((item) => item.title),
		);

		expect(titles).toEqual(expect.arrayContaining(["Innsikt", "Organisasjon"]));
	});
});

describe("sidebarNavigation", () => {
	const groups: SidebarSection[][] = Object.values(sidebarNavigation);

	it("links each path from exactly one place", () => {
		const paths = groups.flat().flatMap((section) => section.items.map((item) => item.path));

		expect(new Set(paths).size).toBe(paths.length);
	});

	it("gives sibling subsections distinct titles", () => {
		for (const sections of groups) {
			const sectionTitles = sections.map((section) => section.title);

			expect(new Set(sectionTitles).size).toBe(sectionTitles.length);
		}
	});
});
