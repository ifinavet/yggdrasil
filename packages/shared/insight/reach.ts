import { calculateRatio } from "./calculations";

export type ReachGroup = {
	cohort: string;
	program: string;
	registered: number;
	population: number;
	withPrikk: number;
	attended: number;
	missed: number;
};

export type RecordedAttendance = {
	registrants: readonly string[];
	attended: readonly string[] | null;
};

export function calculateAttendanceOutcomes(
	events: readonly RecordedAttendance[],
	{ isComplete }: { isComplete: boolean },
) {
	const attended = new Set(events.flatMap((event) => event.attended ?? []));
	const unrecorded = new Set(
		events.flatMap((event) => (event.attended === null ? event.registrants : [])),
	);
	return (userId: string) => {
		if (attended.has(userId)) return "attended";
		return isComplete && !unrecorded.has(userId) ? "missed" : "undecided";
	};
}

export type ProgramReachRow = {
	label: string;
	attended: number;
	missed: number;
	undecided: number;
	population: number;
};

export const SMALL_PROGRAM = 20;

const SINGLE_COURSES = "Enkeltemne(r)";
const INFORMATICS_PREFIX = "Informatikk: ";

export function formatShortProgramName(program: string) {
	if (!program.startsWith(INFORMATICS_PREFIX)) return program;
	const name = program.slice(INFORMATICS_PREFIX.length);
	return name.charAt(0).toUpperCase() + name.slice(1);
}

function sumPopulation(groups: readonly ReachGroup[]) {
	const sizes = new Map<string, number>();
	for (const { program, population } of groups) {
		sizes.set(program, (sizes.get(program) ?? 0) + population);
	}
	return sizes;
}

export function calculateProgramReach(groups: readonly ReachGroup[], cohort: string | null = null) {
	const sizes = sumPopulation(groups);
	const rows = new Map<string, ProgramReachRow>();
	for (const group of groups) {
		if (cohort !== null && group.cohort !== cohort) continue;
		const row = rows.get(group.program) ?? {
			label: formatShortProgramName(group.program),
			attended: 0,
			missed: 0,
			undecided: 0,
			population: 0,
		};
		rows.set(group.program, {
			...row,
			attended: row.attended + group.attended,
			missed: row.missed + group.missed,
			undecided: row.undecided + group.registered - group.attended - group.missed,
			population: row.population + group.population,
		});
	}
	const sortedRows = [...rows].sort(
		([, a], [, b]) =>
			(calculateRatio(a.attended, a.population) ?? 0) -
				(calculateRatio(b.attended, b.population) ?? 0) ||
			b.population - a.population ||
			a.label.localeCompare(b.label, "nb"),
	);
	const isSmall = (program: string) =>
		program === SINGLE_COURSES || (sizes.get(program) ?? 0) < SMALL_PROGRAM;
	const listProgramRows = (isSmallProgram: boolean) =>
		sortedRows.filter(([program]) => isSmall(program) === isSmallProgram).map(([, row]) => row);
	return { programs: listProgramRows(false), small: listProgramRows(true) };
}
