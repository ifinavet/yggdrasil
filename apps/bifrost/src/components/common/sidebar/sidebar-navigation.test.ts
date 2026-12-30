import { ASSISTANT_TITLE } from "@workspace/shared/constants";
import type { GatedFeature } from "@workspace/shared/feature-flags";
import { describe, expect, it } from "vitest";
import {
	listVisibleItems,
	type SidebarGroupKey,
	type SidebarItem,
	sidebarNavigation,
} from "./sidebar-navigation";

function listTitles(
	group: SidebarGroupKey,
	overrides: Partial<Record<GatedFeature, boolean>> = {},
) {
	return listVisibleItems(group, { assistant: false, food: false, ...overrides }).map(
		(item) => item.title,
	);
}

describe("listVisibleItems", () => {
	it("lists every admin page when all features are on", () => {
		expect(listTitles("admin", { food: true })).toEqual([
			"Studenter",
			"Bedrifter",
			"Økonomi",
			"Semesterplan",
			"Styremøter",
			"Mat",
		]);
	});

	it("shows Mat only when the food flag is on", () => {
		expect(listTitles("admin")).toEqual([
			"Studenter",
			"Bedrifter",
			"Økonomi",
			"Semesterplan",
			"Styremøter",
		]);
	});

	it("shows the assistant only when the assistant flag is on", () => {
		expect(listTitles("main")).not.toContain(ASSISTANT_TITLE);
		expect(listTitles("main", { assistant: true })).toContain(ASSISTANT_TITLE);
	});

	it("shows Innsikt and Organisasjon to everyone", () => {
		expect(listTitles("main")).toEqual(expect.arrayContaining(["Innsikt", "Organisasjon"]));
	});
});

describe("sidebarNavigation", () => {
	it("links each path from exactly one place", () => {
		const items: SidebarItem[] = Object.values(sidebarNavigation).flat();
		const paths = items.map((item) => item.path);

		expect(new Set(paths).size).toBe(paths.length);
	});
});
