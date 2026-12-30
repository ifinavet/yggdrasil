import { describe, expect, it } from "vitest";
import {
	buildProductChangeEntries,
	formatAuthor,
	formatAuthorInitials,
	formatChangeTime,
	formatChangeValue,
} from "./product-history-format";

const normalizeSpaces = (text: string) => text.replace(/\s/g, " ");

describe("product history format", () => {
	it("formats stored JSON values for display", () => {
		expect(normalizeSpaces(formatChangeValue("unitPriceOre", "3000000"))).toBe("30 000 kr");
		expect(formatChangeValue("vatRate", "25")).toBe("25 %");
		expect(formatChangeValue("sortOrder", "0")).toBe("1");
		expect(formatChangeValue("category", '"job_listing"')).toBe("Stillingsannonse");
		expect(formatChangeValue("active", "false")).toBe("Arkivert");
		expect(formatChangeValue("name", '"Kurs"')).toBe("Kurs");
		expect(
			normalizeSpaces(formatChangeValue("volumeTiers", '[{"quantity":1,"totalPriceOre":300000}]')),
		).toBe("3 000 kr for 1");
	});

	it("shows missing and empty values as tom", () => {
		expect(formatChangeValue("maxStudents", undefined)).toBe("tom");
		expect(formatChangeValue("shortDescription", '""')).toBe("tom");
	});

	it("describes each updated field with a before and after value", () => {
		const entries = buildProductChangeEntries("updated", [
			{ field: "unitPriceOre", before: "2800000", after: "3000000" },
			{ field: "maxStudents", before: "35", after: "40" },
		]);
		expect(entries.map((entry) => entry.description)).toEqual([
			"endret pris",
			"endret maks studenter",
		]);
		expect(entries[0]?.diff && normalizeSpaces(entries[0].diff.after)).toBe("30 000 kr");
		expect(entries[1]?.diff).toEqual({ before: "35", after: "40" });
	});

	it("leaves out the diff for descriptions", () => {
		const [entry] = buildProductChangeEntries("updated", [
			{ field: "longDescription", before: '"Gammel"', after: '"Ny"' },
		]);
		expect(entry).toEqual({ key: "longDescription", description: "endret lang beskrivelse" });
	});

	it("shows only the new value when a field was empty before", () => {
		const [entry] = buildProductChangeEntries("updated", [
			{ field: "startupPriceOre", after: "50000" },
		]);
		expect(entry?.description).toBe("endret pris for oppstartsbedrifter");
		expect(entry?.diff?.before).toBeUndefined();
		expect(entry?.diff && normalizeSpaces(entry.diff.after)).toBe("500 kr");
	});

	it("falls back to the raw field name for unknown fields", () => {
		const [entry] = buildProductChangeEntries("updated", [{ field: "fikenId", after: '"1"' }]);
		expect(entry?.description).toBe("endret fikenId");
	});

	it("describes status changes with a verb and no diff", () => {
		const changes = [{ field: "active", before: "true", after: "false" }];
		expect(buildProductChangeEntries("created", [])).toEqual([
			{ key: "created", description: "opprettet produktet" },
		]);
		expect(buildProductChangeEntries("archived", changes)[0]?.description).toBe(
			"arkiverte produktet",
		);
		expect(buildProductChangeEntries("restored", changes)[0]?.description).toBe(
			"gjenopprettet produktet",
		);
	});

	it("shows the new position when a product was moved", () => {
		expect(
			buildProductChangeEntries("reordered", [{ field: "sortOrder", before: "2", after: "1" }]),
		).toEqual([
			{ key: "reordered", description: "flyttet produktet", diff: { before: "3", after: "2" } },
		]);
		expect(buildProductChangeEntries("reordered", [])[0]?.diff).toBeUndefined();
	});

	it("counts assigned events", () => {
		const describeAssignment = (count?: string) =>
			buildProductChangeEntries(
				"assigned",
				count === undefined ? [] : [{ field: "assignedEvents", after: count }],
			)[0]?.description;
		expect(describeAssignment("12")).toBe("merket 12 arrangementer med produktet");
		expect(describeAssignment("1")).toBe("merket 1 arrangement med produktet");
		expect(describeAssignment()).toBe("merket 0 arrangementer med produktet");
	});

	it("names the author and falls back to Navet", () => {
		expect(formatAuthor("Kari Nordmann")).toBe("Kari Nordmann");
		expect(formatAuthor(null)).toBe("Navet");
		expect(formatAuthorInitials("Kari Nordmann")).toBe("KN");
		expect(formatAuthorInitials("Kari Anne Nordmann")).toBe("KN");
		expect(formatAuthorInitials("kari")).toBe("K");
		expect(formatAuthorInitials(null)).toBe("NV");
	});

	it("formats the timestamp in Oslo time", () => {
		expect(formatChangeTime(Date.UTC(2026, 7, 12, 12, 2))).toBe("12.08.2026 kl. 14:02");
	});
});
