"use client";

import { getDegreeName } from "@workspace/shared/constants";
import { fromBase64 } from "@workspace/shared/utils";
import { downloadFile } from "@workspace/ui/lib/download-file";

export function downloadCSV(data: Record<string, Record<string, Record<string, number>>>) {
	if (typeof window === "undefined") return;

	const rows: string[] = [];
	rows.push("Grad,Linje,År,Antall");

	for (const level in data) {
		const subjects = data[level];
		for (const subject in subjects) {
			const grades = subjects[subject];
			for (const grade in grades) {
				const count = grades[grade];
				const row = `"${getDegreeName(level)}","${fromBase64(subject)}","${grade}","${count}"`;
				rows.push(row);
			}
		}
	}

	downloadFile(rows.join("\n"), "grades.csv", "text/csv");
}
