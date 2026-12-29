"use node";

import { formatDay } from "@workspace/shared/time";
import readSpreadsheet, { type CellValue } from "read-excel-file/universal-single-thread";
import {
	ALLOWED_COLUMNS,
	isExcludedName,
	isReadInFull,
	KEY_COLUMNS,
	UNNAMED_RESPONSIBLE_COLUMN,
} from "./scope";

function cellText(cell: CellValue | null) {
	if (cell === null) return "";
	if (typeof cell === "boolean") return cell ? "ja" : "nei";
	if (typeof cell === "number") return String(Math.round(cell * 100) / 100);
	if (cell instanceof Date) return formatDay(cell.toISOString().slice(0, 10), "numeric");
	return String(cell).replaceAll(/\s+/g, " ").trim();
}

const line = (cells: readonly string[]) =>
	cells
		.slice(
			0,
			cells.reduce((end, cell, index) => (cell ? index + 1 : end), 0),
		)
		.join(" | ");

function countAnswers(answers: readonly string[]) {
	const counts = new Map<string, number>();
	for (const answer of answers) counts.set(answer, (counts.get(answer) ?? 0) + 1);
	const parts = [...counts].map(([answer, count]) => `${answer || "tomt"}: ${count}`);
	return `Svar, antall: ${parts.join(", ")}`;
}

const keyColumn = (row: readonly string[]) => KEY_COLUMNS.find((column) => row.includes(column));

function allowedColumns(rows: readonly string[][]) {
	const start = rows.findIndex(
		(row) => keyColumn(row) && row.filter((cell) => ALLOWED_COLUMNS.has(cell)).length > 1,
	);
	const header = rows[start];
	if (!header) return [];
	const key = header.indexOf(keyColumn(header) ?? "");
	const answer = header.indexOf("Svar");
	const body = rows.slice(start + 1).filter((row) => row[key]);
	const names = header.map((name) => (name === UNNAMED_RESPONSIBLE_COLUMN ? "Ansvarlig" : name));
	const lines = [names, ...body].map((row) =>
		line(row.filter((_, index) => ALLOWED_COLUMNS.has(header[index] ?? ""))),
	);
	return answer < 0 ? lines : [countAnswers(body.map((row) => row[answer] ?? "")), ...lines];
}

export async function spreadsheetText(title: string, file: ArrayBuffer) {
	const sheets = await readSpreadsheet(file);
	return sheets
		.filter(({ sheet }) => !isExcludedName(sheet))
		.map(({ sheet, data }) => {
			const rows = data.map((row) => row.map(cellText));
			return {
				sheet,
				lines: (isReadInFull(title) ? rows.map(line) : allowedColumns(rows)).filter(Boolean),
			};
		})
		.filter(({ lines }) => lines.length > 0)
		.map(({ sheet, lines }) => `## ${sheet}\n${lines.join("\n")}`)
		.join("\n\n");
}
