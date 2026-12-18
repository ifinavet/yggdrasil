import { DEGREE_YEARS, DEGREES } from "@workspace/shared/constants";
import { DAY_MS } from "@workspace/shared/time";
import type { Doc } from "../_generated/dataModel";

type Student = Pick<Doc<"students">, "_id" | "degree" | "year" | "studyProgram">;
type KeySelector = (student: Student) => string | null;

function countBy(students: readonly Student[], studentKey: KeySelector) {
	const counts = new Map<string, number>();
	for (const student of students) {
		const key = studentKey(student);
		if (key !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return counts;
}

function tally(students: readonly Student[], studentKey: (student: Student) => string) {
	const tallies = new Map<string, { student: Student; count: number }>();
	for (const student of students) {
		const key = studentKey(student);
		const entry = tallies.get(key);
		if (entry) entry.count += 1;
		else tallies.set(key, { student, count: 1 });
	}
	return [...tallies];
}

function computeShare(counts: Map<string, number>, total: number, key: string) {
	return total === 0 ? 0 : (counts.get(key) ?? 0) / total;
}

export function uniqueStudents(students: readonly Student[]) {
	return [...new Map(students.map((student) => [student._id, student])).values()];
}

function computeReach(
	registrants: readonly Student[],
	cohortSizes: Map<string, number>,
	key: string,
) {
	const size = cohortSizes.get(key) ?? 0;
	return size === 0 ? 0 : Math.min(1, (countBy(registrants, getCohortLabel).get(key) ?? 0) / size);
}

export function withStudyYear<T extends Student & Pick<Doc<"students">, "graduatedAt">>(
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

function cohortLabel({ degree, year }: Cohort) {
	return year === null ? degree : `${degree} ${year}. år`;
}

function cohortCode({ degree, year }: Cohort) {
	return `${degree.charAt(0)}${year ?? ""}`;
}

function hasCohort(student: Student) {
	return getCohortGroup(student) !== null;
}

type CohortGrouper = (student: Pick<Student, "degree" | "year">) => Cohort | null;

export function getProgramCohortGroup(student: Pick<Student, "degree" | "year">) {
	const cohort = getCohortGroup(student);
	return cohort?.degree === DEGREES.aarsstudium
		? getCohortGroup({ degree: DEGREES.bachelor, year: student.year })
		: cohort;
}

function labelledBy(grouper: CohortGrouper) {
	return (student: Pick<Student, "degree" | "year">) => {
		const cohort = grouper(student);
		return cohort && cohortLabel(cohort);
	};
}

export const getCohortLabel = labelledBy(getCohortGroup);
const getProgramCohortLabel = labelledBy(getProgramCohortGroup);

function collectCohorts(students: readonly Student[], grouper: CohortGrouper) {
	const cohorts = new Map<string, { label: string; count: number; cohort: Cohort }>();
	for (const student of students) {
		const cohort = grouper(student);
		if (!cohort) continue;
		const label = cohortLabel(cohort);
		const entry = cohorts.get(label);
		if (entry) entry.count += 1;
		else cohorts.set(label, { label, count: 1, cohort });
	}
	return [...cohorts.values()].sort((a, b) => a.cohort.rank - b.cohort.rank);
}

function getStudyProgram({ studyProgram }: Student) {
	return studyProgram;
}

function cohortSizes(population: readonly Student[]) {
	const studentKey = ({ degree, year }: Pick<Student, "degree" | "year">) => `${degree}:${year}`;
	const counts = countBy(population, studentKey);
	const sizes = new Map<string, number>();
	for (const [, { student, count }] of tally(population, studentKey)) {
		const label = getCohortLabel(student);
		if (label === null) continue;
		sizes.set(
			label,
			Math.max(count, counts.get(studentKey({ ...student, year: student.year + 1 })) ?? 0),
		);
	}
	return sizes;
}

function backdate(students: readonly Student[], years: number) {
	return students.map((student) => ({ ...student, year: student.year - years }));
}

function withoutPhd(students: readonly Student[]) {
	return students.filter(({ degree }) => degree !== "PhD");
}

export function buildAudience(
	allRegistrants: readonly Student[],
	allPopulation: readonly Student[],
	allPreviousRegistrants: readonly Student[] | null = null,
	yearsSincePrevious = 0,
) {
	const registrants = withoutPhd(allRegistrants);
	const population = withoutPhd(allPopulation);
	const previousRegistrants = allPreviousRegistrants && withoutPhd(allPreviousRegistrants);
	const reached = uniqueStudents(registrants);
	const previous = previousRegistrants && backdate(previousRegistrants, yearsSincePrevious);
	const previousReached = previous && uniqueStudents(previous);
	const current = population.filter(hasCohort);
	const populationCohorts = cohortSizes(population);
	const previousPopulationCohorts = cohortSizes(backdate(population, yearsSincePrevious));

	const shareRow = (
		studentKey: KeySelector,
		base: readonly Student[],
		previousBase: readonly Student[] | null,
	) => {
		const populationCounts = countBy(current, studentKey);
		const previousCounts = previousBase && countBy(previousBase, studentKey);
		return (label: string, registrations: number) => {
			const share = base.length === 0 ? 0 : registrations / base.length;
			return {
				label,
				registrations,
				share,
				populationShare: computeShare(populationCounts, current.length, label),
				change: previousCounts
					? share - computeShare(previousCounts, (previousBase as readonly Student[]).length, label)
					: null,
			};
		};
	};

	const cohortRow = shareRow(
		getCohortLabel,
		registrants.filter(hasCohort),
		previous?.filter(hasCohort) ?? null,
	);
	const groups = [...population, ...registrants, ...(previous ?? [])];
	const counts = countBy(registrants, getCohortLabel);
	const cohorts = collectCohorts(groups, getCohortGroup).map(({ label, cohort }) => ({
		...cohortRow(label, counts.get(label) ?? 0),
		degree: cohort.degree,
		year: cohort.year,
		code: cohortCode(cohort),
		reach: computeReach(reached, populationCohorts, label),
		previousReach:
			previousReached && computeReach(previousReached, previousPopulationCohorts, label),
	}));
	const programCohorts = collectCohorts(groups, getProgramCohortGroup).map(({ label, cohort }) => ({
		label,
		code: cohortCode(cohort),
	}));

	const programRow = shareRow(getStudyProgram, registrants, previous);
	const programCounts = countBy(registrants, getStudyProgram);
	const programs = tally(groups, getStudyProgram)
		.map(([label, entry]) => [label, { ...entry, count: programCounts.get(label) ?? 0 }] as const)
		.sort(([a, { count: countA }], [b, { count: countB }]) => countB - countA || a.localeCompare(b))
		.map(([label, { count }]) => {
			const byCohort = countBy(
				registrants.filter((student) => student.studyProgram === label),
				getProgramCohortLabel,
			);
			return {
				...programRow(label, count),
				byCohort: programCohorts.map((cohort) => byCohort.get(cohort.label) ?? 0),
			};
		});

	return { total: registrants.length, reached: reached.length, cohorts, programCohorts, programs };
}
