"use client";

import { getDegreeName } from "@workspace/shared/constants";
import { fromBase64 } from "@workspace/shared/utils";
import { downloadFile } from "@workspace/ui/lib/download-file";

export function downloadCSV(
	registrantStatistics: Record<string, Record<string, Record<string, number>>>,
) {
	if (typeof window === "undefined") return;

	const rows: string[] = [];
	rows.push("Grad,Linje,År,Antall");

	for (const degree in registrantStatistics) {
		const studyPrograms = registrantStatistics[degree];
		for (const studyProgram in studyPrograms) {
			const yearCounts = studyPrograms[studyProgram];
			for (const year in yearCounts) {
				const count = yearCounts[year];
				const row = `"${getDegreeName(degree)}","${fromBase64(studyProgram)}","${year}","${count}"`;
				rows.push(row);
			}
		}
	}

	downloadFile(rows.join("\n"), "grades.csv", "text/csv");
}
