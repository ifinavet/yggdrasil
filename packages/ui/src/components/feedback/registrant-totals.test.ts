import { calculateRegistrantTotals } from "@workspace/shared/feedback/report";
import { toBase64 } from "@workspace/shared/utils";
import { describe, expect, it } from "vitest";

const DESIGN = "Informatikk: design, bruk og interaksjon";
const LANGUAGE = "Informatikk: språkteknologi";

describe("calculateRegistrantTotals", () => {
	it("sums years per degree and adds a program up across degrees, largest first", () => {
		const totals = calculateRegistrantTotals({
			Bachelor: {
				[toBase64(LANGUAGE)]: { "1": 1, "3": 2 },
				[toBase64(DESIGN)]: { "2": 2 },
			},
			Master: { [toBase64(DESIGN)]: { "4": 3, "5": 1 } },
		});

		expect(totals).toEqual({
			degreeTotals: [
				{ degree: "bachelor", num: 5, fill: "var(--color-bachelor)" },
				{ degree: "master", num: 4, fill: "var(--color-master)" },
			],
			programTotals: [
				{
					program: "Informatikk__design__bruk_og_interaksjon",
					num: 6,
					fill: "var(--color-Informatikk__design__bruk_og_interaksjon)",
				},
				{
					program: "Informatikk__språkteknologi",
					num: 3,
					fill: "var(--color-Informatikk__språkteknologi)",
				},
			],
		});
	});

	it("keeps a degree without programs at zero and handles no registrants", () => {
		expect(calculateRegistrantTotals({ PhD: {} })).toEqual({
			degreeTotals: [{ degree: "phd", num: 0, fill: "var(--color-phd)" }],
			programTotals: [],
		});
		expect(calculateRegistrantTotals({})).toEqual({ degreeTotals: [], programTotals: [] });
	});
});
