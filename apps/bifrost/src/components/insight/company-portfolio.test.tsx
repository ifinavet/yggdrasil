import type { InsightEvent } from "@workspace/shared/insight";
import { describe, expect, it, vi } from "vitest";
import { appendListingCount } from "./company-portfolio";

vi.mock("next/navigation", () => ({}));

const archived = { isArchived: true } as InsightEvent;
const current = { isArchived: false } as InsightEvent;

describe("appendListingCount", () => {
	it.each([
		["only archived events", [archived], 0, "17 000 kr"],
		["archived events and a listing", [archived], 2, "17 000 kr, 2 annonser"],
		["archived and current events", [archived, current], 0, "17 000 kr, 0 annonser"],
		["no events", [], 0, "17 000 kr, 0 annonser"],
	])("%s", (_, events, listings, expected) => {
		expect(appendListingCount("17 000 kr", { own: events, listings })).toBe(expected);
	});
});
