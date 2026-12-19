import { DEGREE_YEARS, DEGREES } from "@workspace/shared/constants";
import { DAY_MS } from "@workspace/shared/time";
import type { Doc } from "../_generated/dataModel";

type Student = Pick<Doc<"students">, "_id" | "degree" | "year" | "studyProgram">;

export function addStudyYear<T extends Student & Pick<Doc<"students">, "graduatedAt">>(
	students: readonly T[],
	now: number,
) {
	return students.map((student) =>
		student.graduatedAt === undefined
			? student
			: {
					...student,
					year:
						DEGREE_YEARS[student.degree].last +
						1 +
						Math.floor((now - student.graduatedAt) / (365 * DAY_MS)),
				},
	);
}

type Cohort = { degree: Student["degree"]; year: number | null; rank: number };

export function getCohortGroup({ degree, year }: Pick<Student, "degree" | "year">): Cohort | null {
	const { first, last } = DEGREE_YEARS[degree];
	if (degree === DEGREES.phd || year < first || year > last) return null;
	return degree === DEGREES.aarsstudium
		? { degree, year: null, rank: DEGREE_YEARS[DEGREES.master].last + 1 }
		: { degree, year, rank: year };
}

export function getCohortLabel(student: Pick<Student, "degree" | "year">) {
	const cohort = getCohortGroup(student);
	if (!cohort) return null;
	return cohort.year === null ? cohort.degree : `${cohort.degree} ${cohort.year}. år`;
}
