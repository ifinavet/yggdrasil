import { DAY_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import { cohortGroupOf, cohortOf, withStudyYear } from "./audience";

type Student = Pick<Doc<"students">, "_id" | "degree" | "year" | "studyProgram">;

function student(
	id: string,
	degree: Student["degree"],
	year: number,
	studyProgram = "Informatikk",
): Student {
	return { _id: id as Id<"students">, degree, year, studyProgram };
}

describe("cohortOf", () => {
	it("labels a cohort by degree and year", () => {
		expect(cohortOf({ degree: "Bachelor", year: 2 })).toBe("Bachelor 2. år");
	});

	it("leaves years past the end of the degree out of every cohort", () => {
		expect(cohortGroupOf({ degree: "Bachelor", year: 4 })).toBeNull();
		expect(cohortGroupOf({ degree: "Master", year: 6 })).toBeNull();
		expect(cohortGroupOf({ degree: "Årsstudium", year: 2 })).toBeNull();
	});

	it("only places master students in the fourth or fifth year", () => {
		expect([3, 4, 5].map((year) => cohortOf({ degree: "Master", year }))).toEqual([
			null,
			"Master 4. år",
			"Master 5. år",
		]);
	});

	it("keeps one cohort for årsstudium", () => {
		expect(cohortOf({ degree: "Årsstudium", year: 1 })).toBe("Årsstudium");
	});

	it("leaves PhD students out of every cohort", () => {
		expect(cohortGroupOf({ degree: "PhD", year: 4 })).toBeNull();
	});

	it("leaves students without a year before they started out of every cohort", () => {
		expect(cohortGroupOf({ degree: "Bachelor", year: 0 })).toBeNull();
		expect(cohortOf({ degree: "PhD", year: 0 })).toBeNull();
	});
});

describe("withStudyYear", () => {
	const NOW = 1_800_000_000_000;

	it("keeps the stored year for students who have not graduated", () => {
		const active = { ...student("a", "Bachelor", 2), graduatedAt: undefined };
		expect(withStudyYear([active], NOW)).toEqual([active]);
	});

	it("counts graduates as years past the end of their degree", () => {
		const graduate = { ...student("g", "Bachelor", 3), graduatedAt: NOW - 2 * 365 * DAY_MS - 1 };
		expect(withStudyYear([graduate], NOW)[0]?.year).toBe(6);
	});
});
