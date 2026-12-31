import Papa from "papaparse";
import { getDegreeName } from "../constants";
import { fromBase64 } from "../utils/base64";
import type { FeedbackReport, RegistrantStatistics, ReportTextAnswer } from "./report";

type CsvRow = (string | number)[];

function buildCsv(fields: string[], rows: CsvRow[]): string {
	return `\uFEFF${Papa.unparse({ fields, data: rows }, { delimiter: ";", escapeFormulae: true })}`;
}

function listStudyCounts(registrants: RegistrantStatistics) {
	return Object.entries(registrants).flatMap(([degree, programs]) =>
		Object.entries(programs).flatMap(([program, years]) =>
			Object.entries(years).map(([year, count]) => ({
				degree: getDegreeName(degree),
				program: fromBase64(program),
				year,
				count,
			})),
		),
	);
}

export function buildStudyCsv(registrants: RegistrantStatistics): string {
	return buildCsv(
		["Grad", "Linje", "År", "Antall"],
		listStudyCounts(registrants).map(({ degree, program, year, count }) => [
			degree,
			program,
			year,
			count,
		]),
	);
}

export function buildFeedbackReportCsv(
	report: FeedbackReport,
	answers: ReportTextAnswer[],
): string {
	const rows: CsvRow[] = listStudyCounts(report.registrants ?? {}).map(
		({ degree, program, year, count }) => [`Grad: ${degree}`, `${program}, år ${year}`, count],
	);
	for (const question of report.questions) {
		for (const bucket of question.buckets) rows.push([question.label, bucket.label, bucket.count]);
		for (const answer of answers) {
			if (answer.visible && answer.fieldKey === question.key)
				rows.push([question.label, answer.text, ""]);
		}
	}
	return buildCsv(["Spørsmål", "Svar", "Antall"], rows);
}
