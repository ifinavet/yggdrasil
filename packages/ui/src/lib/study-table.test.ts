import { countRegistrants, type RegistrantStatistics } from "@workspace/shared/feedback/report";
import { buildStudyTable } from "@workspace/shared/feedback/studies";
import { toBase64 } from "@workspace/shared/utils";
import { describe, expect, it } from "vitest";

const DESIGN = "Informatikk: design, bruk og interaksjon";
const LANGUAGE = "Informatikk: språkteknologi";
const REGISTRANTS: RegistrantStatistics = {
	bachelor: {
		[toBase64(LANGUAGE)]: { "1": 1, "6": 1, "10": 1 },
		[toBase64(DESIGN)]: { "2": 2 },
	},
	master: { [toBase64(DESIGN)]: { "2": 3, "5": 1 } },
};

describe("buildStudyTable", () => {
	it("adds programs up across degrees, largest first, with late years together", () => {
		expect(buildStudyTable(REGISTRANTS)).toEqual({
			years: [1, 2, 5, 6],
			rows: [
				{ program: DESIGN, counts: [0, 5, 1, 0], total: 6 },
				{ program: LANGUAGE, counts: [1, 0, 0, 2], total: 3 },
			],
			totals: [1, 5, 1, 2],
		});
	});

	it("keeps only the chosen degree", () => {
		expect(buildStudyTable(REGISTRANTS, "master")).toEqual({
			years: [2, 5],
			rows: [{ program: DESIGN, counts: [3, 1], total: 4 }],
			totals: [3, 1],
		});
	});

	it.each<RegistrantStatistics>([{}, { phd: {} }])("handles no students in %o", (registrants) => {
		expect(buildStudyTable(registrants)).toEqual({ years: [], rows: [], totals: [] });
	});
});

describe("countRegistrants", () => {
	it("counts students per degree and program", () => {
		expect(countRegistrants(REGISTRANTS)).toEqual({
			degrees: [
				{ degree: "bachelor", count: 5 },
				{ degree: "master", count: 4 },
			],
			programs: [
				{ program: DESIGN, count: 6 },
				{ program: LANGUAGE, count: 3 },
			],
		});
	});
});
