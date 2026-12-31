import { STUDY_YEARS } from "../constants";
import { fromBase64 } from "../utils";
import { sum } from "../utils/list";
import type { RegistrantStatistics } from "./report";

export type StudyRow = { program: string; counts: number[]; total: number };

export const LATE_YEAR = Math.max(...STUDY_YEARS) + 1;

export function buildStudyTable(registrants: RegistrantStatistics, degree?: string) {
	const entries = Object.entries(registrants)
		.filter(([name]) => degree === undefined || name === degree)
		.flatMap(([, programs]) => Object.entries(programs))
		.flatMap(([program, counts]) =>
			Object.entries(counts).map(([year, count]) => ({
				program,
				year: Math.min(Number(year), LATE_YEAR),
				count,
			})),
		);
	const years = [...new Set(entries.map(({ year }) => year))].sort((a, b) => a - b);
	const rows = [...new Set(entries.map(({ program }) => program))]
		.map((program): StudyRow => {
			const students = entries.filter((entry) => entry.program === program);
			const counts = years.map((year) =>
				sum(
					students.filter((entry) => entry.year === year),
					({ count }) => count,
				),
			);
			return { program: fromBase64(program), counts, total: sum(counts) };
		})
		.sort((a, b) => b.total - a.total);
	const totals = years.map((_, index) => sum(rows, ({ counts }) => counts[index] ?? 0));
	return { years, rows, totals };
}
