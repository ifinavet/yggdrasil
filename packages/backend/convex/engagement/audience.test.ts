import { DAY_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import { addStudyYear, getCohortGroup, getCohortLabel } from "./audience";

type Student = Pick<Doc<"students">, "_id" | "degree" | "year" | "studyProgram">;

function buildStudent(
	id: string,
	degree: Student["degree"],
	year: number,
	studyProgram = "Informatikk",
): Student {
	return { _id: id as Id<"students">, degree, year, studyProgram };
}

describe("getCohortLabel", () => {
	it("labels a cohort by degree and year", () => {
		expect(getCohortLabel({ degree: "Bachelor", year: 2 })).toBe("Bachelor 2. år");
	});

	it("leaves years past the end of the degree out of every cohort", () => {
		expect(getCohortGroup({ degree: "Bachelor", year: 4 })).toBeNull();
		expect(getCohortGroup({ degree: "Master", year: 6 })).toBeNull();
		expect(getCohortGroup({ degree: "Årsstudium", year: 2 })).toBeNull();
	});

	it("only places master students in the fourth or fifth year", () => {
		expect([3, 4, 5].map((year) => getCohortLabel({ degree: "Master", year }))).toEqual([
			null,
			"Master 4. år",
			"Master 5. år",
		]);
	});

	it("keeps one cohort for årsstudium", () => {
		expect(getCohortLabel({ degree: "Årsstudium", year: 1 })).toBe("Årsstudium");
	});

	it("leaves PhD students out of every cohort", () => {
		expect(getCohortGroup({ degree: "PhD", year: 4 })).toBeNull();
	});

	it("leaves students without a year before they started out of every cohort", () => {
		expect(getCohortGroup({ degree: "Bachelor", year: 0 })).toBeNull();
		expect(getCohortLabel({ degree: "PhD", year: 0 })).toBeNull();
	});
});

describe("addStudyYear", () => {
	const NOW = 1_800_000_000_000;

	it("keeps the stored year for students who have not graduated", () => {
		const active = { ...buildStudent("a", "Bachelor", 2), graduatedAt: undefined };
		expect(addStudyYear([active], NOW)).toEqual([active]);
	});

	it("counts graduates as years past the end of their degree", () => {
		const graduate = {
			...buildStudent("g", "Bachelor", 3),
			graduatedAt: NOW - 2 * 365 * DAY_MS - 1,
		};
		expect(addStudyYear([graduate], NOW)[0]?.year).toBe(6);
	});
});
